using System.Text.Json;
using Senda.Application.Contracts;
using Senda.Application.Execution;
using Senda.Application.Services;
using Senda.Application.State;

namespace Senda.Application.Ipc;

public interface IIpcDispatcher
{
    Task<string> DispatchJsonAsync(string rawRequestJson, CancellationToken cancellationToken = default);
    Task<IpcResponse> DispatchAsync(IpcRequest request, CancellationToken cancellationToken = default);
    string SerializeNotification(string eventName, object? payload = null);
}

public sealed class IpcDispatcher : IIpcDispatcher
{
    private readonly IWorkspaceService _workspaceService;
    private readonly IRequestExecutionService _executionService;
    private readonly IVariableInspectionService _variableInspectionService;
    private readonly IResponseInspectionService _responseInspectionService;
    private readonly IRunnerService _runnerService;
    private readonly ITerminalService? _terminalService;
    private readonly ILoadTestService? _loadTestService;
    private readonly IWorkspaceSession _session;
    private readonly Dictionary<string, Func<JsonElement?, CancellationToken, Task<object?>>> _handlers;

    public IpcDispatcher(
        IWorkspaceService workspaceService,
        IRequestExecutionService executionService,
        IVariableInspectionService variableInspectionService,
        IResponseInspectionService responseInspectionService,
        IRunnerService runnerService,
        IWorkspaceSession session,
        ITerminalService? terminalService = null,
        ILoadTestService? loadTestService = null)
    {
        ArgumentNullException.ThrowIfNull(workspaceService);
        ArgumentNullException.ThrowIfNull(executionService);
        ArgumentNullException.ThrowIfNull(variableInspectionService);
        ArgumentNullException.ThrowIfNull(responseInspectionService);
        ArgumentNullException.ThrowIfNull(runnerService);
        ArgumentNullException.ThrowIfNull(session);

        _workspaceService = workspaceService;
        _executionService = executionService;
        _variableInspectionService = variableInspectionService;
        _responseInspectionService = responseInspectionService;
        _runnerService = runnerService;
        _terminalService = terminalService;
        _loadTestService = loadTestService;
        _session = session;
        _handlers = BuildHandlers();
    }

    public async Task<string> DispatchJsonAsync(string rawRequestJson, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(rawRequestJson))
        {
            var emptyResponse = new IpcResponse(
                null,
                Error: new IpcError(IpcErrorCodes.InvalidRequest, "IPC request payload cannot be empty."));
            return JsonSerializer.Serialize(emptyResponse, IpcJsonSerialization.Options);
        }

        IpcRequest? request;
        try
        {
            request = JsonSerializer.Deserialize<IpcRequest>(rawRequestJson, IpcJsonSerialization.Options);
        }
        catch (JsonException ex)
        {
            var parseErrorResponse = new IpcResponse(
                null,
                Error: new IpcError(IpcErrorCodes.ParseError, ex.Message));
            return JsonSerializer.Serialize(parseErrorResponse, IpcJsonSerialization.Options);
        }

        if (request is null || string.IsNullOrWhiteSpace(request.Method))
        {
            var invalidResponse = new IpcResponse(
                request?.Id,
                Error: new IpcError(IpcErrorCodes.InvalidRequest, "IPC request must contain a valid 'method'."));
            return JsonSerializer.Serialize(invalidResponse, IpcJsonSerialization.Options);
        }

        IpcResponse response = await DispatchAsync(request, cancellationToken).ConfigureAwait(false);
        return JsonSerializer.Serialize(response, IpcJsonSerialization.Options);
    }

    public async Task<IpcResponse> DispatchAsync(IpcRequest request, CancellationToken cancellationToken = default)
    {
        if (request is null || string.IsNullOrWhiteSpace(request.Method))
        {
            return new IpcResponse(
                request?.Id,
                Error: new IpcError(IpcErrorCodes.InvalidRequest, "IPC request must contain a valid 'method'."));
        }

        if (!_handlers.TryGetValue(request.Method, out var handler))
        {
            return new IpcResponse(
                request.Id,
                Error: new IpcError(IpcErrorCodes.MethodNotFound, $"Unknown IPC method '{request.Method}'."));
        }

        try
        {
            object? result = await handler(request.Params, cancellationToken).ConfigureAwait(false);
            return new IpcResponse(request.Id, Result: result);
        }
        catch (ApplicationErrorException ex)
        {
            return new IpcResponse(request.Id, Error: new IpcError(ex.Code, ex.Message, ex.Details));
        }
        catch (JsonException ex)
        {
            return new IpcResponse(request.Id, Error: new IpcError(IpcErrorCodes.InvalidParams, ex.Message));
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            return new IpcResponse(
                request.Id,
                Error: new IpcError(IpcErrorCodes.Conflict, "IPC call was canceled."));
        }
        catch (Exception ex)
        {
            return new IpcResponse(
                request.Id,
                Error: new IpcError(IpcErrorCodes.InternalError, ex.Message));
        }
    }

    public string SerializeNotification(string eventName, object? payload = null)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(eventName);

        var notification = new IpcNotification(eventName, payload);
        return JsonSerializer.Serialize(notification, IpcJsonSerialization.Options);
    }

    private Dictionary<string, Func<JsonElement?, CancellationToken, Task<object?>>> BuildHandlers()
    {
        return new Dictionary<string, Func<JsonElement?, CancellationToken, Task<object?>>>(StringComparer.Ordinal)
        {
            ["app.getBootstrap"] = async (_, ct) =>
                await _workspaceService.GetBootstrapAsync(ct).ConfigureAwait(false),

            ["global.saveConfig"] = async (p, ct) =>
                await _workspaceService
                    .SaveGlobalConfigAsync(DeserializeRequired<SaveGlobalConfigParams>(p), ct)
                    .ConfigureAwait(false),

            ["workspace.pickDirectory"] = async (p, ct) =>
                await _workspaceService
                    .PickDirectoryAsync(DeserializeOptional(p, new PickDirectoryParams()), ct)
                    .ConfigureAwait(false),

            ["workspace.init"] = async (p, ct) =>
                await _workspaceService
                    .InitializeWorkspaceAsync(DeserializeRequired<InitializeWorkspaceParams>(p), ct)
                    .ConfigureAwait(false),

            ["workspace.open"] = async (p, ct) =>
                await _workspaceService
                    .OpenWorkspaceAsync(DeserializeRequired<OpenWorkspaceParams>(p), ct)
                    .ConfigureAwait(false),

            ["workspace.getSnapshot"] = (_, _) =>
                Task.FromResult<object?>(_workspaceService.GetCurrentWorkspaceSnapshot()),

            ["workspace.close"] = async (_, ct) =>
            {
                await _workspaceService.CloseWorkspaceAsync(ct).ConfigureAwait(false);
                return new CloseWorkspaceResultDto(true);
            },

            ["workspace.saveConfig"] = async (p, ct) =>
                await _workspaceService
                    .SaveWorkspaceConfigAsync(DeserializeRequired<SaveWorkspaceConfigParams>(p), ct)
                    .ConfigureAwait(false),

            ["workspace.removeRecent"] = async (p, ct) =>
                await _workspaceService
                    .RemoveRecentWorkspaceAsync(DeserializeRequired<RemoveRecentWorkspaceParams>(p), ct)
                    .ConfigureAwait(false),

            ["workspace.clearRecent"] = async (_, ct) =>
                await _workspaceService
                    .ClearRecentWorkspacesAsync(ct)
                    .ConfigureAwait(false),

            ["workspace.openInExplorer"] = async (p, ct) =>
                await _workspaceService
                    .OpenWorkspaceInExplorerAsync(DeserializeOptional(p, new OpenInExplorerParams()), ct)
                    .ConfigureAwait(false),

            ["settings.save"] = async (p, ct) =>
                await _workspaceService
                    .SaveAppSettingsAsync(DeserializeRequired<SaveAppSettingsParams>(p), ct)
                    .ConfigureAwait(false),

            ["environment.save"] = async (p, ct) =>
                await _workspaceService
                    .SaveEnvironmentAsync(DeserializeRequired<SaveEnvironmentParams>(p), ct)
                    .ConfigureAwait(false),

            ["environment.delete"] = async (p, ct) =>
                await _workspaceService
                    .DeleteEnvironmentAsync(DeserializeRequired<DeleteEnvironmentParams>(p), ct)
                    .ConfigureAwait(false),

            ["environment.setActive"] = (p, _) =>
                Task.FromResult<object?>(_workspaceService.SetActiveEnvironment(
                    DeserializeOptional(p, new SetActiveEnvironmentParams(null)))),

            ["request.save"] = async (p, ct) =>
                await _workspaceService
                    .SaveRequestAsync(DeserializeRequired<SaveRequestParams>(p), ct)
                    .ConfigureAwait(false),

            ["request.delete"] = async (p, ct) =>
                await _workspaceService
                    .DeleteRequestAsync(DeserializeRequired<DeleteRequestParams>(p), ct)
                    .ConfigureAwait(false),

            ["request.moveOrRename"] = async (p, ct) =>
                await _workspaceService
                    .MoveOrRenameRequestAsync(DeserializeRequired<MoveOrRenameRequestParams>(p), ct)
                    .ConfigureAwait(false),

            ["request.previewResolve"] = (p, _) =>
                Task.FromResult<object?>(_executionService.PreviewResolve(DeserializeRequired<PreviewResolveParams>(p))),

            ["request.execute"] = async (p, ct) =>
                await _executionService
                    .ExecuteAsync(DeserializeRequired<ExecuteRequestParams>(p), ct)
                    .ConfigureAwait(false),

            ["request.cancel"] = (p, _) =>
                Task.FromResult<object?>(_executionService.Cancel(DeserializeRequired<CancelExecutionParams>(p))),

            ["request.importCurl"] = (p, _) =>
                Task.FromResult<object?>(_executionService.ImportCurl(DeserializeRequired<ImportCurlParams>(p))),

            ["request.exportCurl"] = (p, _) =>
                Task.FromResult<object?>(_executionService.ExportCurl(DeserializeRequired<ExportCurlParams>(p))),

            ["folder.save"] = async (p, ct) =>
                await _workspaceService
                    .SaveFolderAsync(DeserializeRequired<SaveFolderParams>(p), ct)
                    .ConfigureAwait(false),

            ["response.getBody"] = (p, _) =>
                Task.FromResult<object?>(_executionService.GetResponseBody(DeserializeRequired<GetResponseBodyParams>(p))),

            ["response.inspect"] = (p, _) =>
                Task.FromResult<object?>(_responseInspectionService.Inspect(DeserializeRequired<InspectResponseParams>(p))),

            ["response.queryJsonPath"] = (p, _) =>
                Task.FromResult<object?>(_responseInspectionService.QueryJsonPath(DeserializeRequired<QueryJsonPathParams>(p))),

            ["response.projectTable"] = (p, _) =>
                Task.FromResult<object?>(_responseInspectionService.ProjectTable(DeserializeRequired<ProjectTableParams>(p))),

            ["response.extractToRuntime"] = (p, _) =>
                Task.FromResult<object?>(_responseInspectionService.ExtractToRuntime(DeserializeRequired<ExtractToRuntimeParams>(p))),

            ["runner.pickDataFile"] = async (p, ct) =>
                await _runnerService
                    .PickDataFileAsync(DeserializeOptional(p, new PickDataFileParams()), ct)
                    .ConfigureAwait(false),

            ["runner.previewDataFile"] = async (p, ct) =>
                await _runnerService
                    .PreviewDataFileAsync(DeserializeRequired<PreviewDataFileParams>(p), ct)
                    .ConfigureAwait(false),

            ["runner.start"] = async (p, ct) =>
                await _runnerService
                    .StartRunAsync(DeserializeRequired<StartRunParams>(p), ct)
                    .ConfigureAwait(false),

            ["runner.cancel"] = (p, _) =>
                Task.FromResult<object?>(_runnerService.CancelRun(DeserializeRequired<CancelRunParams>(p))),

            ["runner.getRunSnapshot"] = (p, _) =>
                Task.FromResult<object?>(_runnerService.GetRunSnapshot(DeserializeRequired<GetRunSnapshotParams>(p))),

            ["runner.exportReport"] = async (p, ct) =>
                await _runnerService
                    .ExportReportAsync(DeserializeRequired<ExportRunReportParams>(p), ct)
                    .ConfigureAwait(false),

            ["variables.inspect"] = (p, _) =>
            {
                InspectVariablesParams query = DeserializeOptional(p, new InspectVariablesParams());
                return Task.FromResult<object?>(_variableInspectionService.Inspect(query.EnvironmentId));
            },

            ["variables.setRuntime"] = (p, _) =>
            {
                SetRuntimeVariableParams input = DeserializeRequired<SetRuntimeVariableParams>(p);
                if (string.IsNullOrWhiteSpace(input.Key))
                {
                    throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'key' is required.");
                }

                _session.SetRuntimeVariable(input.Key, input.Value ?? string.Empty, input.IsSecret);
                return Task.FromResult<object?>(new SetRuntimeVariableResultDto(true));
            },

            ["variables.removeRuntime"] = (p, _) =>
            {
                RemoveRuntimeVariableParams input = DeserializeRequired<RemoveRuntimeVariableParams>(p);
                bool removed = _session.RemoveRuntimeVariable(input.Key);
                return Task.FromResult<object?>(new RemoveRuntimeVariableResultDto(removed));
            },

            ["variables.clearRuntime"] = (_, _) =>
            {
                _session.ClearRuntimeVariables();
                return Task.FromResult<object?>(new ClearRuntimeVariablesResultDto(true));
            },

            ["secrets.reveal"] = (p, _) =>
                Task.FromResult<object?>(_workspaceService.RevealSecret(DeserializeRequired<RevealSecretParams>(p))),

            ["terminal.execute"] = async (p, ct) =>
            {
                ITerminalService terminal = RequireTerminalService();
                return await terminal
                    .ExecuteAsync(DeserializeRequired<ExecuteTerminalCommandParams>(p), ct)
                    .ConfigureAwait(false);
            },

            ["terminal.cancel"] = (p, _) =>
            {
                ITerminalService terminal = RequireTerminalService();
                return Task.FromResult<object?>(terminal.Cancel(DeserializeRequired<CancelTerminalCommandParams>(p)));
            },

            ["terminal.getGitStatus"] = async (_, ct) =>
            {
                ITerminalService terminal = RequireTerminalService();
                return await terminal.GetGitStatusAsync(ct).ConfigureAwait(false);
            },

            ["loadTest.start"] = async (p, ct) =>
                await RequireLoadTestService()
                    .StartAsync(DeserializeRequired<StartLoadTestParams>(p), ct)
                    .ConfigureAwait(false),

            ["loadTest.cancel"] = (p, _) =>
                Task.FromResult<object?>(RequireLoadTestService().Cancel(DeserializeRequired<CancelLoadTestParams>(p))),

            ["loadTest.getSnapshot"] = (p, _) =>
                Task.FromResult<object?>(RequireLoadTestService().GetSnapshot(DeserializeRequired<GetLoadTestSnapshotParams>(p))),

            ["loadTest.exportReport"] = async (p, ct) =>
                await RequireLoadTestService()
                    .ExportReportAsync(DeserializeRequired<ExportLoadReportParams>(p), ct)
                    .ConfigureAwait(false),

            ["loadTest.saveScenario"] = async (p, ct) =>
                await RequireLoadTestService()
                    .SaveScenarioAsync(DeserializeRequired<SaveLoadScenarioParams>(p), ct)
                    .ConfigureAwait(false),

            ["loadTest.deleteScenario"] = async (p, ct) =>
                await RequireLoadTestService()
                    .DeleteScenarioAsync(DeserializeRequired<DeleteLoadScenarioParams>(p), ct)
                    .ConfigureAwait(false),

            ["loadTest.getHistory"] = async (_, ct) =>
                await RequireLoadTestService()
                    .GetHistoryAsync(ct)
                    .ConfigureAwait(false),

            ["loadTest.deleteHistoryEntry"] = async (p, ct) =>
                await RequireLoadTestService()
                    .DeleteHistoryEntryAsync(DeserializeRequired<DeleteLoadHistoryEntryParams>(p), ct)
                    .ConfigureAwait(false),

            ["loadTest.clearHistory"] = async (_, ct) =>
                await RequireLoadTestService()
                    .ClearHistoryAsync(ct)
                    .ConfigureAwait(false)
        };
    }

    private ITerminalService RequireTerminalService()
    {
        if (_terminalService is null)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.NotSupported,
                "Terminal service is not configured.");
        }

        return _terminalService;
    }

    private ILoadTestService RequireLoadTestService()
    {
        if (_loadTestService is null)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.NotSupported,
                "Load test service is not configured.");
        }

        return _loadTestService;
    }

    private static T DeserializeRequired<T>(JsonElement? paramsElement)
        where T : class
    {
        if (paramsElement is null ||
            paramsElement.Value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Missing required parameters for '{typeof(T).Name}'.");
        }

        T? value = paramsElement.Value.Deserialize<T>(IpcJsonSerialization.Options);
        if (value is null)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Invalid parameters for '{typeof(T).Name}'.");
        }

        return value;
    }

    private static T DeserializeOptional<T>(JsonElement? paramsElement, T fallback)
        where T : class
    {
        if (paramsElement is null ||
            paramsElement.Value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
        {
            return fallback;
        }

        T? value = paramsElement.Value.Deserialize<T>(IpcJsonSerialization.Options);
        return value ?? fallback;
    }
}

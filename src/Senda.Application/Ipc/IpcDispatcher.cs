using System.Text.Json;
using Senda.Application.Execution;
using Senda.Application.Ipc.Modules;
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
    private readonly Dictionary<string, Func<JsonElement?, CancellationToken, Task<object?>>> _handlers;

    public IpcDispatcher(IEnumerable<IIpcHandlerModule> modules)
    {
        ArgumentNullException.ThrowIfNull(modules);

        var registry = new IpcHandlerRegistry();
        foreach (IIpcHandlerModule module in modules)
        {
            ArgumentNullException.ThrowIfNull(module);
            module.RegisterHandlers(registry);
        }

        _handlers = registry.Build();
    }

    public IpcDispatcher(
        IWorkspaceService workspaceService,
        IRequestExecutionService executionService,
        IVariableInspectionService variableInspectionService,
        IResponseInspectionService responseInspectionService,
        IRunnerService runnerService,
        IWorkspaceSession session,
        ITerminalService? terminalService = null,
        ILoadTestService? loadTestService = null)
        : this(CreateDefaultModules(
            workspaceService,
            executionService,
            variableInspectionService,
            responseInspectionService,
            runnerService,
            session,
            terminalService,
            loadTestService))
    {
    }

    public IReadOnlyCollection<string> RegisteredMethods => _handlers.Keys;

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

    private static IIpcHandlerModule[] CreateDefaultModules(
        IWorkspaceService workspaceService,
        IRequestExecutionService executionService,
        IVariableInspectionService variableInspectionService,
        IResponseInspectionService responseInspectionService,
        IRunnerService runnerService,
        IWorkspaceSession session,
        ITerminalService? terminalService,
        ILoadTestService? loadTestService)
    {
        ArgumentNullException.ThrowIfNull(workspaceService);
        ArgumentNullException.ThrowIfNull(executionService);
        ArgumentNullException.ThrowIfNull(variableInspectionService);
        ArgumentNullException.ThrowIfNull(responseInspectionService);
        ArgumentNullException.ThrowIfNull(runnerService);
        ArgumentNullException.ThrowIfNull(session);

        return
        [
            new WorkspaceIpcModule(workspaceService),
            new ExecutionIpcModule(
                workspaceService,
                executionService,
                variableInspectionService,
                responseInspectionService,
                session),
            new RunnerIpcModule(runnerService),
            new LoadTestIpcModule(loadTestService),
            new TerminalIpcModule(terminalService)
        ];
    }
}

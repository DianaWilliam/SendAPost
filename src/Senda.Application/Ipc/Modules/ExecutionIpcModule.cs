using Senda.Application.Contracts;
using Senda.Application.Execution;
using Senda.Application.Services;
using Senda.Application.State;

namespace Senda.Application.Ipc.Modules;

public sealed class ExecutionIpcModule : IIpcHandlerModule
{
    private readonly IWorkspaceService _workspaceService;
    private readonly IRequestExecutionService _executionService;
    private readonly IVariableInspectionService _variableInspectionService;
    private readonly IResponseInspectionService _responseInspectionService;
    private readonly IWorkspaceSession _session;

    public ExecutionIpcModule(
        IWorkspaceService workspaceService,
        IRequestExecutionService executionService,
        IVariableInspectionService variableInspectionService,
        IResponseInspectionService responseInspectionService,
        IWorkspaceSession session)
    {
        ArgumentNullException.ThrowIfNull(workspaceService);
        ArgumentNullException.ThrowIfNull(executionService);
        ArgumentNullException.ThrowIfNull(variableInspectionService);
        ArgumentNullException.ThrowIfNull(responseInspectionService);
        ArgumentNullException.ThrowIfNull(session);

        _workspaceService = workspaceService;
        _executionService = executionService;
        _variableInspectionService = variableInspectionService;
        _responseInspectionService = responseInspectionService;
        _session = session;
    }

    public void RegisterHandlers(IpcHandlerRegistry registry)
    {
        ArgumentNullException.ThrowIfNull(registry);

        registry.Register<SaveRequestParams>("request.save", async (p, ct) =>
            await _workspaceService.SaveRequestAsync(p, ct).ConfigureAwait(false));

        registry.Register<DeleteRequestParams>("request.delete", async (p, ct) =>
            await _workspaceService.DeleteRequestAsync(p, ct).ConfigureAwait(false));

        registry.Register<MoveOrRenameRequestParams>("request.moveOrRename", async (p, ct) =>
            await _workspaceService.MoveOrRenameRequestAsync(p, ct).ConfigureAwait(false));

        registry.RegisterSync<PreviewResolveParams>("request.previewResolve", p =>
            _executionService.PreviewResolve(p));

        registry.Register<ExecuteRequestParams>("request.execute", async (p, ct) =>
            await _executionService.ExecuteAsync(p, ct).ConfigureAwait(false));

        registry.RegisterSync<CancelExecutionParams>("request.cancel", p =>
            _executionService.Cancel(p));

        registry.RegisterSync<ImportCurlParams>("request.importCurl", p =>
            _executionService.ImportCurl(p));

        registry.RegisterSync<ExportCurlParams>("request.exportCurl", p =>
            _executionService.ExportCurl(p));

        registry.RegisterSync<GetResponseBodyParams>("response.getBody", p =>
            _executionService.GetResponseBody(p));

        registry.RegisterSync<InspectResponseParams>("response.inspect", p =>
            _responseInspectionService.Inspect(p));

        registry.RegisterSync<QueryJsonPathParams>("response.queryJsonPath", p =>
            _responseInspectionService.QueryJsonPath(p));

        registry.RegisterSync<ProjectTableParams>("response.projectTable", p =>
            _responseInspectionService.ProjectTable(p));

        registry.RegisterSync<ExtractToRuntimeParams>("response.extractToRuntime", p =>
            _responseInspectionService.ExtractToRuntime(p));

        registry.RegisterOptionalSync("variables.inspect", () => new InspectVariablesParams(), p =>
            _variableInspectionService.Inspect(p.EnvironmentId));

        registry.RegisterSync<SetRuntimeVariableParams>("variables.setRuntime", input =>
        {
            if (string.IsNullOrWhiteSpace(input.Key))
            {
                throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'key' is required.");
            }

            _session.SetRuntimeVariable(input.Key, input.Value ?? string.Empty, input.IsSecret);
            return new SetRuntimeVariableResultDto(true);
        });

        registry.RegisterSync<RemoveRuntimeVariableParams>("variables.removeRuntime", input =>
        {
            bool removed = _session.RemoveRuntimeVariable(input.Key);
            return new RemoveRuntimeVariableResultDto(removed);
        });

        registry.RegisterSync("variables.clearRuntime", () =>
        {
            _session.ClearRuntimeVariables();
            return new ClearRuntimeVariablesResultDto(true);
        });

        registry.RegisterSync<RevealSecretParams>("secrets.reveal", p =>
            _workspaceService.RevealSecret(p));

        registry.RegisterOptional("history.list", () => new ListHttpHistoryParams(), async (p, ct) =>
            await _executionService.ListHistoryAsync(p, ct).ConfigureAwait(false));

        registry.Register<GetHttpHistoryParams>("history.get", async (p, ct) =>
            await _executionService.GetHistoryEntryAsync(p, ct).ConfigureAwait(false));

        registry.Register<DeleteHttpHistoryParams>("history.delete", async (p, ct) =>
            await _executionService.DeleteHistoryEntryAsync(p, ct).ConfigureAwait(false));

        registry.Register("history.clear", async ct =>
            await _executionService.ClearHistoryAsync(ct).ConfigureAwait(false));
    }
}

using Senda.Application.Contracts;
using Senda.Application.Services;

namespace Senda.Application.Ipc.Modules;

public sealed class LoadTestIpcModule : IIpcHandlerModule
{
    private readonly ILoadTestService? _loadTestService;

    public LoadTestIpcModule(ILoadTestService? loadTestService)
    {
        _loadTestService = loadTestService;
    }

    public void RegisterHandlers(IpcHandlerRegistry registry)
    {
        ArgumentNullException.ThrowIfNull(registry);

        registry.Register<StartLoadTestParams>("loadTest.start", async (p, ct) =>
            await RequireLoadTestService().StartAsync(p, ct).ConfigureAwait(false));

        registry.RegisterSync<CancelLoadTestParams>("loadTest.cancel", p =>
            RequireLoadTestService().Cancel(p));

        registry.RegisterSync<GetLoadTestSnapshotParams>("loadTest.getSnapshot", p =>
            RequireLoadTestService().GetSnapshot(p));

        registry.Register<ExportLoadReportParams>("loadTest.exportReport", async (p, ct) =>
            await RequireLoadTestService().ExportReportAsync(p, ct).ConfigureAwait(false));

        registry.Register<SaveLoadScenarioParams>("loadTest.saveScenario", async (p, ct) =>
            await RequireLoadTestService().SaveScenarioAsync(p, ct).ConfigureAwait(false));

        registry.Register<DeleteLoadScenarioParams>("loadTest.deleteScenario", async (p, ct) =>
            await RequireLoadTestService().DeleteScenarioAsync(p, ct).ConfigureAwait(false));

        registry.Register("loadTest.getHistory", async ct =>
            await RequireLoadTestService().GetHistoryAsync(ct).ConfigureAwait(false));

        registry.Register<DeleteLoadHistoryEntryParams>("loadTest.deleteHistoryEntry", async (p, ct) =>
            await RequireLoadTestService().DeleteHistoryEntryAsync(p, ct).ConfigureAwait(false));

        registry.Register("loadTest.clearHistory", async ct =>
            await RequireLoadTestService().ClearHistoryAsync(ct).ConfigureAwait(false));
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
}

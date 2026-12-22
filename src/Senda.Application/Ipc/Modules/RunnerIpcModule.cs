using Senda.Application.Contracts;
using Senda.Application.Services;

namespace Senda.Application.Ipc.Modules;

public sealed class RunnerIpcModule : IIpcHandlerModule
{
    private readonly IRunnerService _runnerService;

    public RunnerIpcModule(IRunnerService runnerService)
    {
        ArgumentNullException.ThrowIfNull(runnerService);
        _runnerService = runnerService;
    }

    public void RegisterHandlers(IpcHandlerRegistry registry)
    {
        ArgumentNullException.ThrowIfNull(registry);

        registry.RegisterOptional("runner.pickDataFile", () => new PickDataFileParams(), async (p, ct) =>
            await _runnerService.PickDataFileAsync(p, ct).ConfigureAwait(false));

        registry.Register<PreviewDataFileParams>("runner.previewDataFile", async (p, ct) =>
            await _runnerService.PreviewDataFileAsync(p, ct).ConfigureAwait(false));

        registry.Register<StartRunParams>("runner.start", async (p, ct) =>
            await _runnerService.StartRunAsync(p, ct).ConfigureAwait(false));

        registry.RegisterSync<CancelRunParams>("runner.cancel", p =>
            _runnerService.CancelRun(p));

        registry.RegisterSync<GetRunSnapshotParams>("runner.getRunSnapshot", p =>
            _runnerService.GetRunSnapshot(p));

        registry.Register<ExportRunReportParams>("runner.exportReport", async (p, ct) =>
            await _runnerService.ExportReportAsync(p, ct).ConfigureAwait(false));
    }
}

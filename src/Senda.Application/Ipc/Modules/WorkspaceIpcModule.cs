using Senda.Application.Contracts;
using Senda.Application.Services;

namespace Senda.Application.Ipc.Modules;

public sealed class WorkspaceIpcModule : IIpcHandlerModule
{
    private readonly IWorkspaceService _workspaceService;

    public WorkspaceIpcModule(IWorkspaceService workspaceService)
    {
        ArgumentNullException.ThrowIfNull(workspaceService);
        _workspaceService = workspaceService;
    }

    public void RegisterHandlers(IpcHandlerRegistry registry)
    {
        ArgumentNullException.ThrowIfNull(registry);

        registry.Register("app.getBootstrap", async ct =>
            await _workspaceService.GetBootstrapAsync(ct).ConfigureAwait(false));

        registry.Register<SaveGlobalConfigParams>("global.saveConfig", async (p, ct) =>
            await _workspaceService.SaveGlobalConfigAsync(p, ct).ConfigureAwait(false));

        registry.RegisterOptional("workspace.pickDirectory", () => new PickDirectoryParams(), async (p, ct) =>
            await _workspaceService.PickDirectoryAsync(p, ct).ConfigureAwait(false));

        registry.Register<InitializeWorkspaceParams>("workspace.init", async (p, ct) =>
            await _workspaceService.InitializeWorkspaceAsync(p, ct).ConfigureAwait(false));

        registry.Register<OpenWorkspaceParams>("workspace.open", async (p, ct) =>
            await _workspaceService.OpenWorkspaceAsync(p, ct).ConfigureAwait(false));

        registry.RegisterSync("workspace.getSnapshot", () =>
            _workspaceService.GetCurrentWorkspaceSnapshot());

        registry.Register("workspace.close", async ct =>
        {
            await _workspaceService.CloseWorkspaceAsync(ct).ConfigureAwait(false);
            return new CloseWorkspaceResultDto(true);
        });

        registry.Register<SaveWorkspaceConfigParams>("workspace.saveConfig", async (p, ct) =>
            await _workspaceService.SaveWorkspaceConfigAsync(p, ct).ConfigureAwait(false));

        registry.Register<RemoveRecentWorkspaceParams>("workspace.removeRecent", async (p, ct) =>
            await _workspaceService.RemoveRecentWorkspaceAsync(p, ct).ConfigureAwait(false));

        registry.Register("workspace.clearRecent", async ct =>
            await _workspaceService.ClearRecentWorkspacesAsync(ct).ConfigureAwait(false));

        registry.RegisterOptional("workspace.openInExplorer", () => new OpenInExplorerParams(), async (p, ct) =>
            await _workspaceService.OpenWorkspaceInExplorerAsync(p, ct).ConfigureAwait(false));

        registry.Register<SaveAppSettingsParams>("settings.save", async (p, ct) =>
            await _workspaceService.SaveAppSettingsAsync(p, ct).ConfigureAwait(false));

        registry.Register<SaveEnvironmentParams>("environment.save", async (p, ct) =>
            await _workspaceService.SaveEnvironmentAsync(p, ct).ConfigureAwait(false));

        registry.Register<DeleteEnvironmentParams>("environment.delete", async (p, ct) =>
            await _workspaceService.DeleteEnvironmentAsync(p, ct).ConfigureAwait(false));

        registry.RegisterOptional("environment.setActive", () => new SetActiveEnvironmentParams(null), async (p, ct) =>
            await _workspaceService.SetActiveEnvironmentAsync(p, ct).ConfigureAwait(false));

        registry.Register<SaveFolderParams>("folder.save", async (p, ct) =>
            await _workspaceService.SaveFolderAsync(p, ct).ConfigureAwait(false));

        registry.RegisterSync<PreviewImportParams>("workspace.previewImport", p =>
            _workspaceService.PreviewImport(p));

        registry.Register<ApplyImportParams>("workspace.applyImport", async (p, ct) =>
            await _workspaceService.ApplyImportAsync(p, ct).ConfigureAwait(false));
    }
}

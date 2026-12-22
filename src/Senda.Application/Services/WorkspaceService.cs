using Senda.Application.Contracts;
using Senda.Application.Ipc;
using Senda.Application.State;
using Senda.Core.Domain;
using Senda.Core.Import;
using Senda.Persistence.Documents;
using Senda.Persistence.FileSystem;
using Senda.Persistence.Repositories;

namespace Senda.Application.Services;

public interface IWorkspaceService
{
    Task<BootstrapDto> GetBootstrapAsync(CancellationToken cancellationToken = default);

    Task<PickDirectoryResultDto> PickDirectoryAsync(
        PickDirectoryParams request,
        CancellationToken cancellationToken = default);

    Task<WorkspaceSnapshotDto> InitializeWorkspaceAsync(
        InitializeWorkspaceParams request,
        CancellationToken cancellationToken = default);

    Task<WorkspaceSnapshotDto> OpenWorkspaceAsync(
        OpenWorkspaceParams request,
        CancellationToken cancellationToken = default);

    WorkspaceSnapshotDto? GetCurrentWorkspaceSnapshot();

    Task CloseWorkspaceAsync(CancellationToken cancellationToken = default);

    Task<WorkspaceSnapshotDto> SaveWorkspaceConfigAsync(
        SaveWorkspaceConfigParams request,
        CancellationToken cancellationToken = default);

    Task<SaveItemResultDto> SaveEnvironmentAsync(
        SaveEnvironmentParams request,
        CancellationToken cancellationToken = default);

    Task<DeleteItemResultDto> DeleteEnvironmentAsync(
        DeleteEnvironmentParams request,
        CancellationToken cancellationToken = default);

    SetActiveEnvironmentResultDto SetActiveEnvironment(SetActiveEnvironmentParams request);
    Task<SetActiveEnvironmentResultDto> SetActiveEnvironmentAsync(
        SetActiveEnvironmentParams request,
        CancellationToken cancellationToken = default);

    Task<SaveItemResultDto> SaveRequestAsync(
        SaveRequestParams request,
        CancellationToken cancellationToken = default);

    Task<DeleteItemResultDto> DeleteRequestAsync(
        DeleteRequestParams request,
        CancellationToken cancellationToken = default);

    Task<SaveItemResultDto> MoveOrRenameRequestAsync(
        MoveOrRenameRequestParams request,
        CancellationToken cancellationToken = default);

    Task<SaveItemResultDto> SaveFolderAsync(
        SaveFolderParams request,
        CancellationToken cancellationToken = default);

    Task<GlobalConfigDto> SaveGlobalConfigAsync(
        SaveGlobalConfigParams request,
        CancellationToken cancellationToken = default);

    Task<GlobalConfigDto> RemoveRecentWorkspaceAsync(
        RemoveRecentWorkspaceParams request,
        CancellationToken cancellationToken = default);

    Task<GlobalConfigDto> ClearRecentWorkspacesAsync(CancellationToken cancellationToken = default);

    Task<OpenInExplorerResultDto> OpenWorkspaceInExplorerAsync(
        OpenInExplorerParams request,
        CancellationToken cancellationToken = default);

    Task<GlobalConfigDto> SaveAppSettingsAsync(
        SaveAppSettingsParams request,
        CancellationToken cancellationToken = default);

    RevealSecretResultDto RevealSecret(RevealSecretParams request);

    PreviewImportResultDto PreviewImport(PreviewImportParams request);

    Task<ApplyImportResultDto> ApplyImportAsync(
        ApplyImportParams request,
        CancellationToken cancellationToken = default);
}

public sealed class WorkspaceService : IWorkspaceService
{
    private readonly IWorkspaceSession _session;
    private readonly IWorkspaceRepository _workspaceRepository;
    private readonly INativeDialogService _nativeDialogService;
    private readonly IShellExplorerService _shellExplorerService;

    public WorkspaceService(
        IWorkspaceSession session,
        IWorkspaceRepository workspaceRepository,
        INativeDialogService nativeDialogService,
        IShellExplorerService? shellExplorerService = null)
    {
        ArgumentNullException.ThrowIfNull(session);
        ArgumentNullException.ThrowIfNull(workspaceRepository);
        ArgumentNullException.ThrowIfNull(nativeDialogService);

        _session = session;
        _workspaceRepository = workspaceRepository;
        _nativeDialogService = nativeDialogService;
        _shellExplorerService = shellExplorerService ?? new OsShellExplorerService();
    }

    public async Task<BootstrapDto> GetBootstrapAsync(CancellationToken cancellationToken = default)
    {
        GlobalConfig globalConfig = await _session.LoadGlobalConfigAsync(cancellationToken).ConfigureAwait(false);
        WorkspaceSnapshot? activeWorkspace = _session.CurrentWorkspace;
        string? startupWarning = null;

        bool configChanged = false;
        List<RecentWorkspaceEntry> validRecents = PruneMissingRecentWorkspaces(globalConfig.RecentWorkspaces, out bool prunedAny);
        if (prunedAny)
        {
            globalConfig = globalConfig with { RecentWorkspaces = validRecents };
            configChanged = true;
        }

        if (activeWorkspace is null &&
            globalConfig.Settings.General.ReopenLastWorkspace &&
            !string.IsNullOrWhiteSpace(globalConfig.LastActiveWorkspacePath))
        {
            string lastPath = globalConfig.LastActiveWorkspacePath;
            try
            {
                if (!WorkspaceDirectoryExists(lastPath))
                {
                    throw new DirectoryNotFoundException($"Workspace directory or '{SchemaConstants.WorkspaceFileName}' not found.");
                }

                WorkspaceLoadResult reopened = await _session
                    .OpenWorkspaceAsync(lastPath, cancellationToken)
                    .ConfigureAwait(false);
                activeWorkspace = reopened.Snapshot;
                globalConfig = _session.GlobalConfig;
            }
            catch (Exception ex) when (ex is ApplicationErrorException or DirectoryNotFoundException or IOException or UnauthorizedAccessException)
            {
                List<RecentWorkspaceEntry> filtered = RemoveRecentPath(globalConfig.RecentWorkspaces, lastPath, out _);
                globalConfig = globalConfig with
                {
                    LastActiveWorkspacePath = null,
                    RecentWorkspaces = filtered
                };
                configChanged = true;
                startupWarning = $"Could not reopen last workspace '{lastPath}': {ex.Message}";
                activeWorkspace = null;
            }
        }

        if (configChanged)
        {
            try
            {
                await _session.SaveGlobalConfigAsync(globalConfig, cancellationToken).ConfigureAwait(false);
            }
            catch (Exception saveEx) when (saveEx is IOException or UnauthorizedAccessException)
            {
                // Keep bootstrap responsive even if persisting cleaned recents fails.
            }

            globalConfig = _session.GlobalConfig;
        }

        WorkspaceSnapshotDto? activeDto = activeWorkspace is null
            ? null
            : ContractMapper.ToDto(activeWorkspace, _session.CurrentDiagnostics, _session.ActiveEnvironmentId);

        return new BootstrapDto(
            GetPlatformName(),
            ContractMapper.ToDto(globalConfig),
            activeDto,
            startupWarning);
    }

    public async Task<PickDirectoryResultDto> PickDirectoryAsync(
        PickDirectoryParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        string? selectedPath = await _nativeDialogService
            .PickDirectoryAsync(request.Title, request.DefaultPath, cancellationToken)
            .ConfigureAwait(false);

        return new PickDirectoryResultDto(selectedPath);
    }

    public async Task<WorkspaceSnapshotDto> InitializeWorkspaceAsync(
        InitializeWorkspaceParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (string.IsNullOrWhiteSpace(request.RootPath))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'rootPath' is required.");
        }

        if (string.IsNullOrWhiteSpace(request.WorkspaceName))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'workspaceName' is required.");
        }

        GlobalConfig globalConfig = await _session.EnsureGlobalConfigLoadedAsync(cancellationToken).ConfigureAwait(false);

        WorkspaceSnapshot snapshot = await _session
            .InitializeWorkspaceAsync(request.RootPath, request.WorkspaceName, cancellationToken)
            .ConfigureAwait(false);

        if (globalConfig.Settings.HttpDefaults != TransportProfile.Default)
        {
            WorkspaceConfig updatedConfig = snapshot.Config with
            {
                DefaultTransport = globalConfig.Settings.HttpDefaults
            };
            await _workspaceRepository
                .SaveWorkspaceConfigAsync(snapshot.RootPath, updatedConfig, cancellationToken)
                .ConfigureAwait(false);
            WorkspaceLoadResult reloaded = await _session
                .ReloadCurrentWorkspaceAsync(cancellationToken)
                .ConfigureAwait(false);
            if (reloaded.Snapshot is not null)
            {
                snapshot = reloaded.Snapshot;
            }
        }

        return ContractMapper.ToDto(snapshot, _session.CurrentDiagnostics, _session.ActiveEnvironmentId);
    }

    public async Task<WorkspaceSnapshotDto> OpenWorkspaceAsync(
        OpenWorkspaceParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (string.IsNullOrWhiteSpace(request.RootPath))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'rootPath' is required.");
        }

        try
        {
            WorkspaceLoadResult result = await _session
                .OpenWorkspaceAsync(request.RootPath, cancellationToken)
                .ConfigureAwait(false);

            return ContractMapper.ToDto(result.Snapshot!, result.Diagnostics, _session.ActiveEnvironmentId);
        }
        catch (ApplicationErrorException ex) when (ex.Code == IpcErrorCodes.NotFound && !WorkspaceDirectoryExists(request.RootPath))
        {
            await TryRemoveRecentPathAsync(request.RootPath, cancellationToken).ConfigureAwait(false);
            throw;
        }
    }

    public WorkspaceSnapshotDto? GetCurrentWorkspaceSnapshot()
    {
        WorkspaceSnapshot? current = _session.CurrentWorkspace;
        return current is null
            ? null
            : ContractMapper.ToDto(current, _session.CurrentDiagnostics, _session.ActiveEnvironmentId);
    }

    public Task CloseWorkspaceAsync(CancellationToken cancellationToken = default)
    {
        return _session.CloseWorkspaceAsync(cancellationToken);
    }

    public async Task<WorkspaceSnapshotDto> SaveWorkspaceConfigAsync(
        SaveWorkspaceConfigParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Config);

        WorkspaceSnapshot current = EnsureOpenWorkspace();
        WorkspaceConfig updatedConfig = ContractMapper.ToDomain(request.Config, current.Config.Variables);

        await _workspaceRepository
            .SaveWorkspaceConfigAsync(current.RootPath, updatedConfig, cancellationToken)
            .ConfigureAwait(false);

        WorkspaceLoadResult reloaded = await _session
            .ReloadCurrentWorkspaceAsync(cancellationToken)
            .ConfigureAwait(false);

        return ContractMapper.ToDto(reloaded.Snapshot!, reloaded.Diagnostics, _session.ActiveEnvironmentId);
    }

    public async Task<SaveItemResultDto> SaveEnvironmentAsync(
        SaveEnvironmentParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Environment);

        WorkspaceSnapshot current = EnsureOpenWorkspace();

        PersistedItem<EnvironmentDefinition>? existing = current.Environments
            .FirstOrDefault(e => string.Equals(e.Value.Id, request.Environment.Id, StringComparison.Ordinal));

        string? targetRelativePath = string.IsNullOrWhiteSpace(request.ExistingRelativePath)
            ? existing?.RelativePath
            : request.ExistingRelativePath;

        EnvironmentDefinition updatedEnv = ContractMapper.ToDomain(
            request.Environment,
            existing?.Value.Variables);

        string savedRelativePath;
        try
        {
            savedRelativePath = await _workspaceRepository
                .SaveEnvironmentAsync(current.RootPath, updatedEnv, targetRelativePath, cancellationToken)
                .ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is ArgumentException or UnauthorizedAccessException)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, ex.Message, innerException: ex);
        }

        WorkspaceLoadResult reloaded = await _session.ReloadCurrentWorkspaceAsync(cancellationToken).ConfigureAwait(false);
        return new SaveItemResultDto(
            savedRelativePath,
            ContractMapper.ToDto(reloaded.Snapshot!, reloaded.Diagnostics, _session.ActiveEnvironmentId));
    }

    public async Task<DeleteItemResultDto> DeleteEnvironmentAsync(
        DeleteEnvironmentParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (string.IsNullOrWhiteSpace(request.RelativePath))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'relativePath' is required.");
        }

        WorkspaceSnapshot current = EnsureOpenWorkspace();
        string? environmentId = request.EnvironmentId;
        if (string.IsNullOrWhiteSpace(environmentId))
        {
            environmentId = current.Environments
                .FirstOrDefault(e => string.Equals(e.RelativePath, request.RelativePath, StringComparison.Ordinal))
                ?.Value.Id;
        }

        try
        {
            await _workspaceRepository
                .DeleteEnvironmentAsync(current.RootPath, request.RelativePath, environmentId, cancellationToken)
                .ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is ArgumentException or UnauthorizedAccessException)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, ex.Message, innerException: ex);
        }

        WorkspaceLoadResult reloaded = await _session.ReloadCurrentWorkspaceAsync(cancellationToken).ConfigureAwait(false);
        return new DeleteItemResultDto(
            true,
            ContractMapper.ToDto(reloaded.Snapshot!, reloaded.Diagnostics, _session.ActiveEnvironmentId));
    }

    public SetActiveEnvironmentResultDto SetActiveEnvironment(SetActiveEnvironmentParams request)
    {
        ArgumentNullException.ThrowIfNull(request);
        _session.SetActiveEnvironment(request.EnvironmentId);
        return new SetActiveEnvironmentResultDto(_session.ActiveEnvironmentId);
    }

    public async Task<SetActiveEnvironmentResultDto> SetActiveEnvironmentAsync(
        SetActiveEnvironmentParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        await _session.SetActiveEnvironmentAsync(request.EnvironmentId, cancellationToken).ConfigureAwait(false);
        return new SetActiveEnvironmentResultDto(_session.ActiveEnvironmentId);
    }

    public async Task<SaveItemResultDto> SaveRequestAsync(
        SaveRequestParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Request);

        WorkspaceSnapshot current = EnsureOpenWorkspace();
        RequestDefinition domainRequest = ContractMapper.ToDomain(request.Request);

        string? existingRelativePath = request.ExistingRelativePath;
        if (string.IsNullOrWhiteSpace(existingRelativePath))
        {
            existingRelativePath = current.Requests
                .FirstOrDefault(r => string.Equals(r.Value.Id, domainRequest.Id, StringComparison.Ordinal))
                ?.RelativePath;
        }

        string savedRelativePath;
        try
        {
            savedRelativePath = await _workspaceRepository
                .SaveRequestAsync(
                    current.RootPath,
                    domainRequest,
                    request.FolderRelativePath,
                    existingRelativePath,
                    cancellationToken)
                .ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is ArgumentException or UnauthorizedAccessException)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, ex.Message, innerException: ex);
        }

        WorkspaceLoadResult reloaded = await _session.ReloadCurrentWorkspaceAsync(cancellationToken).ConfigureAwait(false);
        return new SaveItemResultDto(
            savedRelativePath,
            ContractMapper.ToDto(reloaded.Snapshot!, reloaded.Diagnostics, _session.ActiveEnvironmentId));
    }

    public async Task<DeleteItemResultDto> DeleteRequestAsync(
        DeleteRequestParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (string.IsNullOrWhiteSpace(request.RelativePath))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'relativePath' is required.");
        }

        WorkspaceSnapshot current = EnsureOpenWorkspace();

        try
        {
            await _workspaceRepository
                .DeleteRequestAsync(current.RootPath, request.RelativePath, cancellationToken)
                .ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is ArgumentException or UnauthorizedAccessException)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, ex.Message, innerException: ex);
        }

        WorkspaceLoadResult reloaded = await _session.ReloadCurrentWorkspaceAsync(cancellationToken).ConfigureAwait(false);
        return new DeleteItemResultDto(
            true,
            ContractMapper.ToDto(reloaded.Snapshot!, reloaded.Diagnostics, _session.ActiveEnvironmentId));
    }

    public async Task<SaveItemResultDto> MoveOrRenameRequestAsync(
        MoveOrRenameRequestParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (string.IsNullOrWhiteSpace(request.CurrentRelativePath))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'currentRelativePath' is required.");
        }

        if (string.IsNullOrWhiteSpace(request.NewFileBaseName))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'newFileBaseName' is required.");
        }

        WorkspaceSnapshot current = EnsureOpenWorkspace();

        string movedRelativePath;
        try
        {
            movedRelativePath = await _workspaceRepository
                .MoveOrRenameRequestAsync(
                    current.RootPath,
                    request.CurrentRelativePath,
                    request.TargetFolderRelativePath,
                    request.NewFileBaseName,
                    cancellationToken)
                .ConfigureAwait(false);
        }
        catch (FileNotFoundException ex)
        {
            throw new ApplicationErrorException(IpcErrorCodes.NotFound, ex.Message, innerException: ex);
        }
        catch (Exception ex) when (ex is ArgumentException or UnauthorizedAccessException)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, ex.Message, innerException: ex);
        }

        WorkspaceLoadResult reloaded = await _session.ReloadCurrentWorkspaceAsync(cancellationToken).ConfigureAwait(false);
        return new SaveItemResultDto(
            movedRelativePath,
            ContractMapper.ToDto(reloaded.Snapshot!, reloaded.Diagnostics, _session.ActiveEnvironmentId));
    }

    public async Task<SaveItemResultDto> SaveFolderAsync(
        SaveFolderParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Folder);

        WorkspaceSnapshot current = EnsureOpenWorkspace();
        FolderDefinition folder = ContractMapper.ToDomain(request.Folder);

        string savedRelativePath;
        try
        {
            savedRelativePath = await _workspaceRepository
                .SaveFolderAsync(current.RootPath, folder, cancellationToken)
                .ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is ArgumentException or UnauthorizedAccessException)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, ex.Message, innerException: ex);
        }

        WorkspaceLoadResult reloaded = await _session.ReloadCurrentWorkspaceAsync(cancellationToken).ConfigureAwait(false);
        return new SaveItemResultDto(
            savedRelativePath,
            ContractMapper.ToDto(reloaded.Snapshot!, reloaded.Diagnostics, _session.ActiveEnvironmentId));
    }

    public async Task<GlobalConfigDto> SaveGlobalConfigAsync(
        SaveGlobalConfigParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Config);

        GlobalConfig current = await _session.EnsureGlobalConfigLoadedAsync(cancellationToken).ConfigureAwait(false);
        GlobalConfig updated = ContractMapper.ToDomain(request.Config, current.Variables);
        if (!request.ReplaceRecentWorkspaces)
        {
            updated = updated with { RecentWorkspaces = current.RecentWorkspaces };
        }

        updated = updated with
        {
            LastActiveWorkspacePath = current.LastActiveWorkspacePath,
            Settings = request.Config.Settings is null ? current.Settings : updated.Settings
        };

        await _session.SaveGlobalConfigAsync(updated, cancellationToken).ConfigureAwait(false);
        return ContractMapper.ToDto(updated);
    }

    public async Task<GlobalConfigDto> RemoveRecentWorkspaceAsync(
        RemoveRecentWorkspaceParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (string.IsNullOrWhiteSpace(request.RootPath))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'rootPath' is required.");
        }

        GlobalConfig current = await _session.EnsureGlobalConfigLoadedAsync(cancellationToken).ConfigureAwait(false);
        List<RecentWorkspaceEntry> updatedRecents = RemoveRecentPath(current.RecentWorkspaces, request.RootPath, out bool removed);
        if (!removed)
        {
            return ContractMapper.ToDto(current);
        }

        GlobalConfig updated = current with { RecentWorkspaces = updatedRecents };
        await _session.SaveGlobalConfigAsync(updated, cancellationToken).ConfigureAwait(false);
        return ContractMapper.ToDto(updated);
    }

    public async Task<GlobalConfigDto> ClearRecentWorkspacesAsync(CancellationToken cancellationToken = default)
    {
        GlobalConfig current = await _session.EnsureGlobalConfigLoadedAsync(cancellationToken).ConfigureAwait(false);
        GlobalConfig updated = current with { RecentWorkspaces = [] };
        await _session.SaveGlobalConfigAsync(updated, cancellationToken).ConfigureAwait(false);
        return ContractMapper.ToDto(updated);
    }

    public async Task<OpenInExplorerResultDto> OpenWorkspaceInExplorerAsync(
        OpenInExplorerParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        GlobalConfig globalConfig = await _session.EnsureGlobalConfigLoadedAsync(cancellationToken).ConfigureAwait(false);
        string? targetPath = string.IsNullOrWhiteSpace(request.RootPath)
            ? _session.CurrentWorkspace?.RootPath
            : request.RootPath.Trim();

        if (string.IsNullOrWhiteSpace(targetPath))
        {
            throw new ApplicationErrorException(IpcErrorCodes.WorkspaceNotOpen, "No workspace directory specified.");
        }

        string normalizedTarget = NormalizePathKey(targetPath);
        string? activeRoot = _session.CurrentWorkspace?.RootPath;
        bool isActiveWorkspace = activeRoot is not null &&
            string.Equals(NormalizePathKey(activeRoot), normalizedTarget, GetPathComparison());
        bool isRecentWorkspace = globalConfig.RecentWorkspaces.Any(r =>
            string.Equals(NormalizePathKey(r.RootPath), normalizedTarget, GetPathComparison()));

        if (!isActiveWorkspace && !isRecentWorkspace)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                "Only the active workspace or a recent workspace folder can be opened in file explorer.");
        }

        string fullPath = Path.GetFullPath(targetPath);
        if (!Directory.Exists(fullPath))
        {
            await TryRemoveRecentPathAsync(fullPath, cancellationToken).ConfigureAwait(false);
            throw new ApplicationErrorException(
                IpcErrorCodes.NotFound,
                $"Workspace directory was not found: '{fullPath}'.");
        }

        try
        {
            await _shellExplorerService.OpenDirectoryAsync(fullPath, cancellationToken).ConfigureAwait(false);
            return new OpenInExplorerResultDto(true, fullPath);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InternalError,
                $"Failed to open folder in file explorer: {ex.Message}",
                innerException: ex);
        }
    }

    public async Task<GlobalConfigDto> SaveAppSettingsAsync(
        SaveAppSettingsParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Settings);

        AppSettings parsed = ContractMapper.ToDomain(request.Settings);
        ValidateAppSettings(parsed);

        GlobalConfig current = await _session.EnsureGlobalConfigLoadedAsync(cancellationToken).ConfigureAwait(false);
        GlobalConfig updated = current with { Settings = parsed };
        await _session.SaveGlobalConfigAsync(updated, cancellationToken).ConfigureAwait(false);
        return ContractMapper.ToDto(updated);
    }

    public RevealSecretResultDto RevealSecret(RevealSecretParams request)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (string.IsNullOrWhiteSpace(request.Scope))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'scope' is required.");
        }

        if (string.IsNullOrWhiteSpace(request.Key))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'key' is required.");
        }

        string scope = request.Scope.Trim();
        IReadOnlyList<VariableDefinition> variables;

        if (string.Equals(scope, "global", StringComparison.OrdinalIgnoreCase))
        {
            variables = _session.GlobalConfig.Variables;
        }
        else if (string.Equals(scope, "workspace", StringComparison.OrdinalIgnoreCase))
        {
            WorkspaceSnapshot current = EnsureOpenWorkspace();
            variables = current.Config.Variables;
        }
        else if (string.Equals(scope, "environment", StringComparison.OrdinalIgnoreCase))
        {
            WorkspaceSnapshot current = EnsureOpenWorkspace();
            if (string.IsNullOrWhiteSpace(request.EnvironmentId))
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.InvalidParams,
                    "Parameter 'environmentId' is required for 'environment' scope.");
            }

            PersistedItem<EnvironmentDefinition>? env = current.Environments
                .FirstOrDefault(e => string.Equals(e.Value.Id, request.EnvironmentId, StringComparison.Ordinal));

            if (env is null)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.NotFound,
                    $"Environment '{request.EnvironmentId}' was not found in the active workspace.");
            }

            variables = env.Value.Variables;
        }
        else
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Unsupported secret scope '{request.Scope}'. Expected 'global', 'workspace', or 'environment'.");
        }

        string? value = FindVariableValue(variables, request.Key);
        return new RevealSecretResultDto(value);
    }

    private WorkspaceSnapshot EnsureOpenWorkspace()
    {
        WorkspaceSnapshot? current = _session.CurrentWorkspace;
        if (current is null)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.WorkspaceNotOpen,
                "No workspace is currently open.");
        }

        return current;
    }

    private static string? FindVariableValue(IReadOnlyList<VariableDefinition> variables, string key)
    {
        VariableDefinition? fallback = null;
        foreach (VariableDefinition variable in variables)
        {
            if (!string.Equals(variable.Key, key, StringComparison.Ordinal))
            {
                continue;
            }

            if (variable.Enabled)
            {
                return variable.Value;
            }

            fallback ??= variable;
        }

        return fallback?.Value;
    }

    private async Task TryRemoveRecentPathAsync(string rootPath, CancellationToken cancellationToken)
    {
        try
        {
            GlobalConfig current = await _session.EnsureGlobalConfigLoadedAsync(cancellationToken).ConfigureAwait(false);
            List<RecentWorkspaceEntry> updatedRecents = RemoveRecentPath(current.RecentWorkspaces, rootPath, out bool removed);
            bool clearLast = !string.IsNullOrWhiteSpace(current.LastActiveWorkspacePath) &&
                string.Equals(NormalizePathKey(current.LastActiveWorkspacePath), NormalizePathKey(rootPath), GetPathComparison());

            if (!removed && !clearLast)
            {
                return;
            }

            GlobalConfig updated = current with
            {
                RecentWorkspaces = updatedRecents,
                LastActiveWorkspacePath = clearLast ? null : current.LastActiveWorkspacePath
            };
            await _session.SaveGlobalConfigAsync(updated, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Do not mask the primary error if persisting pruned recents fails.
        }
    }

    private static List<RecentWorkspaceEntry> PruneMissingRecentWorkspaces(
        IReadOnlyList<RecentWorkspaceEntry> entries,
        out bool prunedAny)
    {
        prunedAny = false;
        var valid = new List<RecentWorkspaceEntry>(entries.Count);
        foreach (RecentWorkspaceEntry entry in entries)
        {
            if (WorkspaceDirectoryExists(entry.RootPath))
            {
                valid.Add(entry);
            }
            else
            {
                prunedAny = true;
            }
        }

        return valid;
    }

    private static List<RecentWorkspaceEntry> RemoveRecentPath(
        IReadOnlyList<RecentWorkspaceEntry> entries,
        string rootPath,
        out bool removed)
    {
        string targetKey = NormalizePathKey(rootPath);
        StringComparison comparison = GetPathComparison();
        var result = new List<RecentWorkspaceEntry>(entries.Count);
        removed = false;

        foreach (RecentWorkspaceEntry entry in entries)
        {
            if (string.Equals(NormalizePathKey(entry.RootPath), targetKey, comparison))
            {
                removed = true;
                continue;
            }

            result.Add(entry);
        }

        return result;
    }

    private static bool WorkspaceDirectoryExists(string? rootPath)
    {
        if (string.IsNullOrWhiteSpace(rootPath))
        {
            return false;
        }

        try
        {
            string fullPath = Path.GetFullPath(rootPath);
            return Directory.Exists(fullPath) &&
                File.Exists(Path.Combine(fullPath, SchemaConstants.WorkspaceFileName));
        }
        catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException)
        {
            return false;
        }
    }

    private static string NormalizePathKey(string rawPath)
    {
        try
        {
            return Path.GetFullPath(rawPath).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        }
        catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException)
        {
            return rawPath.Trim().TrimEnd('\\', '/');
        }
    }

    private static StringComparison GetPathComparison() =>
        OperatingSystem.IsLinux() ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase;

    private static void ValidateAppSettings(AppSettings settings)
    {
        if (!AppearanceSettings.IsValidUiFontFamily(settings.Appearance.UiFontFamily))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Appearance 'uiFontFamily' is invalid.");
        }

        if (settings.Appearance.UiFontSize is < 13 or > 18)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Appearance 'uiFontSize' must be between 13 and 18.");
        }

        if (!AppearanceSettings.IsValidEditorFontFamily(settings.Appearance.EditorFontFamily))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Appearance 'editorFontFamily' is invalid.");
        }

        if (settings.Appearance.EditorFontSize is < 10 or > 22)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Appearance 'editorFontSize' must be between 10 and 22.");
        }

        if (settings.Editor.TabSize is < 2 or > 8)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Editor 'tabSize' must be between 2 and 8.");
        }

        int timeoutMs = (int)settings.HttpDefaults.Timeout.TotalMilliseconds;
        if (timeoutMs is < 100 or > 600_000)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "HTTP default 'timeoutMs' must be between 100 and 600000.");
        }

        if (settings.HttpDefaults.MaxRedirects is < 0 or > 50)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "HTTP default 'maxRedirects' must be between 0 and 50.");
        }

        if (settings.LoadTest.VuWarningThreshold is < 1 or > 500)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "LoadTest 'vuWarningThreshold' must be between 1 and 500.");
        }

        if (settings.LoadTest.RpsWarningThreshold is < 1 or > 5000)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "LoadTest 'rpsWarningThreshold' must be between 1 and 5000.");
        }

        if (settings.LoadTest.MaxHistoryEntries is < 10 or > 200)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "LoadTest 'maxHistoryEntries' must be between 10 and 200.");
        }

        foreach (CustomThemeDefinition theme in settings.Appearance.CustomThemes)
        {
            if (string.IsNullOrWhiteSpace(theme.Id) || string.IsNullOrWhiteSpace(theme.Name))
            {
                throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Custom theme 'id' and 'name' are required.");
            }

            ValidateHexColor(theme.Colors.Background, "background");
            ValidateHexColor(theme.Colors.Surface, "surface");
            ValidateHexColor(theme.Colors.SurfaceElevated, "surfaceElevated");
            ValidateHexColor(theme.Colors.Border, "border");
            ValidateHexColor(theme.Colors.Text, "text");
            ValidateHexColor(theme.Colors.TextMuted, "textMuted");
            ValidateHexColor(theme.Colors.Accent, "accent");
            ValidateHexColor(theme.Colors.AccentHover, "accentHover");
            ValidateHexColor(theme.Colors.EditorBackground, "editorBackground");
            ValidateHexColor(theme.Colors.EditorGutter, "editorGutter");
            ValidateHexColor(theme.Colors.SyntaxKey, "syntaxKey");
            ValidateHexColor(theme.Colors.SyntaxString, "syntaxString");
            ValidateHexColor(theme.Colors.SyntaxNumber, "syntaxNumber");
            ValidateHexColor(theme.Colors.SyntaxBoolean, "syntaxBoolean");
            ValidateHexColor(theme.Colors.SyntaxKeyword, "syntaxKeyword");
        }
    }

    private static void ValidateHexColor(string? value, string fieldName)
    {
        if (string.IsNullOrWhiteSpace(value) || value.Length != 7 || value[0] != '#')
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Custom theme color '{fieldName}' must be a valid #RRGGBB hex value.");
        }

        for (int i = 1; i < 7; i++)
        {
            char c = value[i];
            bool isHex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
            if (!isHex)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.InvalidParams,
                    $"Custom theme color '{fieldName}' must be a valid #RRGGBB hex value.");
            }
        }
    }

    public PreviewImportResultDto PreviewImport(PreviewImportParams request)
    {
        ArgumentNullException.ThrowIfNull(request);

        string? rawContent = request.Content;
        if (string.IsNullOrWhiteSpace(rawContent) && !string.IsNullOrWhiteSpace(request.FilePath))
        {
            if (!File.Exists(request.FilePath))
            {
                return new PreviewImportResultDto(
                    false,
                    "auto",
                    string.Empty,
                    0,
                    0,
                    0,
                    [],
                    [],
                    [],
                    [],
                    $"File not found: '{request.FilePath}'.");
            }

            rawContent = File.ReadAllText(request.FilePath);
        }

        ImportFormat format = ParseImportFormat(request.Format);
        ImportPreviewResult preview = CollectionImportDetector.Import(rawContent ?? string.Empty, format);
        if (!preview.IsSuccess)
        {
            return new PreviewImportResultDto(
                false,
                preview.DetectedFormat.ToString(),
                preview.SourceName,
                0,
                0,
                0,
                [],
                [],
                preview.Warnings.Select(ToDto).ToArray(),
                [],
                preview.ErrorMessage);
        }

        var collisions = new List<string>();
        WorkspaceSnapshot? workspace = _session.CurrentWorkspace;
        if (workspace is not null)
        {
            var existingRequestPaths = new HashSet<string>(
                workspace.Requests.Select(r => r.RelativePath.Replace('\\', '/')),
                StringComparer.OrdinalIgnoreCase);

            string baseFolder = NormalizeTargetFolder(request.TargetFolderRelativePath);
            foreach (ImportedRequest imported in preview.Requests)
            {
                string folderPart = CombineFolderPaths(baseFolder, imported.FolderRelativePath);
                string slug = SlugGenerator.GenerateSlug(imported.Request.Name);
                string candidate = $"{folderPart}/{slug}{SchemaConstants.RequestFileExtension}";
                if (existingRequestPaths.Contains(candidate))
                {
                    collisions.Add(candidate);
                }
            }
        }

        return new PreviewImportResultDto(
            true,
            preview.DetectedFormat.ToString(),
            preview.SourceName,
            preview.Folders.Count,
            preview.Requests.Count,
            preview.Variables.Count,
            preview.Folders
                .Select(f => new ImportedFolderSummaryDto(f.Name, f.RelativePath, f.Auth?.Type.ToString()))
                .ToArray(),
            preview.Requests
                .Select(r => new ImportedRequestSummaryDto(
                    r.Request.Name,
                    r.Request.Method,
                    r.Request.UrlTemplate,
                    r.FolderRelativePath))
                .ToArray(),
            preview.Warnings.Select(ToDto).ToArray(),
            collisions);
    }

    public async Task<ApplyImportResultDto> ApplyImportAsync(
        ApplyImportParams request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        WorkspaceSnapshot workspace = _session.CurrentWorkspace
            ?? throw new ApplicationErrorException(IpcErrorCodes.NotFound, "No workspace is currently open.");

        string? rawContent = request.Content;
        if (string.IsNullOrWhiteSpace(rawContent) && !string.IsNullOrWhiteSpace(request.FilePath))
        {
            if (!File.Exists(request.FilePath))
            {
                return new ApplyImportResultDto(
                    false,
                    0,
                    0,
                    null,
                    [],
                    null,
                    $"File not found: '{request.FilePath}'.");
            }

            rawContent = await File.ReadAllTextAsync(request.FilePath, cancellationToken).ConfigureAwait(false);
        }

        ImportFormat format = ParseImportFormat(request.Format);
        ImportPreviewResult preview = CollectionImportDetector.Import(rawContent ?? string.Empty, format);
        if (!preview.IsSuccess)
        {
            return new ApplyImportResultDto(
                false,
                0,
                0,
                null,
                preview.Warnings.Select(ToDto).ToArray(),
                null,
                preview.ErrorMessage);
        }

        string baseFolder = NormalizeTargetFolder(request.TargetFolderRelativePath);
        int createdFolders = 0;
        int createdRequests = 0;
        string? createdEnvName = null;

        var knownFolderPaths = new HashSet<string>(
            workspace.Folders.Select(f => f.Value.RelativePath.Replace('\\', '/').Trim('/')),
            StringComparer.OrdinalIgnoreCase);

        var folderPathMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        foreach (ImportedFolder importedFolder in preview.Folders)
        {
            string relativeFolderPath = CombineFolderPaths(baseFolder, importedFolder.RelativePath);
            folderPathMap[importedFolder.RelativePath] = relativeFolderPath;

            if (knownFolderPaths.Contains(relativeFolderPath) && importedFolder.Auth is null)
            {
                continue;
            }

            var folderDef = new FolderDefinition
            {
                Id = Guid.NewGuid().ToString(),
                Name = importedFolder.Name,
                RelativePath = relativeFolderPath,
                Auth = importedFolder.Auth
            };

            await _workspaceRepository.SaveFolderAsync(workspace.RootPath, folderDef, cancellationToken).ConfigureAwait(false);
            knownFolderPaths.Add(relativeFolderPath);
            createdFolders++;
        }

        foreach (ImportedRequest importedReq in preview.Requests)
        {
            string folderRel = string.IsNullOrWhiteSpace(importedReq.FolderRelativePath)
                ? baseFolder
                : folderPathMap.TryGetValue(importedReq.FolderRelativePath, out string? mapped)
                    ? mapped
                    : CombineFolderPaths(baseFolder, importedReq.FolderRelativePath);

            RequestDefinition toSave = importedReq.Request with { Id = Guid.NewGuid().ToString() };
            await _workspaceRepository.SaveRequestAsync(workspace.RootPath, toSave, folderRel, existingRelativePath: null, cancellationToken).ConfigureAwait(false);
            createdRequests++;
        }

        if (request.ImportVariablesAsEnvironment && preview.Environment is not null && preview.Environment.Variables.Count > 0)
        {
            string envName = string.IsNullOrWhiteSpace(request.EnvironmentName)
                ? preview.Environment.Name
                : request.EnvironmentName.Trim();

            var envDef = new EnvironmentDefinition
            {
                Id = Guid.NewGuid().ToString(),
                Name = envName,
                Variables = preview.Environment.Variables
            };

            await _workspaceRepository.SaveEnvironmentAsync(workspace.RootPath, envDef, existingRelativePath: null, cancellationToken).ConfigureAwait(false);
            createdEnvName = envName;
        }

        WorkspaceLoadResult reloaded = await _session.ReloadCurrentWorkspaceAsync(cancellationToken).ConfigureAwait(false);

        return new ApplyImportResultDto(
            true,
            createdFolders,
            createdRequests,
            createdEnvName,
            preview.Warnings.Select(ToDto).ToArray(),
            ContractMapper.ToDto(reloaded.Snapshot!, reloaded.Diagnostics, _session.ActiveEnvironmentId));
    }

    private static ImportFormat ParseImportFormat(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw) || string.Equals(raw, "auto", StringComparison.OrdinalIgnoreCase))
        {
            return ImportFormat.Auto;
        }

        if (string.Equals(raw, "postman", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(raw, "postmanV21", StringComparison.OrdinalIgnoreCase))
        {
            return ImportFormat.PostmanV21;
        }

        if (string.Equals(raw, "openapi", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(raw, "openApi3Json", StringComparison.OrdinalIgnoreCase))
        {
            return ImportFormat.OpenApi3Json;
        }

        return ImportFormat.Auto;
    }

    private static ImportWarningDto ToDto(ImportWarning w) =>
        new(w.Code, w.Message, w.Path, w.Severity.ToString().ToLowerInvariant());

    private static string NormalizeTargetFolder(string? target)
    {
        if (string.IsNullOrWhiteSpace(target))
        {
            return SchemaConstants.CollectionsDirectoryName;
        }

        string cleaned = target.Replace('\\', '/').Trim('/');
        if (!cleaned.StartsWith(SchemaConstants.CollectionsDirectoryName, StringComparison.OrdinalIgnoreCase))
        {
            return $"{SchemaConstants.CollectionsDirectoryName}/{cleaned}";
        }

        return cleaned;
    }

    private static string CombineFolderPaths(string baseFolder, string relativeSubFolder)
    {
        if (string.IsNullOrWhiteSpace(relativeSubFolder))
        {
            return baseFolder;
        }

        string[] segments = relativeSubFolder
            .Split(['/', '\\'], StringSplitOptions.RemoveEmptyEntries)
            .Select(s => SlugGenerator.GenerateSlug(s))
            .ToArray();

        return segments.Length == 0 ? baseFolder : $"{baseFolder}/{string.Join('/', segments)}";
    }

    private static string EnsureUniqueRequestPath(string folderRelPath, string baseSlug, HashSet<string> knownPaths)
    {
        string candidate = $"{folderRelPath}/{baseSlug}{SchemaConstants.RequestFileExtension}";
        int suffix = 2;
        while (knownPaths.Contains(candidate))
        {
            candidate = $"{folderRelPath}/{baseSlug}-{suffix}{SchemaConstants.RequestFileExtension}";
            suffix++;
        }

        return candidate;
    }

    private static string GetPlatformName()
    {
        if (OperatingSystem.IsWindows())
        {
            return "windows";
        }

        if (OperatingSystem.IsMacOS())
        {
            return "macos";
        }

        if (OperatingSystem.IsLinux())
        {
            return "linux";
        }

        return "unknown";
    }
}

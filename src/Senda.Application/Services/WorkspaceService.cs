using Senda.Application.Contracts;
using Senda.Application.Ipc;
using Senda.Application.State;
using Senda.Core.Domain;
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

    RevealSecretResultDto RevealSecret(RevealSecretParams request);
}

public sealed class WorkspaceService : IWorkspaceService
{
    private readonly IWorkspaceSession _session;
    private readonly IWorkspaceRepository _workspaceRepository;
    private readonly INativeDialogService _nativeDialogService;

    public WorkspaceService(
        IWorkspaceSession session,
        IWorkspaceRepository workspaceRepository,
        INativeDialogService nativeDialogService)
    {
        ArgumentNullException.ThrowIfNull(session);
        ArgumentNullException.ThrowIfNull(workspaceRepository);
        ArgumentNullException.ThrowIfNull(nativeDialogService);

        _session = session;
        _workspaceRepository = workspaceRepository;
        _nativeDialogService = nativeDialogService;
    }

    public async Task<BootstrapDto> GetBootstrapAsync(CancellationToken cancellationToken = default)
    {
        GlobalConfig globalConfig = await _session.LoadGlobalConfigAsync(cancellationToken).ConfigureAwait(false);
        WorkspaceSnapshot? activeWorkspace = _session.CurrentWorkspace;
        string? startupWarning = null;

        if (activeWorkspace is null && !string.IsNullOrWhiteSpace(globalConfig.LastActiveWorkspacePath))
        {
            string lastPath = globalConfig.LastActiveWorkspacePath;
            try
            {
                WorkspaceLoadResult reopened = await _session
                    .OpenWorkspaceAsync(lastPath, cancellationToken)
                    .ConfigureAwait(false);
                activeWorkspace = reopened.Snapshot;
            }
            catch (Exception ex) when (ex is ApplicationErrorException or DirectoryNotFoundException or IOException or UnauthorizedAccessException)
            {
                GlobalConfig cleared = _session.GlobalConfig with { LastActiveWorkspacePath = null };
                try
                {
                    await _session.SaveGlobalConfigAsync(cleared, cancellationToken).ConfigureAwait(false);
                }
                catch (Exception saveEx) when (saveEx is IOException or UnauthorizedAccessException)
                {
                    // Keep warning visible even if clearing global config fails.
                }

                startupWarning = $"Could not reopen last workspace '{lastPath}': {ex.Message}";
                activeWorkspace = null;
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

        WorkspaceSnapshot snapshot = await _session
            .InitializeWorkspaceAsync(request.RootPath, request.WorkspaceName, cancellationToken)
            .ConfigureAwait(false);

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

        WorkspaceLoadResult result = await _session
            .OpenWorkspaceAsync(request.RootPath, cancellationToken)
            .ConfigureAwait(false);

        return ContractMapper.ToDto(result.Snapshot!, result.Diagnostics, _session.ActiveEnvironmentId);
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

        updated = updated with { LastActiveWorkspacePath = current.LastActiveWorkspacePath };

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

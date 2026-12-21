namespace Senda.Application.Contracts;

public sealed record InitializeWorkspaceParams(
    string RootPath,
    string WorkspaceName);

public sealed record OpenWorkspaceParams(string RootPath);

public sealed record SaveWorkspaceConfigParams(WorkspaceConfigDto Config);

public sealed record SaveEnvironmentParams(
    EnvironmentDto Environment,
    string? ExistingRelativePath = null);

public sealed record DeleteEnvironmentParams(
    string RelativePath,
    string? EnvironmentId = null);

public sealed record SetActiveEnvironmentParams(string? EnvironmentId);

public sealed record SaveRequestParams(
    RequestDto Request,
    string? FolderRelativePath = null,
    string? ExistingRelativePath = null);

public sealed record DeleteRequestParams(string RelativePath);

public sealed record MoveOrRenameRequestParams(
    string CurrentRelativePath,
    string? TargetFolderRelativePath,
    string NewFileBaseName);

public sealed record SaveFolderParams(FolderDto Folder);

public sealed record SaveGlobalConfigParams(
    GlobalConfigDto Config,
    bool ReplaceRecentWorkspaces = false);

public sealed record RevealSecretParams(
    string Scope,
    string Key,
    string? EnvironmentId = null);

public sealed record RevealSecretResultDto(string? Value);

public sealed record PickDirectoryParams(
    string? Title = null,
    string? DefaultPath = null);

public sealed record PickDirectoryResultDto(string? SelectedPath);

public sealed record SaveItemResultDto(
    string RelativePath,
    WorkspaceSnapshotDto Snapshot);

public sealed record DeleteItemResultDto(
    bool Deleted,
    WorkspaceSnapshotDto Snapshot);

public sealed record CloseWorkspaceResultDto(bool Closed);

public sealed record SetActiveEnvironmentResultDto(string? ActiveEnvironmentId);

public sealed record WorkspaceChangedEventDto(
    string RootPath,
    bool RequiresFullReload,
    IReadOnlyList<string> ChangedPaths,
    WorkspaceSnapshotDto Snapshot);

public sealed record RemoveRecentWorkspaceParams(string RootPath);

public sealed record OpenInExplorerParams(string? RootPath = null);

public sealed record OpenInExplorerResultDto(
    bool Opened,
    string Path);

public sealed record SaveAppSettingsParams(AppSettingsDto Settings);

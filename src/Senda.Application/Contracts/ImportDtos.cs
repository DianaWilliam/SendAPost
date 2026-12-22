namespace Senda.Application.Contracts;

public sealed record PreviewImportParams(
    string? Content = null,
    string? FilePath = null,
    string Format = "auto",
    string? TargetFolderRelativePath = null);

public sealed record ImportWarningDto(
    string Code,
    string Message,
    string? Path = null,
    string Severity = "warning");

public sealed record ImportedFolderSummaryDto(
    string Name,
    string RelativePath,
    string? AuthType = null);

public sealed record ImportedRequestSummaryDto(
    string Name,
    string Method,
    string UrlTemplate,
    string FolderRelativePath);

public sealed record PreviewImportResultDto(
    bool IsSuccess,
    string DetectedFormat,
    string SourceName,
    int FolderCount,
    int RequestCount,
    int VariableCount,
    IReadOnlyList<ImportedFolderSummaryDto> Folders,
    IReadOnlyList<ImportedRequestSummaryDto> Requests,
    IReadOnlyList<ImportWarningDto> Warnings,
    IReadOnlyList<string> SlugCollisions,
    string? ErrorMessage = null);

public sealed record ApplyImportParams(
    string? Content = null,
    string? FilePath = null,
    string Format = "auto",
    string? TargetFolderRelativePath = null,
    bool ImportVariablesAsEnvironment = true,
    string? EnvironmentName = null);

public sealed record ApplyImportResultDto(
    bool IsSuccess,
    int CreatedFolders,
    int CreatedRequests,
    string? CreatedEnvironmentName,
    IReadOnlyList<ImportWarningDto> Warnings,
    WorkspaceSnapshotDto? Snapshot,
    string? ErrorMessage = null);

using Senda.Core.Domain;

namespace Senda.Core.Import;

public enum ImportFormat
{
    Auto = 0,
    PostmanV21 = 1,
    OpenApi3Json = 2
}

public enum ImportWarningSeverity
{
    Info = 0,
    Warning = 1
}

public sealed record ImportWarning(
    string Code,
    string Message,
    string? Path = null,
    ImportWarningSeverity Severity = ImportWarningSeverity.Warning);

public sealed record ImportedFolder(
    string Name,
    string RelativePath,
    AuthDefinition? Auth = null);

public sealed record ImportedRequest(
    string FolderRelativePath,
    RequestDefinition Request);

public sealed record ImportedEnvironment(
    string Name,
    IReadOnlyList<VariableDefinition> Variables);

public sealed record ImportPreviewResult
{
    public bool IsSuccess { get; init; }
    public ImportFormat DetectedFormat { get; init; }
    public string SourceName { get; init; } = string.Empty;
    public IReadOnlyList<ImportedFolder> Folders { get; init; } = [];
    public IReadOnlyList<ImportedRequest> Requests { get; init; } = [];
    public ImportedEnvironment? Environment { get; init; }
    public IReadOnlyList<VariableDefinition> Variables { get; init; } = [];
    public IReadOnlyList<ImportWarning> Warnings { get; init; } = [];
    public IReadOnlyList<string> SlugCollisions { get; init; } = [];
    public string? ErrorMessage { get; init; }

    public static ImportPreviewResult Failure(string errorMessage, ImportFormat detectedFormat = ImportFormat.Auto) =>
        new()
        {
            IsSuccess = false,
            DetectedFormat = detectedFormat,
            ErrorMessage = errorMessage
        };
}

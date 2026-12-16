using Senda.Core.Variables;

namespace Senda.Core.Domain;

public sealed record ResolvedVariableInfo(
    string Key,
    VariableLayer SourceLayer,
    bool IsSecret,
    string? ResolvedValuePreview);

public sealed record VariableResolutionReport
{
    public static VariableResolutionReport Empty { get; } = new();

    public IReadOnlyList<ResolvedVariableInfo> ResolvedVariables { get; init; } = [];
    public IReadOnlyList<string> UnresolvedVariables { get; init; } = [];
    public IReadOnlyList<string> CyclicVariables { get; init; } = [];

    public bool HasWarnings =>
        UnresolvedVariables.Count > 0 || CyclicVariables.Count > 0;
}

public sealed record ResolvedHttpRequest
{
    public required string Method { get; init; }
    public required Uri Url { get; init; }
    public IReadOnlyList<KeyValuePair<string, string>> Headers { get; init; } = [];
    public HttpRequestBody Body { get; init; } = HttpRequestBody.None;
    public VariableResolutionReport ResolutionReport { get; init; } = VariableResolutionReport.Empty;
}
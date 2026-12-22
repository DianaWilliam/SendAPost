namespace Senda.Core.Domain;

public sealed record ResolvedVariableInfo(
    string Key,
    VariableLayer SourceLayer,
    bool IsSecret,
    string? ResolvedValuePreview,
    bool IsDynamic = false);

public sealed record VariableResolutionReport
{
    public static VariableResolutionReport Empty { get; } = new();

    public IReadOnlyList<ResolvedVariableInfo> ResolvedVariables { get; init; } = [];
    public IReadOnlyList<string> UnresolvedVariables { get; init; } = [];
    public IReadOnlyList<string> CyclicVariables { get; init; } = [];
    public IReadOnlyList<string> MaxDepthExceededVariables { get; init; } = [];

    public bool HasWarnings =>
        UnresolvedVariables.Count > 0 ||
        CyclicVariables.Count > 0 ||
        MaxDepthExceededVariables.Count > 0;

    public static VariableResolutionReport Merge(IEnumerable<VariableResolutionReport> reports)
    {
        ArgumentNullException.ThrowIfNull(reports);

        var resolved = new Dictionary<string, ResolvedVariableInfo>(StringComparer.Ordinal);
        var unresolved = new HashSet<string>(StringComparer.Ordinal);
        var cyclic = new HashSet<string>(StringComparer.Ordinal);
        var maxDepthExceeded = new HashSet<string>(StringComparer.Ordinal);

        foreach (VariableResolutionReport report in reports)
        {
            foreach (ResolvedVariableInfo info in report.ResolvedVariables)
            {
                if (resolved.TryGetValue(info.Key, out ResolvedVariableInfo? existing))
                {
                    bool isSecret = existing.IsSecret || info.IsSecret;
                    string? preview = isSecret ? "***" : info.ResolvedValuePreview;
                    resolved[info.Key] = info with { IsSecret = isSecret, ResolvedValuePreview = preview };
                }
                else
                {
                    resolved[info.Key] = info;
                }
            }

            foreach (string key in report.UnresolvedVariables)
            {
                unresolved.Add(key);
            }

            foreach (string key in report.CyclicVariables)
            {
                cyclic.Add(key);
            }

            foreach (string key in report.MaxDepthExceededVariables)
            {
                maxDepthExceeded.Add(key);
            }
        }

        if (resolved.Count == 0 &&
            unresolved.Count == 0 &&
            cyclic.Count == 0 &&
            maxDepthExceeded.Count == 0)
        {
            return Empty;
        }

        return new VariableResolutionReport
        {
            ResolvedVariables = [.. resolved.Values],
            UnresolvedVariables = [.. unresolved],
            CyclicVariables = [.. cyclic],
            MaxDepthExceededVariables = [.. maxDepthExceeded]
        };
    }
}

public sealed record ResolvedHttpRequest
{
    public required string Method { get; init; }
    public required Uri Url { get; init; }
    public IReadOnlyList<KeyValuePair<string, string>> Headers { get; init; } = [];
    public HttpRequestBody Body { get; init; } = HttpRequestBody.None;
    public VariableResolutionReport ResolutionReport { get; init; } = VariableResolutionReport.Empty;
}

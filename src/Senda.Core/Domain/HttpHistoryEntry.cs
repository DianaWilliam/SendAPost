namespace Senda.Core.Domain;

public sealed record HttpHistoryEntry
{
    public required string Id { get; init; }
    public required DateTimeOffset TimestampUtc { get; init; }
    public string? RequestId { get; init; }
    public required string RequestName { get; init; }
    public string? EnvironmentName { get; init; }
    public required string Method { get; init; }
    public required string ResolvedUrl { get; init; }
    public int? StatusCode { get; init; }
    public string? StatusReason { get; init; }
    public double DurationMs { get; init; }
    public long ResponseBytes { get; init; }
    public string? ErrorMessage { get; init; }
    public IReadOnlyList<KeyValuePair<string, string>> MaskedRequestHeaders { get; init; } = [];
    public string? RequestBodyPreview { get; init; }
    public IReadOnlyList<KeyValuePair<string, string>> ResponseHeaders { get; init; } = [];
    public string? ResponseBodyPreview { get; init; }
}

namespace Senda.Application.Contracts;

public sealed record ListHttpHistoryParams(
    string? Search = null,
    string? Method = null,
    int? StatusGroup = null,
    int Limit = 200);

public sealed record GetHttpHistoryParams(string Id);

public sealed record DeleteHttpHistoryParams(string Id);

public sealed record HttpHistoryEntryDto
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
    public IReadOnlyList<KeyValueEntryDto> MaskedRequestHeaders { get; init; } = [];
    public string? RequestBodyPreview { get; init; }
    public IReadOnlyList<KeyValueEntryDto> ResponseHeaders { get; init; } = [];
    public string? ResponseBodyPreview { get; init; }
}

public sealed record ListHttpHistoryResultDto(
    IReadOnlyList<HttpHistoryEntryDto> Entries);

public sealed record DeleteHttpHistoryResultDto(bool Deleted);

public sealed record ClearHttpHistoryResultDto(bool Cleared);

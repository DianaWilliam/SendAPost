namespace Senda.Application.Contracts;

public sealed record ExecuteRequestParams(
    RequestDto Request,
    string? ExecutionId = null,
    string? EnvironmentId = null,
    TransportProfileDto? TransportOverride = null);

public sealed record CancelExecutionParams(string ExecutionId);

public sealed record CancelExecutionResultDto(bool Canceled);

public sealed record PreviewResolveParams(
    RequestDto Request,
    string? EnvironmentId = null,
    bool RevealSecrets = false);

public sealed record ResolvedVariableInfoDto(
    string Key,
    string SourceLayer,
    bool IsSecret,
    string? Preview,
    bool IsDynamic = false);

public sealed record VariableResolutionReportDto(
    IReadOnlyList<ResolvedVariableInfoDto> ResolvedVariables,
    IReadOnlyList<string> UnresolvedVariables,
    IReadOnlyList<string> CyclicVariables,
    IReadOnlyList<string> MaxDepthExceededVariables,
    bool HasWarnings);

public sealed record PreviewResolveResultDto(
    bool IsSuccess,
    string? Method,
    string? ResolvedUrl,
    IReadOnlyList<KeyValueEntryDto> ResolvedHeaders,
    string? ErrorMessage,
    VariableResolutionReportDto ResolutionReport,
    bool HasMaskedSecrets = false,
    string? EffectiveAuthSource = null);

public sealed record ResponseMetricsDto(
    DateTimeOffset StartedAtUtc,
    double TimeToFirstByteMs,
    double TotalDurationMs,
    long BodySizeBytes,
    long HeadersSizeBytes);

public sealed record ResponseSummaryDto
{
    public required string ResponseId { get; init; }
    public required int StatusCode { get; init; }
    public required string ReasonPhrase { get; init; }
    public required string HttpVersion { get; init; }
    public IReadOnlyList<KeyValueEntryDto> Headers { get; init; } = [];
    public string? ContentType { get; init; }
    public string? MediaType { get; init; }
    public string? Charset { get; init; }
    public bool IsBinary { get; init; }
    public bool BodyTruncated { get; init; }
    public bool BodyOmitted { get; init; }
    public string? BodyText { get; init; }
    public required ResponseMetricsDto Metrics { get; init; }
}

public sealed record TransportFailureDto(
    string Kind,
    string Message,
    string? Detail);

public sealed record ExecuteRequestResultDto
{
    public required string ExecutionId { get; init; }
    public required string Outcome { get; init; }
    public ResponseSummaryDto? Response { get; init; }
    public TransportFailureDto? Failure { get; init; }
    public string? ResolutionError { get; init; }
    public string? ResolvedUrlAttempt { get; init; }
    public required VariableResolutionReportDto ResolutionReport { get; init; }
}

public sealed record GetResponseBodyParams(
    string ResponseId,
    int Offset = 0,
    int? MaxLength = null);

public sealed record GetResponseBodyResultDto(
    string ResponseId,
    bool IsBinary,
    long TotalBytes,
    long TotalLength,
    int Offset,
    int ReturnedLength,
    bool HasMore,
    string? TextContent,
    string? Base64Content);

public sealed record ImportCurlParams(string CurlCommand);

public sealed record ImportCurlResultDto(
    bool IsSuccess,
    RequestDto? Request,
    IReadOnlyList<string> Warnings,
    string? ErrorMessage);

public sealed record ExportCurlParams(
    RequestDto Request,
    string? EnvironmentId = null,
    string Mode = "resolved",
    string Format = "bash",
    bool RevealSecrets = false);

public sealed record ExportCurlResultDto(
    string Command,
    VariableResolutionReportDto ResolutionReport,
    IReadOnlyList<string> Warnings);

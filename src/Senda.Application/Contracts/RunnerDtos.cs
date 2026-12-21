namespace Senda.Application.Contracts;

public sealed record PickDataFileParams(
    string? Title = null,
    string? DefaultPath = null);

public sealed record PickDataFileResultDto(string? SelectedPath);

public sealed record PreviewDataFileParams(
    string FilePath,
    int? MaxRows = null);

public sealed record PreviewDataFileResultDto(
    string FilePath,
    int TotalRows,
    IReadOnlyList<string> Columns,
    IReadOnlyList<IReadOnlyDictionary<string, string>> SampleRows);

public sealed record RunnerAssertionRuleDto
{
    public string? Name { get; init; }
    public required string Kind { get; init; }
    public string? Target { get; init; }
    public string? ExpectedValue { get; init; }
    public int? ExpectedInt { get; init; }
    public int? MinInt { get; init; }
    public int? MaxInt { get; init; }
    public double? MaxDurationMs { get; init; }
    public bool IgnoreCase { get; init; }
}

public sealed record RunnerExtractionRuleDto(
    string JsonPath,
    string VariableKey,
    bool IsSecret = false,
    bool FailIfMissing = false);

public sealed record RunnerStepInputDto
{
    public string? RequestId { get; init; }
    public RequestDto? Request { get; init; }
    public TransportProfileDto? TransportOverride { get; init; }
    public IReadOnlyList<RunnerAssertionRuleDto>? Assertions { get; init; }
    public IReadOnlyList<RunnerExtractionRuleDto>? Extractions { get; init; }
}

public sealed record StartRunParams
{
    public IReadOnlyList<string>? RequestIds { get; init; }
    public IReadOnlyList<RunnerStepInputDto>? Steps { get; init; }
    public string? EnvironmentId { get; init; }
    public string? DataFilePath { get; init; }
    public int? Iterations { get; init; }
    public int? MaxConcurrency { get; init; }
    public int? DelayBetweenRequestsMs { get; init; }
    public string? FailurePolicy { get; init; }
    public bool IncludeSessionRuntime { get; init; }
    public bool CaptureResponseSnippet { get; init; }
}

public sealed record StartRunResultDto(
    string RunId,
    int TotalIterations,
    int TotalSteps);

public sealed record CancelRunParams(string RunId);

public sealed record CancelRunResultDto(bool Canceled);

public sealed record GetRunSnapshotParams(
    string RunId,
    int Offset = 0,
    int? Limit = null);

public sealed record RunnerAssertionResultDto(
    string Label,
    string Kind,
    bool Passed,
    string? Expected,
    string? Actual,
    string? ErrorMessage);

public sealed record RunnerExtractionResultDto(
    string VariableKey,
    string JsonPath,
    bool Succeeded,
    bool IsSecret,
    string? ValuePreview,
    string? ErrorMessage);

public sealed record RunnerStepOutcomeDto
{
    public required int IterationIndex { get; init; }
    public required int StepIndex { get; init; }
    public required string RequestId { get; init; }
    public required string RequestName { get; init; }
    public required string Method { get; init; }
    public string? ResolvedUrl { get; init; }
    public required string Status { get; init; }
    public int? StatusCode { get; init; }
    public string? ReasonPhrase { get; init; }
    public required DateTimeOffset StartedAtUtc { get; init; }
    public double TimeToFirstByteMs { get; init; }
    public double TotalDurationMs { get; init; }
    public long BodySizeBytes { get; init; }
    public long HeadersSizeBytes { get; init; }
    public string? FailureKind { get; init; }
    public string? ErrorMessage { get; init; }
    public IReadOnlyList<RunnerAssertionResultDto> Assertions { get; init; } = [];
    public IReadOnlyList<RunnerExtractionResultDto> Extractions { get; init; } = [];
    public string? ResponseSnippet { get; init; }
    public IReadOnlyList<string> UnresolvedVariables { get; init; } = [];
}

public sealed record RunnerProgressDto
{
    public int CompletedSteps { get; init; }
    public int TotalSteps { get; init; }
    public int PassedSteps { get; init; }
    public int FailedSteps { get; init; }
    public int SkippedSteps { get; init; }
    public int CanceledSteps { get; init; }
    public int CompletedIterations { get; init; }
    public int TotalIterations { get; init; }
    public double ElapsedMs { get; init; }
}

public sealed record RunnerEventItemDto
{
    public required string Type { get; init; }
    public required DateTimeOffset TimestampUtc { get; init; }
    public int IterationIndex { get; init; }
    public bool? IterationPassed { get; init; }
    public double? IterationDurationMs { get; init; }
    public RunnerStepOutcomeDto? Outcome { get; init; }
}

public sealed record RunnerSummaryDto
{
    public required string RunId { get; init; }
    public required string Status { get; init; }
    public required DateTimeOffset StartedAtUtc { get; init; }
    public required DateTimeOffset FinishedAtUtc { get; init; }
    public double TotalDurationMs { get; init; }
    public int TotalIterations { get; init; }
    public int CompletedIterations { get; init; }
    public int PassedIterations { get; init; }
    public int FailedIterations { get; init; }
    public int TotalSteps { get; init; }
    public int CompletedSteps { get; init; }
    public int PassedSteps { get; init; }
    public int FailedSteps { get; init; }
    public int SkippedSteps { get; init; }
    public int CanceledSteps { get; init; }
    public int TotalAssertions { get; init; }
    public int PassedAssertions { get; init; }
    public int FailedAssertions { get; init; }
    public double MinStepDurationMs { get; init; }
    public double AvgStepDurationMs { get; init; }
    public double P95StepDurationMs { get; init; }
    public double MaxStepDurationMs { get; init; }
    public string? ErrorMessage { get; init; }
}

public sealed record RunnerBatchEventDto(
    string RunId,
    IReadOnlyList<RunnerEventItemDto> Events,
    RunnerProgressDto Progress);

public sealed record RunnerCompletedEventDto(
    string RunId,
    string Status,
    RunnerSummaryDto Summary,
    string? Error = null);

public sealed record GetRunSnapshotResultDto
{
    public required string RunId { get; init; }
    public required string Status { get; init; }
    public required RunnerProgressDto Progress { get; init; }
    public RunnerSummaryDto? Summary { get; init; }
    public int TotalOutcomes { get; init; }
    public bool OutcomesTruncated { get; init; }
    public int Offset { get; init; }
    public int Limit { get; init; }
    public IReadOnlyList<RunnerStepOutcomeDto> Outcomes { get; init; } = [];
}

public sealed record ExportRunReportParams(
    string RunId,
    string? Format = null,
    string? OutputPath = null);

public sealed record ExportRunReportResultDto(
    bool Exported,
    string? FilePath,
    string Format);

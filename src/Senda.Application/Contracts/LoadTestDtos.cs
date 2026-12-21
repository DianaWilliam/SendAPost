namespace Senda.Application.Contracts;

public sealed record LoadStageDto(
    int DurationSeconds,
    int TargetVus);

public sealed record LoadProfileDto
{
    public string Kind { get; init; } = "fixedVus";
    public int Vus { get; init; } = 10;
    public int StartVus { get; init; } = 1;
    public int DurationSeconds { get; init; } = 30;
    public int RampUpSeconds { get; init; } = 10;
    public int HoldSeconds { get; init; } = 20;
    public IReadOnlyList<LoadStageDto> Stages { get; init; } = [];
    public int TargetRps { get; init; } = 20;
    public int MaxVusLimit { get; init; } = 100;
}

public sealed record LoadThresholdDto(
    string Id,
    string Metric,
    string Operator,
    double Threshold,
    int? StepIndex = null,
    string? Label = null);

public sealed record LoadScenarioStepDto
{
    public required string RequestId { get; init; }
    public TransportProfileDto? TransportOverride { get; init; }
    public IReadOnlyList<RunnerAssertionRuleDto> Assertions { get; init; } = [];
    public IReadOnlyList<RunnerExtractionRuleDto> Extractions { get; init; } = [];
}

public sealed record LoadScenarioDto
{
    public required string Id { get; init; }
    public required string Name { get; init; }
    public string? Description { get; init; }
    public string? EnvironmentId { get; init; }
    public LoadProfileDto Profile { get; init; } = new();
    public IReadOnlyList<LoadScenarioStepDto> Steps { get; init; } = [];
    public string? DataFilePath { get; init; }
    public string DataDistribution { get; init; } = "roundRobin";
    public int ThinkTimeMs { get; init; }
    public int IterationDelayMs { get; init; }
    public bool CookiesPerVu { get; init; }
    public bool IncludeSessionRuntime { get; init; }
    public IReadOnlyList<LoadThresholdDto> Thresholds { get; init; } = [];
}

public sealed record PersistedLoadScenarioDto(
    string RelativePath,
    LoadScenarioDto Scenario);

public sealed record StartLoadTestParams
{
    public string? ScenarioId { get; init; }
    public string? ScenarioName { get; init; }
    public string? EnvironmentId { get; init; }
    public LoadProfileDto Profile { get; init; } = new();
    public IReadOnlyList<LoadScenarioStepDto> Steps { get; init; } = [];
    public string? DataFilePath { get; init; }
    public string? DataDistribution { get; init; }
    public int ThinkTimeMs { get; init; }
    public int IterationDelayMs { get; init; }
    public bool CookiesPerVu { get; init; }
    public bool IncludeSessionRuntime { get; init; }
    public IReadOnlyList<LoadThresholdDto> Thresholds { get; init; } = [];
}

public sealed record StartLoadTestResultDto(
    string RunId,
    int TotalDurationSeconds,
    int PeakVus);

public sealed record CancelLoadTestParams(string RunId);

public sealed record CancelLoadTestResultDto(bool Canceled);

public sealed record GetLoadTestSnapshotParams(string RunId);

public sealed record LoadTimeSeriesPointDto
{
    public int ElapsedSeconds { get; init; }
    public DateTimeOffset TimestampUtc { get; init; }
    public int ActiveVus { get; init; }
    public int TargetVus { get; init; }
    public double RequestsPerSec { get; init; }
    public double ErrorsPerSec { get; init; }
    public double BytesPerSec { get; init; }
    public double LatencyP50Ms { get; init; }
    public double LatencyP95Ms { get; init; }
    public double LatencyP99Ms { get; init; }
    public double LatencyAvgMs { get; init; }
    public double DroppedIterationsPerSec { get; init; }
}

public sealed record LoadStepMetricsDto
{
    public int StepIndex { get; init; }
    public required string RequestId { get; init; }
    public required string RequestName { get; init; }
    public required string Method { get; init; }
    public long TotalRequests { get; init; }
    public long PassedRequests { get; init; }
    public long FailedRequests { get; init; }
    public double ErrorRatePct { get; init; }
    public double AvgRps { get; init; }
    public double MinMs { get; init; }
    public double AvgMs { get; init; }
    public double P50Ms { get; init; }
    public double P90Ms { get; init; }
    public double P95Ms { get; init; }
    public double P99Ms { get; init; }
    public double MaxMs { get; init; }
    public double AvgTtfbMs { get; init; }
    public long TotalBytes { get; init; }
    public IReadOnlyDictionary<string, long> StatusCodes { get; init; } = new Dictionary<string, long>();
}

public sealed record LoadErrorSampleDto(
    DateTimeOffset TimestampUtc,
    int StepIndex,
    string RequestName,
    int? StatusCode,
    string FailureKind,
    string Message,
    string? ResolvedUrl);

public sealed record LoadThresholdResultDto(
    string ThresholdId,
    string Label,
    string Metric,
    string Operator,
    double Threshold,
    double ActualValue,
    int? StepIndex,
    bool Passed);

public sealed record LoadTestLiveSnapshotDto
{
    public long TotalRequests { get; init; }
    public long TotalIterations { get; init; }
    public long DroppedIterations { get; init; }
    public long PassedRequests { get; init; }
    public long FailedRequests { get; init; }
    public double ErrorRatePct { get; init; }
    public long TotalAssertions { get; init; }
    public long PassedAssertions { get; init; }
    public long FailedAssertions { get; init; }
    public double ChecksPassRatePct { get; init; }
    public double AvgRps { get; init; }
    public double PeakRps { get; init; }
    public long TotalBytesReceived { get; init; }
    public double ThroughputBytesPerSec { get; init; }
    public double MinMs { get; init; }
    public double AvgMs { get; init; }
    public double P50Ms { get; init; }
    public double P90Ms { get; init; }
    public double P95Ms { get; init; }
    public double P99Ms { get; init; }
    public double MaxMs { get; init; }
    public double AvgTtfbMs { get; init; }
    public int PeakVus { get; init; }
    public IReadOnlyDictionary<string, long> StatusCodes { get; init; } = new Dictionary<string, long>();
    public IReadOnlyList<LoadStepMetricsDto> Steps { get; init; } = [];
    public IReadOnlyList<LoadThresholdResultDto> Thresholds { get; init; } = [];
    public IReadOnlyList<LoadErrorSampleDto> RecentErrors { get; init; } = [];
}

public sealed record LoadTestSummaryDto
{
    public required string RunId { get; init; }
    public required string Status { get; init; }
    public required DateTimeOffset StartedAtUtc { get; init; }
    public required DateTimeOffset FinishedAtUtc { get; init; }
    public double TotalDurationMs { get; init; }
    public int PeakVus { get; init; }
    public long TotalIterations { get; init; }
    public long DroppedIterations { get; init; }
    public long TotalRequests { get; init; }
    public long PassedRequests { get; init; }
    public long FailedRequests { get; init; }
    public double ErrorRatePct { get; init; }
    public long TotalAssertions { get; init; }
    public long PassedAssertions { get; init; }
    public long FailedAssertions { get; init; }
    public double ChecksPassRatePct { get; init; }
    public double AvgRps { get; init; }
    public double PeakRps { get; init; }
    public long TotalBytesReceived { get; init; }
    public double ThroughputBytesPerSec { get; init; }
    public double MinMs { get; init; }
    public double AvgMs { get; init; }
    public double P50Ms { get; init; }
    public double P90Ms { get; init; }
    public double P95Ms { get; init; }
    public double P99Ms { get; init; }
    public double MaxMs { get; init; }
    public double AvgTtfbMs { get; init; }
    public IReadOnlyDictionary<string, long> StatusCodes { get; init; } = new Dictionary<string, long>();
    public IReadOnlyList<LoadStepMetricsDto> Steps { get; init; } = [];
    public IReadOnlyList<LoadThresholdResultDto> Thresholds { get; init; } = [];
    public bool? AllThresholdsPassed { get; init; }
    public IReadOnlyList<LoadTimeSeriesPointDto> TimeSeries { get; init; } = [];
    public IReadOnlyList<LoadErrorSampleDto> RecentErrors { get; init; } = [];
    public string? ErrorMessage { get; init; }
}

public sealed record LoadTestTickEventDto
{
    public required string RunId { get; init; }
    public required DateTimeOffset TimestampUtc { get; init; }
    public int ElapsedSeconds { get; init; }
    public int TotalDurationSeconds { get; init; }
    public int ActiveVus { get; init; }
    public int TargetVus { get; init; }
    public required LoadTimeSeriesPointDto LatestPoint { get; init; }
    public required LoadTestLiveSnapshotDto LiveSnapshot { get; init; }
}

public sealed record LoadHistoryStepSummaryDto(
    int StepIndex,
    string RequestId,
    string RequestName,
    string Method,
    long TotalRequests,
    long FailedRequests,
    double AvgMs,
    double P50Ms,
    double P95Ms,
    double P99Ms);

public sealed record LoadHistoryEntryDto
{
    public required string Id { get; init; }
    public required string RunId { get; init; }
    public string? ScenarioId { get; init; }
    public required string ScenarioName { get; init; }
    public required string ProfileKind { get; init; }
    public required string ProfileSummary { get; init; }
    public required string Status { get; init; }
    public required DateTimeOffset StartedAtUtc { get; init; }
    public required DateTimeOffset FinishedAtUtc { get; init; }
    public double DurationSeconds { get; init; }
    public int PeakVus { get; init; }
    public long TotalRequests { get; init; }
    public long TotalIterations { get; init; }
    public long DroppedIterations { get; init; }
    public long FailedRequests { get; init; }
    public double ErrorRatePct { get; init; }
    public double AvgRps { get; init; }
    public double PeakRps { get; init; }
    public double MinMs { get; init; }
    public double AvgMs { get; init; }
    public double P50Ms { get; init; }
    public double P90Ms { get; init; }
    public double P95Ms { get; init; }
    public double P99Ms { get; init; }
    public double MaxMs { get; init; }
    public double AvgTtfbMs { get; init; }
    public double ThroughputBytesPerSec { get; init; }
    public bool? ThresholdsPassed { get; init; }
    public int PassedThresholds { get; init; }
    public int TotalThresholds { get; init; }
    public IReadOnlyList<LoadHistoryStepSummaryDto> Steps { get; init; } = [];
}

public sealed record LoadTestCompletedEventDto(
    string RunId,
    string Status,
    LoadTestSummaryDto Summary,
    LoadHistoryEntryDto? HistoryEntry = null,
    string? ErrorMessage = null);

public sealed record GetLoadTestSnapshotResultDto
{
    public required string RunId { get; init; }
    public required string Status { get; init; }
    public int ElapsedSeconds { get; init; }
    public int TotalDurationSeconds { get; init; }
    public int ActiveVus { get; init; }
    public int TargetVus { get; init; }
    public IReadOnlyList<LoadTimeSeriesPointDto> TimeSeries { get; init; } = [];
    public LoadTestLiveSnapshotDto? LiveSnapshot { get; init; }
    public LoadTestSummaryDto? Summary { get; init; }
}

public sealed record ExportLoadReportParams(
    string RunId,
    string Format = "json",
    string? OutputPath = null);

public sealed record ExportLoadReportResultDto(
    bool Exported,
    string? OutputPath,
    string Format);

public sealed record SaveLoadScenarioParams(
    LoadScenarioDto Scenario,
    string? ExistingRelativePath = null);

public sealed record SaveLoadScenarioResultDto(
    string RelativePath,
    LoadScenarioDto Scenario);

public sealed record DeleteLoadScenarioParams(string RelativePath);

public sealed record DeleteLoadScenarioResultDto(bool Deleted);

public sealed record GetLoadHistoryResultDto(
    IReadOnlyList<LoadHistoryEntryDto> Entries);

public sealed record DeleteLoadHistoryEntryParams(string EntryId);

public sealed record DeleteLoadHistoryEntryResultDto(bool Deleted);

public sealed record ClearLoadHistoryResultDto(bool Cleared);

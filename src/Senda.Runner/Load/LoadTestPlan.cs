using Senda.Core.Domain;
using Senda.Core.Variables;
using Senda.Runner.Models;

namespace Senda.Runner.Load;

public sealed record LoadTestPlan
{
    public required string RunId { get; init; }
    public required string ScenarioName { get; init; }
    public required LoadProfileDefinition Profile { get; init; }
    public required IReadOnlyList<RunnerStepDefinition> Steps { get; init; }
    public required VariableScopeChain BaseScopeChain { get; init; }
    public IReadOnlyDictionary<string, VariableValue> InitialRuntimeVariables { get; init; } =
        new Dictionary<string, VariableValue>(StringComparer.Ordinal);
    public IReadOnlyList<DataFileRow>? DataRows { get; init; }
    public DataDistributionMode DataDistribution { get; init; } = DataDistributionMode.RoundRobin;
    public TransportProfile DefaultTransport { get; init; } = TransportProfile.Default;
    public int ThinkTimeMs { get; init; }
    public int IterationDelayMs { get; init; }
    public bool CookiesPerVu { get; init; }
    public bool IncludeSessionRuntime { get; init; }
    public IReadOnlyList<LoadThresholdDefinition> Thresholds { get; init; } = [];
    public Func<ResolvedHttpRequest, ResolvedHttpRequest>? RequestTransform { get; init; }
}

public sealed record LoadTimeSeriesPoint
{
    public required int ElapsedSeconds { get; init; }
    public required DateTimeOffset TimestampUtc { get; init; }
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

public sealed record LoadStepMetrics
{
    public required int StepIndex { get; init; }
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
    public IReadOnlyDictionary<int, long> StatusCodes { get; init; } = new Dictionary<int, long>();
}

public sealed record LoadErrorSample(
    DateTimeOffset TimestampUtc,
    int StepIndex,
    string RequestName,
    int? StatusCode,
    string FailureKind,
    string Message,
    string? ResolvedUrl);

public sealed record LoadThresholdResult(
    string ThresholdId,
    string Label,
    LoadThresholdMetric Metric,
    LoadThresholdOperator Operator,
    double Threshold,
    double ActualValue,
    int? StepIndex,
    bool Passed);

public sealed record LoadTestLiveSnapshot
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
    public IReadOnlyDictionary<int, long> StatusCodes { get; init; } = new Dictionary<int, long>();
    public IReadOnlyList<LoadStepMetrics> Steps { get; init; } = [];
    public IReadOnlyList<LoadThresholdResult> Thresholds { get; init; } = [];
    public IReadOnlyList<LoadErrorSample> RecentErrors { get; init; } = [];
}

public sealed record LoadTestSummary
{
    public required string RunId { get; init; }
    public required RunStatus Status { get; init; }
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
    public IReadOnlyDictionary<int, long> StatusCodes { get; init; } = new Dictionary<int, long>();
    public IReadOnlyList<LoadStepMetrics> Steps { get; init; } = [];
    public IReadOnlyList<LoadThresholdResult> Thresholds { get; init; } = [];
    public bool? AllThresholdsPassed { get; init; }
    public IReadOnlyList<LoadTimeSeriesPoint> TimeSeries { get; init; } = [];
    public IReadOnlyList<LoadErrorSample> RecentErrors { get; init; } = [];
    public string? ErrorMessage { get; init; }
}

public abstract record LoadTestEvent(string RunId, DateTimeOffset TimestampUtc);

public sealed record LoadTestStartedEvent(
    string RunId,
    DateTimeOffset TimestampUtc,
    int TotalDurationSeconds,
    int PeakVus) : LoadTestEvent(RunId, TimestampUtc);

public sealed record LoadTestTickEvent(
    string RunId,
    DateTimeOffset TimestampUtc,
    int ElapsedSeconds,
    int TotalDurationSeconds,
    int ActiveVus,
    int TargetVus,
    LoadTimeSeriesPoint LatestPoint,
    LoadTestLiveSnapshot LiveSnapshot) : LoadTestEvent(RunId, TimestampUtc);

public sealed record LoadTestCompletedEvent(
    string RunId,
    DateTimeOffset TimestampUtc,
    LoadTestSummary Summary) : LoadTestEvent(RunId, TimestampUtc);

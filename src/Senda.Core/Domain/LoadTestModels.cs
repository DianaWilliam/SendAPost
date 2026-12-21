namespace Senda.Core.Domain;

public enum LoadProfileKind
{
    FixedVus,
    RampUp,
    Stages,
    TargetRps
}

public enum DataDistributionMode
{
    RoundRobin,
    Random
}

public enum LoadThresholdMetric
{
    LatencyP50Ms,
    LatencyP90Ms,
    LatencyP95Ms,
    LatencyP99Ms,
    LatencyAvgMs,
    LatencyMaxMs,
    ErrorRatePct,
    RpsAvg,
    ChecksPassRatePct
}

public enum LoadThresholdOperator
{
    LessThan,
    LessThanOrEqual,
    GreaterThan,
    GreaterThanOrEqual
}

public sealed record LoadStageDefinition(
    int DurationSeconds,
    int TargetVus);

public sealed record LoadProfileDefinition
{
    public const int MinVus = 1;
    public const int MaxVus = 500;
    public const int HighLoadWarningVus = 100;
    public const int MinDurationSeconds = 1;
    public const int MaxDurationSeconds = 3600;
    public const int MinTargetRps = 1;
    public const int MaxTargetRps = 5000;
    public const int HighLoadWarningRps = 1000;
    public const int MaxStages = 20;
    public const int MaxThinkTimeMs = 60_000;

    public LoadProfileKind Kind { get; init; } = LoadProfileKind.FixedVus;
    public int Vus { get; init; } = 10;
    public int StartVus { get; init; } = 1;
    public int DurationSeconds { get; init; } = 30;
    public int RampUpSeconds { get; init; } = 10;
    public int HoldSeconds { get; init; } = 20;
    public IReadOnlyList<LoadStageDefinition> Stages { get; init; } = [];
    public int TargetRps { get; init; } = 20;
    public int MaxVusLimit { get; init; } = 100;

    public int ComputeTotalDurationSeconds()
    {
        return Kind switch
        {
            LoadProfileKind.FixedVus => Math.Max(0, DurationSeconds),
            LoadProfileKind.RampUp => Math.Max(0, RampUpSeconds) + Math.Max(0, HoldSeconds),
            LoadProfileKind.Stages => Stages.Sum(static s => Math.Max(0, s.DurationSeconds)),
            LoadProfileKind.TargetRps => Math.Max(0, DurationSeconds),
            _ => Math.Max(0, DurationSeconds)
        };
    }

    public int ComputePeakVus()
    {
        return Kind switch
        {
            LoadProfileKind.FixedVus => Math.Clamp(Vus, MinVus, MaxVus),
            LoadProfileKind.RampUp => Math.Clamp(Math.Max(StartVus, Vus), MinVus, MaxVus),
            LoadProfileKind.Stages => Stages.Count == 0
                ? MinVus
                : Math.Clamp(Stages.Max(static s => s.TargetVus), MinVus, MaxVus),
            LoadProfileKind.TargetRps => Math.Clamp(MaxVusLimit, MinVus, MaxVus),
            _ => Math.Clamp(Vus, MinVus, MaxVus)
        };
    }
}

public sealed record LoadAssertionSpec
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

public sealed record LoadExtractionSpec(
    string JsonPath,
    string VariableKey,
    bool IsSecret = false,
    bool FailIfMissing = false);

public sealed record LoadScenarioStepDefinition
{
    public required string RequestId { get; init; }
    public TransportProfile? TransportOverride { get; init; }
    public IReadOnlyList<LoadAssertionSpec> Assertions { get; init; } = [];
    public IReadOnlyList<LoadExtractionSpec> Extractions { get; init; } = [];
}

public sealed record LoadThresholdDefinition(
    string Id,
    LoadThresholdMetric Metric,
    LoadThresholdOperator Operator,
    double Threshold,
    int? StepIndex = null,
    string? Label = null);

public sealed record LoadScenarioDefinition
{
    public required string Id { get; init; }
    public required string Name { get; init; }
    public string? Description { get; init; }
    public string? EnvironmentId { get; init; }
    public LoadProfileDefinition Profile { get; init; } = new();
    public IReadOnlyList<LoadScenarioStepDefinition> Steps { get; init; } = [];
    public string? DataFilePath { get; init; }
    public DataDistributionMode DataDistribution { get; init; } = DataDistributionMode.RoundRobin;
    public int ThinkTimeMs { get; init; }
    public int IterationDelayMs { get; init; }
    public bool CookiesPerVu { get; init; }
    public bool IncludeSessionRuntime { get; init; }
    public IReadOnlyList<LoadThresholdDefinition> Thresholds { get; init; } = [];
}

public sealed record LoadHistoryStepSummary(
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

public sealed record LoadHistoryEntry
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
    public IReadOnlyList<LoadHistoryStepSummary> Steps { get; init; } = [];
}

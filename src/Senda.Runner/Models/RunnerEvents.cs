namespace Senda.Runner.Models;

public enum StepStatus
{
    Passed,
    Failed,
    Skipped,
    Canceled
}

public enum RunStatus
{
    Completed,
    Canceled,
    Failed
}

public sealed record StepExecutionOutcome
{
    public required int IterationIndex { get; init; }
    public required int StepIndex { get; init; }
    public required string RequestId { get; init; }
    public required string RequestName { get; init; }
    public required string Method { get; init; }
    public string? ResolvedUrl { get; init; }
    public required StepStatus Status { get; init; }
    public int? StatusCode { get; init; }
    public string? ReasonPhrase { get; init; }
    public required DateTimeOffset StartedAtUtc { get; init; }
    public double TimeToFirstByteMs { get; init; }
    public double TotalDurationMs { get; init; }
    public long BodySizeBytes { get; init; }
    public long HeadersSizeBytes { get; init; }
    public string? FailureKind { get; init; }
    public string? ErrorMessage { get; init; }
    public IReadOnlyList<AssertionResult> Assertions { get; init; } = [];
    public IReadOnlyList<ExtractionResult> Extractions { get; init; } = [];
    public string? ResponseSnippet { get; init; }
    public IReadOnlyList<string> UnresolvedVariables { get; init; } = [];
}

public sealed record RunnerSummary
{
    public required string RunId { get; init; }
    public required RunStatus Status { get; init; }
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

public abstract record RunnerEvent(string RunId, DateTimeOffset TimestampUtc);

public sealed record RunStartedEvent(
    string RunId,
    DateTimeOffset TimestampUtc,
    int TotalIterations,
    int TotalSteps) : RunnerEvent(RunId, TimestampUtc);

public sealed record IterationStartedEvent(
    string RunId,
    DateTimeOffset TimestampUtc,
    int IterationIndex) : RunnerEvent(RunId, TimestampUtc);

public sealed record StepCompletedEvent(
    string RunId,
    DateTimeOffset TimestampUtc,
    StepExecutionOutcome Outcome) : RunnerEvent(RunId, TimestampUtc);

public sealed record IterationCompletedEvent(
    string RunId,
    DateTimeOffset TimestampUtc,
    int IterationIndex,
    bool Passed,
    double DurationMs) : RunnerEvent(RunId, TimestampUtc);

public sealed record RunCompletedEvent(
    string RunId,
    DateTimeOffset TimestampUtc,
    RunnerSummary Summary) : RunnerEvent(RunId, TimestampUtc);

using Senda.Core.Domain;
using Senda.Core.Variables;

namespace Senda.Runner.Models;

public enum FailurePolicy
{
    ContinueAll,
    StopIterationOnFailure,
    StopRunOnFailure
}

public sealed record RunOptions
{
    public const int MinConcurrency = 1;
    public const int MaxAllowedConcurrency = 32;
    public const int MinDelayMs = 0;
    public const int MaxAllowedDelayMs = 60_000;
    public const int MinIterations = 1;
    public const int MaxAllowedIterations = 10_000;
    public const int DefaultMaxSnippetLength = 2048;

    public int MaxConcurrency { get; init; } = 1;
    public int DelayBetweenRequestsMs { get; init; }
    public FailurePolicy FailurePolicy { get; init; } = FailurePolicy.ContinueAll;
    public bool IncludeSessionRuntime { get; init; }
    public bool CaptureResponseSnippet { get; init; }
    public int MaxSnippetLength { get; init; } = DefaultMaxSnippetLength;
    public int Iterations { get; init; } = 1;
}

public sealed record RunnerStepDefinition
{
    public required int StepIndex { get; init; }
    public required RequestDefinition Request { get; init; }
    public TransportProfile? TransportOverride { get; init; }
    public AuthDefinition? EffectiveAuth { get; init; }
    public IReadOnlyList<AssertionRule> Assertions { get; init; } = [];
    public IReadOnlyList<ExtractionRule> Extractions { get; init; } = [];
}

public sealed record RunPlan
{
    public required string RunId { get; init; }
    public required IReadOnlyList<RunnerStepDefinition> Steps { get; init; }
    public required VariableScopeChain BaseScopeChain { get; init; }
    public IReadOnlyDictionary<string, VariableValue> InitialRuntimeVariables { get; init; } =
        new Dictionary<string, VariableValue>(StringComparer.Ordinal);
    public IReadOnlyList<DataFileRow>? DataRows { get; init; }
    public TransportProfile DefaultTransport { get; init; } = TransportProfile.Default;
    public RunOptions Options { get; init; } = new();
    public Func<ResolvedHttpRequest, ResolvedHttpRequest>? RequestTransform { get; init; }
}

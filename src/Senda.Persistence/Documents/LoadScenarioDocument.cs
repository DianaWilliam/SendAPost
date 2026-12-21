namespace Senda.Persistence.Documents;

public sealed record LoadStageDocument
{
    public int DurationSeconds { get; init; }
    public int TargetVus { get; init; }
}

public sealed record LoadProfileDocument
{
    public string Kind { get; init; } = "fixedVus";
    public int Vus { get; init; } = 10;
    public int StartVus { get; init; } = 1;
    public int DurationSeconds { get; init; } = 30;
    public int RampUpSeconds { get; init; } = 10;
    public int HoldSeconds { get; init; } = 20;
    public IReadOnlyList<LoadStageDocument> Stages { get; init; } = [];
    public int TargetRps { get; init; } = 20;
    public int MaxVusLimit { get; init; } = 100;
}

public sealed record LoadAssertionDocument
{
    public string? Name { get; init; }
    public string Kind { get; init; } = string.Empty;
    public string? Target { get; init; }
    public string? ExpectedValue { get; init; }
    public int? ExpectedInt { get; init; }
    public int? MinInt { get; init; }
    public int? MaxInt { get; init; }
    public double? MaxDurationMs { get; init; }
    public bool IgnoreCase { get; init; }
}

public sealed record LoadExtractionDocument
{
    public string JsonPath { get; init; } = string.Empty;
    public string VariableKey { get; init; } = string.Empty;
    public bool IsSecret { get; init; }
    public bool FailIfMissing { get; init; }
}

public sealed record LoadScenarioStepDocument
{
    public string RequestId { get; init; } = string.Empty;
    public TransportProfileDocument? TransportOverride { get; init; }
    public IReadOnlyList<LoadAssertionDocument> Assertions { get; init; } = [];
    public IReadOnlyList<LoadExtractionDocument> Extractions { get; init; } = [];
}

public sealed record LoadThresholdDocument
{
    public string Id { get; init; } = string.Empty;
    public string Metric { get; init; } = string.Empty;
    public string Operator { get; init; } = string.Empty;
    public double Threshold { get; init; }
    public int? StepIndex { get; init; }
    public string? Label { get; init; }
}

public sealed record LoadScenarioDocument
{
    public int SchemaVersion { get; init; } = SchemaConstants.CurrentSchemaVersion;
    public string Id { get; init; } = string.Empty;
    public string Name { get; init; } = string.Empty;
    public string? Description { get; init; }
    public string? EnvironmentId { get; init; }
    public LoadProfileDocument Profile { get; init; } = new();
    public IReadOnlyList<LoadScenarioStepDocument> Steps { get; init; } = [];
    public string? DataFilePath { get; init; }
    public string DataDistribution { get; init; } = "roundRobin";
    public int ThinkTimeMs { get; init; }
    public int IterationDelayMs { get; init; }
    public bool CookiesPerVu { get; init; }
    public bool IncludeSessionRuntime { get; init; }
    public IReadOnlyList<LoadThresholdDocument> Thresholds { get; init; } = [];
}

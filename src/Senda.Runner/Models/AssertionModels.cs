namespace Senda.Runner.Models;

public enum AssertionKind
{
    StatusCodeEquals,
    StatusCodeRange,
    MaxDurationMs,
    HeaderExists,
    HeaderEquals,
    BodyContains,
    JsonPathExists,
    JsonPathEquals,
    JsonPathContains
}

public sealed record AssertionRule
{
    public string? Name { get; init; }
    public required AssertionKind Kind { get; init; }
    public string? Target { get; init; }
    public string? ExpectedValue { get; init; }
    public int? ExpectedInt { get; init; }
    public int? MinInt { get; init; }
    public int? MaxInt { get; init; }
    public double? MaxDurationMs { get; init; }
    public bool IgnoreCase { get; init; }
}

public sealed record AssertionResult(
    string Label,
    AssertionKind Kind,
    bool Passed,
    string? Expected,
    string? Actual,
    string? ErrorMessage);

namespace Senda.Runner.Models;

public sealed record ExtractionRule(
    string JsonPath,
    string VariableKey,
    bool IsSecret = false,
    bool FailIfMissing = false);

public sealed record ExtractionResult(
    string VariableKey,
    string JsonPath,
    bool Succeeded,
    bool IsSecret,
    string? ValuePreview,
    string? ErrorMessage);

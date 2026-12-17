namespace Senda.Core.Domain;

public sealed record VariableDefinition(
    string Key,
    string Value,
    bool IsSecret = false,
    bool Enabled = true,
    string? Description = null);

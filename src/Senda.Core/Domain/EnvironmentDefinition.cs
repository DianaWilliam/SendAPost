namespace Senda.Core.Domain;

public sealed record EnvironmentDefinition
{
    public required string Id { get; init; }
    public required string Name { get; init; }
    public IReadOnlyList<VariableDefinition> Variables { get; init; } = [];
}

namespace Senda.Core.Domain;

public sealed record WorkspaceConfig
{
    public required string Id { get; init; }
    public required string Name { get; init; }
    public TransportProfile? DefaultTransport { get; init; }
    public IReadOnlyList<VariableDefinition> Variables { get; init; } = [];
    public AuthDefinition? Auth { get; init; }
}

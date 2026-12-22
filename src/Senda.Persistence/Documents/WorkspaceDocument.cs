namespace Senda.Persistence.Documents;

public sealed record WorkspaceDocument
{
    public int SchemaVersion { get; init; } = SchemaConstants.CurrentSchemaVersion;
    public string Id { get; init; } = string.Empty;
    public string Name { get; init; } = string.Empty;
    public TransportProfileDocument? DefaultTransport { get; init; }
    public IReadOnlyList<VariableEntryDocument>? Variables { get; init; }
    public AuthDocument? Auth { get; init; }
}

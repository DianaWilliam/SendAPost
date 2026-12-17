namespace Senda.Persistence.Documents;

public sealed record EnvironmentDocument
{
    public int SchemaVersion { get; init; } = SchemaConstants.CurrentSchemaVersion;
    public string Id { get; init; } = string.Empty;
    public string Name { get; init; } = string.Empty;
    public IReadOnlyList<VariableEntryDocument>? Variables { get; init; }
}

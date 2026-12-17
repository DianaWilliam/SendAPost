namespace Senda.Persistence.Documents;

public sealed record WorkspaceSecretsDocument
{
    public int SchemaVersion { get; init; } = SchemaConstants.CurrentSchemaVersion;
    public IReadOnlyDictionary<string, string>? Workspace { get; init; }
    public IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>>? Environments { get; init; }
}

public sealed record GlobalSecretsDocument
{
    public int SchemaVersion { get; init; } = SchemaConstants.CurrentSchemaVersion;
    public IReadOnlyDictionary<string, string>? Variables { get; init; }
}

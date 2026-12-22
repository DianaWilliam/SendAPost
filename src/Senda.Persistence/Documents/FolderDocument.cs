namespace Senda.Persistence.Documents;

public sealed record FolderDocument
{
    public int SchemaVersion { get; init; } = SchemaConstants.CurrentSchemaVersion;
    public string Id { get; init; } = string.Empty;
    public string Name { get; init; } = string.Empty;
    public IReadOnlyList<string>? ItemOrder { get; init; }
    public AuthDocument? Auth { get; init; }
}

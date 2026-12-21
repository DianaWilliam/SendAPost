namespace Senda.Persistence.Documents;

public sealed record RecentWorkspaceDocument
{
    public string Name { get; init; } = string.Empty;
    public string RootPath { get; init; } = string.Empty;
    public DateTimeOffset LastOpenedAtUtc { get; init; }
}

public sealed record GlobalConfigDocument
{
    public int SchemaVersion { get; init; } = SchemaConstants.CurrentSchemaVersion;
    public IReadOnlyList<VariableEntryDocument>? Variables { get; init; }
    public IReadOnlyList<RecentWorkspaceDocument>? RecentWorkspaces { get; init; }
    public string? LastActiveWorkspacePath { get; init; }
}

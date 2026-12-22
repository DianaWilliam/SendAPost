namespace Senda.Core.Domain;

public sealed record RecentWorkspaceEntry(
    string Name,
    string RootPath,
    DateTimeOffset LastOpenedAtUtc,
    string? LastActiveEnvironmentId = null);

public sealed record GlobalConfig
{
    public static GlobalConfig Empty { get; } = new();

    public IReadOnlyList<VariableDefinition> Variables { get; init; } = [];
    public IReadOnlyList<RecentWorkspaceEntry> RecentWorkspaces { get; init; } = [];
    public string? LastActiveWorkspacePath { get; init; }
    public AppSettings Settings { get; init; } = AppSettings.Default;
}

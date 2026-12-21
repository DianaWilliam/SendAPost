namespace Senda.Core.Domain;

public sealed record PersistedItem<T>(
    string RelativePath,
    T Value);

public sealed record WorkspaceSnapshot
{
    public required string RootPath { get; init; }
    public required WorkspaceConfig Config { get; init; }
    public IReadOnlyList<PersistedItem<EnvironmentDefinition>> Environments { get; init; } = [];
    public IReadOnlyList<PersistedItem<FolderDefinition>> Folders { get; init; } = [];
    public IReadOnlyList<PersistedItem<RequestDefinition>> Requests { get; init; } = [];
    public IReadOnlyList<PersistedItem<LoadScenarioDefinition>> LoadScenarios { get; init; } = [];
}

namespace Senda.Core.Domain;

public sealed record FolderDefinition
{
    public required string Id { get; init; }
    public required string Name { get; init; }
    public required string RelativePath { get; init; }
    public IReadOnlyList<string> ItemOrder { get; init; } = [];
    public AuthDefinition? Auth { get; init; }
}

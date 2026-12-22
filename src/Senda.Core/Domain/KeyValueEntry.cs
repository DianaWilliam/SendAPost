namespace Senda.Core.Domain;

public sealed record KeyValueEntry(
    string Key,
    string Value,
    bool Enabled = true,
    string? Description = null
);

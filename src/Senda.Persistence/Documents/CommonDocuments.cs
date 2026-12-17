namespace Senda.Persistence.Documents;

public sealed record VariableEntryDocument
{
    public string Key { get; init; } = string.Empty;
    public string? Value { get; init; }
    public bool IsSecret { get; init; }
    public bool Enabled { get; init; } = true;
    public string? Description { get; init; }
}

public sealed record KeyValueEntryDocument
{
    public string Key { get; init; } = string.Empty;
    public string Value { get; init; } = string.Empty;
    public bool Enabled { get; init; } = true;
    public string? Description { get; init; }
}

public sealed record TransportProfileDocument
{
    public bool VerifySsl { get; init; } = true;
    public bool FollowRedirects { get; init; } = true;
    public int MaxRedirects { get; init; } = 10;
    public int TimeoutMs { get; init; } = 30_000;
    public string? ProxyUri { get; init; }
    public bool UseCookies { get; init; }
}

public sealed record MultipartFieldDocument
{
    public string Kind { get; init; } = "text";
    public string Name { get; init; } = string.Empty;
    public string? Value { get; init; }
    public string? FilePath { get; init; }
    public string? FileName { get; init; }
    public bool Enabled { get; init; } = true;
    public string? ContentType { get; init; }
}

public sealed record RequestBodyDocument
{
    public string Type { get; init; } = "none";
    public string? Content { get; init; }
    public string? ContentType { get; init; }
    public IReadOnlyList<KeyValueEntryDocument>? Fields { get; init; }
    public IReadOnlyList<MultipartFieldDocument>? Parts { get; init; }
}

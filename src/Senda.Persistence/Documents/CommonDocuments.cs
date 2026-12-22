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

public sealed record AuthDocument
{
    private readonly string? _basicSecret;

    public AuthDocument()
    {
    }

    public AuthDocument(
        string type,
        string? token,
        string? prefix,
        string? username,
        string? basicSecret,
        string? key,
        string? value,
        string? placement,
        string? tokenUrl,
        string? clientId,
        string? clientSecret,
        string? scope,
        string? audience,
        string? clientAuthMode)
    {
        Type = type;
        Token = token;
        Prefix = prefix;
        Username = username;
        _basicSecret = basicSecret;
        Key = key;
        Value = value;
        Placement = placement;
        TokenUrl = tokenUrl;
        ClientId = clientId;
        ClientSecret = clientSecret;
        Scope = scope;
        Audience = audience;
        ClientAuthMode = clientAuthMode;
    }

    public string Type { get; init; } = "inherit";
    public string? Token { get; init; }
    public string? Prefix { get; init; }
    public string? Username { get; init; }
    public string? Password { get => _basicSecret; init => _basicSecret = value; }
    public string? Key { get; init; }
    public string? Value { get; init; }
    public string? Placement { get; init; }
    public string? TokenUrl { get; init; }
    public string? ClientId { get; init; }
    public string? ClientSecret { get; init; }
    public string? Scope { get; init; }
    public string? Audience { get; init; }
    public string? ClientAuthMode { get; init; }
}

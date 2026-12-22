namespace Senda.Core.Domain;

public enum AuthType
{
    Inherit = 0,
    None = 1,
    Bearer = 2,
    Basic = 3,
    ApiKey = 4,
    OAuth2ClientCredentials = 5
}

public enum ApiKeyPlacement
{
    Header = 0,
    Query = 1
}

public enum OAuth2ClientAuthMode
{
    Body = 0,
    BasicHeader = 1
}

public sealed record AuthDefinition
{
    private readonly string? _basicSecret;

    public AuthDefinition()
    {
    }

    private AuthDefinition(string? username, string? basicSecret)
    {
        Type = AuthType.Basic;
        Username = username;
        _basicSecret = basicSecret;
    }

    public AuthType Type { get; init; } = AuthType.Inherit;

    // Bearer
    public string? Token { get; init; }
    public string? Prefix { get; init; } = "Bearer";

    // Basic
    public string? Username { get; init; }
    public string? Password { get => _basicSecret; init => _basicSecret = value; }

    // ApiKey
    public string? Key { get; init; }
    public string? Value { get; init; }
    public ApiKeyPlacement Placement { get; init; } = ApiKeyPlacement.Header;

    // OAuth2 Client Credentials
    public string? TokenUrl { get; init; }
    public string? ClientId { get; init; }
    public string? ClientSecret { get; init; }
    public string? Scope { get; init; }
    public string? Audience { get; init; }
    public OAuth2ClientAuthMode ClientAuthMode { get; init; } = OAuth2ClientAuthMode.Body;

    public static AuthDefinition Inherit { get; } = new() { Type = AuthType.Inherit };
    public static AuthDefinition None { get; } = new() { Type = AuthType.None };

    public static AuthDefinition CreateBasic(string? username, string? basicSecret) =>
        new(username, basicSecret);
}

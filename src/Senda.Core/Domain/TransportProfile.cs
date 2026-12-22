namespace Senda.Core.Domain;

public sealed record TransportCacheKey(
    bool VerifySsl,
    bool FollowRedirects,
    int MaxRedirects,
    Uri? ProxyUri,
    bool UseCookies);

public sealed record TransportProfile
{
    public static TransportProfile Default { get; } = new();

    public bool VerifySsl { get; init; } = true;
    public bool FollowRedirects { get; init; } = true;
    public int MaxRedirects { get; init; } = 10;
    public TimeSpan Timeout { get; init; } = TimeSpan.FromSeconds(30);
    public Uri? ProxyUri { get; init; }
    public bool UseCookies { get; init; }

    public TransportCacheKey ToCacheKey() =>
        new(VerifySsl, FollowRedirects, MaxRedirects, ProxyUri, UseCookies);
}

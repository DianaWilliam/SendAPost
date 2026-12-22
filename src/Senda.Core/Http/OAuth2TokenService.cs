using System.Collections.Concurrent;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Senda.Core.Domain;

namespace Senda.Core.Http;

public sealed record OAuth2ClientCredentialsRequest(
    string TokenUrl,
    string ClientId,
    string ClientSecret,
    string? Scope = null,
    string? Audience = null,
    OAuth2ClientAuthMode ClientAuthMode = OAuth2ClientAuthMode.Body);

public interface IOAuth2TokenService
{
    Task<string> GetAccessTokenAsync(
        OAuth2ClientCredentialsRequest request,
        TransportProfile? profile = null,
        CancellationToken cancellationToken = default);

    void ClearCache();
}

public sealed class OAuth2TokenService : IOAuth2TokenService, IDisposable
{
    private static readonly TimeSpan ExpiryRefreshBuffer = TimeSpan.FromSeconds(30);

    private readonly IHttpTransportPool _transportPool;
    private readonly TimeProvider _timeProvider;
    private readonly ConcurrentDictionary<CacheKey, CachedToken> _cache = new();
    private readonly ConcurrentDictionary<CacheKey, SemaphoreSlim> _locks = new();
    private int _disposed;

    public OAuth2TokenService(
        IHttpTransportPool transportPool,
        TimeProvider? timeProvider = null)
    {
        ArgumentNullException.ThrowIfNull(transportPool);
        _transportPool = transportPool;
        _timeProvider = timeProvider ?? TimeProvider.System;
    }

    public async Task<string> GetAccessTokenAsync(
        OAuth2ClientCredentialsRequest request,
        TransportProfile? profile = null,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentNullException.ThrowIfNull(request);

        if (string.IsNullOrWhiteSpace(request.TokenUrl))
        {
            throw new ArgumentException("OAuth2 token URL is required.", nameof(request));
        }

        if (!Uri.TryCreate(request.TokenUrl.Trim(), UriKind.Absolute, out Uri? tokenUri))
        {
            throw new ArgumentException($"OAuth2 token URL is not a valid absolute URI: '{request.TokenUrl}'.", nameof(request));
        }

        var key = new CacheKey(
            tokenUri.AbsoluteUri,
            request.ClientId ?? string.Empty,
            request.Scope ?? string.Empty,
            request.Audience ?? string.Empty);

        if (TryGetValidCachedToken(key, out string? cachedToken))
        {
            return cachedToken;
        }

        SemaphoreSlim gate = _locks.GetOrAdd(key, static _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            if (TryGetValidCachedToken(key, out cachedToken))
            {
                return cachedToken;
            }

            CachedToken fresh = await FetchTokenAsync(tokenUri, request, profile ?? TransportProfile.Default, cancellationToken)
                .ConfigureAwait(false);
            _cache[key] = fresh;
            return fresh.AccessToken;
        }
        finally
        {
            gate.Release();
        }
    }

    public void ClearCache() => _cache.Clear();

    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0)
        {
            return;
        }

        foreach (SemaphoreSlim gate in _locks.Values)
        {
            gate.Dispose();
        }

        _locks.Clear();
        _cache.Clear();
    }

    private bool TryGetValidCachedToken(CacheKey key, [System.Diagnostics.CodeAnalysis.NotNullWhen(true)] out string? token)
    {
        if (_cache.TryGetValue(key, out CachedToken? entry))
        {
            DateTimeOffset now = _timeProvider.GetUtcNow();
            if (entry.ExpiresAtUtc - now > ExpiryRefreshBuffer)
            {
                token = entry.AccessToken;
                return true;
            }
        }

        token = null;
        return false;
    }

    private async Task<CachedToken> FetchTokenAsync(
        Uri tokenUri,
        OAuth2ClientCredentialsRequest request,
        TransportProfile profile,
        CancellationToken cancellationToken)
    {
        var formFields = new List<KeyValuePair<string, string>>
        {
            new("grant_type", "client_credentials")
        };

        if (request.ClientAuthMode == OAuth2ClientAuthMode.Body)
        {
            formFields.Add(new("client_id", request.ClientId ?? string.Empty));
            formFields.Add(new("client_secret", request.ClientSecret ?? string.Empty));
        }

        if (!string.IsNullOrWhiteSpace(request.Scope))
        {
            formFields.Add(new("scope", request.Scope.Trim()));
        }

        if (!string.IsNullOrWhiteSpace(request.Audience))
        {
            formFields.Add(new("audience", request.Audience.Trim()));
        }

        using var httpRequest = new HttpRequestMessage(HttpMethod.Post, tokenUri)
        {
            Content = new FormUrlEncodedContent(formFields)
        };
        httpRequest.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));

        if (request.ClientAuthMode == OAuth2ClientAuthMode.BasicHeader)
        {
            string rawCredentials = $"{request.ClientId ?? string.Empty}:{request.ClientSecret ?? string.Empty}";
            string encoded = Convert.ToBase64String(Encoding.UTF8.GetBytes(rawCredentials));
            httpRequest.Headers.Authorization = new AuthenticationHeaderValue("Basic", encoded);
        }

        using HttpInvokerLease lease = _transportPool.RentInvoker(profile);
        using HttpResponseMessage response = await lease.Invoker
            .SendAsync(httpRequest, cancellationToken)
            .ConfigureAwait(false);

        string payload = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"OAuth2 token request failed with HTTP {(int)response.StatusCode} ({response.ReasonPhrase}).");
        }

        using JsonDocument doc = JsonDocument.Parse(payload);
        JsonElement root = doc.RootElement;

        if (!root.TryGetProperty("access_token", out JsonElement tokenElement) ||
            tokenElement.ValueKind != JsonValueKind.String)
        {
            throw new InvalidOperationException("OAuth2 token response is missing string property 'access_token'.");
        }

        string accessToken = tokenElement.GetString() ?? string.Empty;
        if (string.IsNullOrEmpty(accessToken))
        {
            throw new InvalidOperationException("OAuth2 token response returned an empty 'access_token'.");
        }

        int expiresInSeconds = 3600;
        if (root.TryGetProperty("expires_in", out JsonElement expiresElement))
        {
            if (expiresElement.ValueKind == JsonValueKind.Number && expiresElement.TryGetInt32(out int numericExpiry))
            {
                expiresInSeconds = Math.Max(0, numericExpiry);
            }
            else if (expiresElement.ValueKind == JsonValueKind.String &&
                     int.TryParse(expiresElement.GetString(), out int stringExpiry))
            {
                expiresInSeconds = Math.Max(0, stringExpiry);
            }
        }

        DateTimeOffset expiresAtUtc = _timeProvider.GetUtcNow().AddSeconds(expiresInSeconds);
        return new CachedToken(accessToken, expiresAtUtc);
    }

    private readonly record struct CacheKey(
        string TokenUrl,
        string ClientId,
        string Scope,
        string Audience);

    private sealed record CachedToken(
        string AccessToken,
        DateTimeOffset ExpiresAtUtc);
}

using System.Collections.Concurrent;
using System.Net;
using Senda.Core.Domain;

namespace Senda.Core.Http;

public interface IHttpTransportPool : IDisposable
{
    HttpMessageInvoker RentInvoker(TransportProfile profile);
    void Clear();
}

public sealed class HttpTransportPool : IHttpTransportPool
{
    private readonly ConcurrentDictionary<TransportProfile, Lazy<HttpMessageInvoker>> _invokers = new();
    private readonly int _maxCachedProfiles;
    private bool _disposed;

    public HttpTransportPool(int maxCachedProfiles = 64)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(maxCachedProfiles, 1);
        _maxCachedProfiles = maxCachedProfiles;
    }

    public HttpMessageInvoker RentInvoker(TransportProfile profile)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentNullException.ThrowIfNull(profile);

        if (_invokers.Count >= _maxCachedProfiles && !_invokers.ContainsKey(profile))
        {
            Clear();
        }

        Lazy<HttpMessageInvoker> lazyInvoker = _invokers.GetOrAdd(
            profile,
            static p => new Lazy<HttpMessageInvoker>(
                () => CreateInvoker(p),
                LazyThreadSafetyMode.ExecutionAndPublication));

        return lazyInvoker.Value;
    }

    public void Clear()
    {
        foreach (var key in _invokers.Keys)
        {
            if (_invokers.TryRemove(key, out Lazy<HttpMessageInvoker>? lazy) && lazy.IsValueCreated)
            {
                lazy.Value.Dispose();
            }
        }
    }

    public void Dispose()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        Clear();
    }

    private static HttpMessageInvoker CreateInvoker(TransportProfile profile)
    {
        var handler = new SocketsHttpHandler
        {
            PooledConnectionLifetime = TimeSpan.FromMinutes(5),
            PooledConnectionIdleTimeout = TimeSpan.FromMinutes(2),
            UseCookies = profile.UseCookies,
            AllowAutoRedirect = profile.FollowRedirects,
            MaxAutomaticRedirections = profile.MaxRedirects,
            AutomaticDecompression = DecompressionMethods.All
        };

        if (!profile.VerifySsl)
        {
            handler.SslOptions.RemoteCertificateValidationCallback = static (_, _, _, _) => true;
        }

        if (profile.ProxyUri is not null)
        {
            handler.Proxy = new WebProxy(profile.ProxyUri);
            handler.UseProxy = true;
        }

        return new HttpMessageInvoker(handler, disposeHandler: true);
    }
}
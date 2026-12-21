using System.Collections.Concurrent;
using System.Net;
using Senda.Core.Domain;

namespace Senda.Core.Http;

public interface ILoadTransportFactory
{
    IHttpTransportPool CreatePool(int maxConcurrency, bool cookiesPerVu);
    IHttpTransportPool CreateVuPool(int maxConnectionsPerServer = 16);
}

public sealed class LoadTransportFactory : ILoadTransportFactory
{
    public IHttpTransportPool CreatePool(int maxConcurrency, bool cookiesPerVu)
    {
        int connections = Math.Max(64, maxConcurrency);
        return new LoadTransportPool(connections, useCookies: cookiesPerVu);
    }

    public IHttpTransportPool CreateVuPool(int maxConnectionsPerServer = 16)
    {
        int connections = Math.Max(1, maxConnectionsPerServer);
        return new LoadTransportPool(connections, useCookies: true);
    }
}

public sealed class LoadTransportPool : IHttpTransportPool
{
    private readonly ConcurrentDictionary<TransportCacheKey, HttpMessageInvoker> _invokers = new();
    private readonly int _maxConnectionsPerServer;
    private readonly bool _useCookies;
    private readonly CookieContainer? _cookieContainer;
    private int _disposed;

    public LoadTransportPool(int maxConnectionsPerServer, bool useCookies)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(maxConnectionsPerServer, 1);

        _maxConnectionsPerServer = maxConnectionsPerServer;
        _useCookies = useCookies;
        _cookieContainer = useCookies ? new CookieContainer() : null;
    }

    public HttpInvokerLease RentInvoker(TransportProfile profile)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentNullException.ThrowIfNull(profile);

        TransportCacheKey key = profile.ToCacheKey();
        HttpMessageInvoker invoker = _invokers.GetOrAdd(key, CreateInvoker);
        return new HttpInvokerLease(invoker);
    }

    public void Clear()
    {
        foreach (KeyValuePair<TransportCacheKey, HttpMessageInvoker> kv in _invokers.ToArray())
        {
            if (_invokers.TryRemove(kv))
            {
                kv.Value.Dispose();
            }
        }
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0)
        {
            return;
        }

        Clear();
    }

    private HttpMessageInvoker CreateInvoker(TransportCacheKey key)
    {
        var handler = new SocketsHttpHandler
        {
            MaxConnectionsPerServer = _maxConnectionsPerServer,
            PooledConnectionLifetime = TimeSpan.FromMinutes(2),
            PooledConnectionIdleTimeout = TimeSpan.FromMinutes(1),
            UseCookies = _useCookies,
            AllowAutoRedirect = key.FollowRedirects,
            MaxAutomaticRedirections = key.MaxRedirects,
            AutomaticDecompression = DecompressionMethods.All
        };

        if (_cookieContainer is not null)
        {
            handler.CookieContainer = _cookieContainer;
        }

        if (!key.VerifySsl)
        {
#pragma warning disable CA5359 // Opt-out explícito por TransportProfile quando VerifySsl = false
            handler.SslOptions.RemoteCertificateValidationCallback = static (_, _, _, _) => true;
#pragma warning restore CA5359
        }

        if (key.ProxyUri is not null)
        {
            handler.Proxy = new WebProxy(key.ProxyUri);
            handler.UseProxy = true;
        }

        return new HttpMessageInvoker(handler, disposeHandler: true);
    }
}

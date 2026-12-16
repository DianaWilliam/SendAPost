using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net;
using Senda.Core.Domain;

namespace Senda.Core.Http;

public sealed class HttpInvokerLease : IDisposable
{
    private Action? _onDispose;

    public HttpInvokerLease(HttpMessageInvoker invoker, Action? onDispose = null)
    {
        ArgumentNullException.ThrowIfNull(invoker);
        Invoker = invoker;
        _onDispose = onDispose;
    }

    public HttpMessageInvoker Invoker { get; }

    public void Dispose()
    {
        Interlocked.Exchange(ref _onDispose, null)?.Invoke();
    }
}

public interface IHttpTransportPool : IDisposable
{
    HttpInvokerLease RentInvoker(TransportProfile profile);
    void Clear();
}

public sealed class HttpTransportPool : IHttpTransportPool
{
    private readonly ConcurrentDictionary<TransportCacheKey, PooledInvokerEntry> _entries = new();
    private readonly int _maxCachedProfiles;
    private int _disposed;

    public HttpTransportPool(int maxCachedProfiles = 64)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(maxCachedProfiles, 1);
        _maxCachedProfiles = maxCachedProfiles;
    }

    public HttpInvokerLease RentInvoker(TransportProfile profile)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentNullException.ThrowIfNull(profile);

        TransportCacheKey key = profile.ToCacheKey();

        while (true)
        {
            ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);

            PooledInvokerEntry entry = _entries.GetOrAdd(key, static k => new PooledInvokerEntry(k));

            if (!entry.TryAcquire())
            {
                _entries.TryRemove(new KeyValuePair<TransportCacheKey, PooledInvokerEntry>(key, entry));
                continue;
            }

            EvictExcessIfNeeded(key);

            HttpMessageInvoker invoker;
            try
            {
                invoker = entry.GetInvoker();
            }
            catch
            {
                entry.Release();
                _entries.TryRemove(new KeyValuePair<TransportCacheKey, PooledInvokerEntry>(key, entry));
                throw;
            }

            if (Volatile.Read(ref _disposed) != 0)
            {
                entry.Release();
                _entries.TryRemove(new KeyValuePair<TransportCacheKey, PooledInvokerEntry>(key, entry));
                ObjectDisposedException.ThrowIf(true, this);
            }

            return new HttpInvokerLease(invoker, entry.Release);
        }
    }

    public void Clear()
    {
        foreach (KeyValuePair<TransportCacheKey, PooledInvokerEntry> kv in _entries.ToArray())
        {
            if (_entries.TryRemove(kv))
            {
                kv.Value.MarkForDisposal();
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

    private void EvictExcessIfNeeded(TransportCacheKey activeKey)
    {
        if (_entries.Count <= _maxCachedProfiles)
        {
            return;
        }

        int excess = _entries.Count - _maxCachedProfiles;
        foreach (KeyValuePair<TransportCacheKey, PooledInvokerEntry> kv in _entries
            .Where(pair => !pair.Key.Equals(activeKey))
            .OrderBy(pair => pair.Value.LastUsedTicks)
            .Take(excess))
        {
            if (_entries.TryRemove(kv))
            {
                kv.Value.MarkForDisposal();
            }
        }
    }

    private static HttpMessageInvoker CreateInvoker(TransportCacheKey key)
    {
        var handler = new SocketsHttpHandler
        {
            PooledConnectionLifetime = TimeSpan.FromMinutes(5),
            PooledConnectionIdleTimeout = TimeSpan.FromMinutes(2),
            UseCookies = key.UseCookies,
            AllowAutoRedirect = key.FollowRedirects,
            MaxAutomaticRedirections = key.MaxRedirects,
            AutomaticDecompression = DecompressionMethods.All
        };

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

    private sealed class PooledInvokerEntry(TransportCacheKey key)
    {
        private readonly Lazy<HttpMessageInvoker> _lazyInvoker = new(
            () => CreateInvoker(key),
            LazyThreadSafetyMode.ExecutionAndPublication);

        private readonly Lock _sync = new();
        private int _activeLeases;
        private bool _markedForDisposal;
        private bool _disposed;
        private long _lastUsedTicks = Stopwatch.GetTimestamp();

        public long LastUsedTicks => Volatile.Read(ref _lastUsedTicks);

        public bool TryAcquire()
        {
            lock (_sync)
            {
                if (_markedForDisposal)
                {
                    return false;
                }

                _activeLeases++;
                Volatile.Write(ref _lastUsedTicks, Stopwatch.GetTimestamp());
                return true;
            }
        }

        public HttpMessageInvoker GetInvoker() => _lazyInvoker.Value;

        public void Release()
        {
            HttpMessageInvoker? invokerToDispose = null;

            lock (_sync)
            {
                _activeLeases--;
                if (_activeLeases == 0 && _markedForDisposal && !_disposed)
                {
                    _disposed = true;
                    if (_lazyInvoker.IsValueCreated)
                    {
                        invokerToDispose = _lazyInvoker.Value;
                    }
                }
            }

            invokerToDispose?.Dispose();
        }

        public void MarkForDisposal()
        {
            HttpMessageInvoker? invokerToDispose = null;

            lock (_sync)
            {
                _markedForDisposal = true;
                if (_activeLeases == 0 && !_disposed)
                {
                    _disposed = true;
                    if (_lazyInvoker.IsValueCreated)
                    {
                        invokerToDispose = _lazyInvoker.Value;
                    }
                }
            }

            invokerToDispose?.Dispose();
        }
    }
}

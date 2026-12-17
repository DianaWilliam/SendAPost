using Senda.Core.Domain;

namespace Senda.Application.Caching;

public interface IResponseStore
{
    int Count { get; }
    long TotalBodyBytes { get; }

    event EventHandler<string?>? Invalidated;

    string Store(HttpResponseSnapshot snapshot);
    bool TryGet(string responseId, out HttpResponseSnapshot? snapshot);
    bool Remove(string responseId);
    void Clear();
}

public sealed class InMemoryResponseStore : IResponseStore
{
    private const int DefaultMaxEntries = 20;
    private const long DefaultMaxTotalBodyBytes = 100 * 1024 * 1024;

    private readonly int _maxEntries;
    private readonly long _maxTotalBodyBytes;
    private readonly Lock _sync = new();
    private readonly Dictionary<string, LinkedListNode<CacheEntry>> _index = new(StringComparer.Ordinal);
    private readonly LinkedList<CacheEntry> _lruList = new();
    private long _totalBodyBytes;

    public event EventHandler<string?>? Invalidated;

    public InMemoryResponseStore(
        int maxEntries = DefaultMaxEntries,
        long maxTotalBodyBytes = DefaultMaxTotalBodyBytes)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(maxEntries, 1);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxTotalBodyBytes, 1);

        _maxEntries = maxEntries;
        _maxTotalBodyBytes = maxTotalBodyBytes;
    }

    public int Count
    {
        get
        {
            lock (_sync)
            {
                return _index.Count;
            }
        }
    }

    public long TotalBodyBytes
    {
        get
        {
            lock (_sync)
            {
                return _totalBodyBytes;
            }
        }
    }

    public string Store(HttpResponseSnapshot snapshot)
    {
        ArgumentNullException.ThrowIfNull(snapshot);

        string responseId = Guid.NewGuid().ToString("N");
        var entry = new CacheEntry(responseId, snapshot);

        List<string>? evictedIds;
        lock (_sync)
        {
            LinkedListNode<CacheEntry> node = _lruList.AddFirst(entry);
            _index[responseId] = node;
            _totalBodyBytes += snapshot.Body.Length;

            evictedIds = EvictIfNeeded();
        }

        if (evictedIds is not null)
        {
            foreach (string evictedId in evictedIds)
            {
                Invalidated?.Invoke(this, evictedId);
            }
        }

        return responseId;
    }

    public bool TryGet(string responseId, out HttpResponseSnapshot? snapshot)
    {
        if (string.IsNullOrWhiteSpace(responseId))
        {
            snapshot = null;
            return false;
        }

        lock (_sync)
        {
            if (!_index.TryGetValue(responseId, out LinkedListNode<CacheEntry>? node))
            {
                snapshot = null;
                return false;
            }

            if (node != _lruList.First)
            {
                _lruList.Remove(node);
                _lruList.AddFirst(node);
            }

            snapshot = node.Value.Snapshot;
            return true;
        }
    }

    public bool Remove(string responseId)
    {
        if (string.IsNullOrWhiteSpace(responseId))
        {
            return false;
        }

        lock (_sync)
        {
            if (!_index.Remove(responseId, out LinkedListNode<CacheEntry>? node))
            {
                return false;
            }

            _lruList.Remove(node);
            _totalBodyBytes -= node.Value.Snapshot.Body.Length;
        }

        Invalidated?.Invoke(this, responseId);
        return true;
    }

    public void Clear()
    {
        lock (_sync)
        {
            _index.Clear();
            _lruList.Clear();
            _totalBodyBytes = 0;
        }

        Invalidated?.Invoke(this, null);
    }

    private List<string>? EvictIfNeeded()
    {
        List<string>? evictedIds = null;
        while (_index.Count > _maxEntries || (_totalBodyBytes > _maxTotalBodyBytes && _index.Count > 1))
        {
            LinkedListNode<CacheEntry>? oldest = _lruList.Last;
            if (oldest is null)
            {
                break;
            }

            _lruList.RemoveLast();
            _index.Remove(oldest.Value.ResponseId);
            _totalBodyBytes -= oldest.Value.Snapshot.Body.Length;
            evictedIds ??= [];
            evictedIds.Add(oldest.Value.ResponseId);
        }

        return evictedIds;
    }

    private sealed record CacheEntry(string ResponseId, HttpResponseSnapshot Snapshot);
}

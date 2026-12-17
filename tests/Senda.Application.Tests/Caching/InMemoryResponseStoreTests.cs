using Senda.Application.Caching;
using Senda.Core.Domain;

namespace Senda.Application.Tests.Caching;

public sealed class InMemoryResponseStoreTests
{
    [Fact]
    public void Store_ShouldEvictLeastRecentlyUsedWhenMaxEntriesExceeded()
    {
        var store = new InMemoryResponseStore(maxEntries: 2);

        string id1 = store.Store(CreateSnapshot(10));
        string id2 = store.Store(CreateSnapshot(10));

        // Access id1 to promote it as most recently used.
        Assert.True(store.TryGet(id1, out _));

        string id3 = store.Store(CreateSnapshot(10));

        Assert.Equal(2, store.Count);
        Assert.True(store.TryGet(id1, out _));
        Assert.True(store.TryGet(id3, out _));
        Assert.False(store.TryGet(id2, out _));
    }

    [Fact]
    public void Store_ShouldEvictOldestEntriesWhenMaxTotalBodyBytesExceeded()
    {
        var store = new InMemoryResponseStore(maxEntries: 10, maxTotalBodyBytes: 100);

        string id1 = store.Store(CreateSnapshot(60));
        string id2 = store.Store(CreateSnapshot(60));

        Assert.Equal(1, store.Count);
        Assert.Equal(60, store.TotalBodyBytes);
        Assert.False(store.TryGet(id1, out _));
        Assert.True(store.TryGet(id2, out _));
    }

    [Fact]
    public void Clear_ShouldRemoveAllEntriesAndResetBytes()
    {
        var store = new InMemoryResponseStore();
        store.Store(CreateSnapshot(32));
        store.Store(CreateSnapshot(16));

        store.Clear();

        Assert.Equal(0, store.Count);
        Assert.Equal(0, store.TotalBodyBytes);
    }

    private static HttpResponseSnapshot CreateSnapshot(int byteCount) => new()
    {
        StatusCode = 200,
        ReasonPhrase = "OK",
        HttpVersion = new Version(1, 1),
        Body = new byte[byteCount],
        Metrics = new ResponseMetrics(
            DateTimeOffset.UtcNow,
            TimeSpan.FromMilliseconds(5),
            TimeSpan.FromMilliseconds(10),
            byteCount,
            64)
    };
}

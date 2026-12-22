using Senda.Core.Domain;
using Senda.Persistence.Repositories;

namespace Senda.Persistence.Tests;

public sealed class HttpHistoryStoreTests
{
    [Fact]
    public async Task AppendAsync_ShouldPersistEnforceFifoLimitAndSupportDeleteClear()
    {
        using var temp = new TempDirectory();
        using var store = new HttpHistoryStore();

        for (int i = 1; i <= 5; i++)
        {
            await store.AppendAsync(
                temp.FullPath,
                new HttpHistoryEntry
                {
                    Id = $"id-{i}",
                    TimestampUtc = DateTimeOffset.UtcNow.AddSeconds(i),
                    RequestName = $"Req {i}",
                    Method = "GET",
                    ResolvedUrl = $"https://example.test/{i}",
                    StatusCode = 200,
                    DurationMs = i * 10
                },
                maxEntries: 3);
        }

        IReadOnlyList<HttpHistoryEntry> loaded = await store.LoadAsync(temp.FullPath);
        Assert.Equal(3, loaded.Count);
        Assert.Equal("id-5", loaded[0].Id);
        Assert.Equal("id-4", loaded[1].Id);
        Assert.Equal("id-3", loaded[2].Id);

        Assert.True(await store.DeleteAsync(temp.FullPath, "id-4"));
        Assert.False(await store.DeleteAsync(temp.FullPath, "missing"));

        await store.ClearAsync(temp.FullPath);
        Assert.Empty(await store.LoadAsync(temp.FullPath));
    }
}

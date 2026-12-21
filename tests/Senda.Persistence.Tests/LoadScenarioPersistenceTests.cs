using Senda.Core.Domain;
using Senda.Persistence.Repositories;

namespace Senda.Persistence.Tests;

public sealed class LoadScenarioPersistenceTests : IDisposable
{
    private readonly string _tempDir;

    public LoadScenarioPersistenceTests()
    {
        _tempDir = Path.Combine(Path.GetTempPath(), $"senda-load-persist-{Guid.NewGuid():N}");
        Directory.CreateDirectory(_tempDir);
    }

    public void Dispose()
    {
        try
        {
            if (Directory.Exists(_tempDir))
            {
                Directory.Delete(_tempDir, recursive: true);
            }
        }
        catch
        {
        }
    }

    [Fact]
    public async Task SaveLoadDeleteScenario_RoundTripsDeterministically()
    {
        using var repo = new WorkspaceRepository();
        await repo.InitializeAsync(_tempDir, "Load Demo");

        var scenario = new LoadScenarioDefinition
        {
            Id = "scen-1",
            Name = "Checkout Stress",
            Description = "Stages load profile",
            Profile = new LoadProfileDefinition
            {
                Kind = LoadProfileKind.Stages,
                Stages =
                [
                    new LoadStageDefinition(5, 10),
                    new LoadStageDefinition(10, 25),
                    new LoadStageDefinition(5, 0)
                ]
            },
            Steps =
            [
                new LoadScenarioStepDefinition
                {
                    RequestId = "req-1",
                    Assertions = [new LoadAssertionSpec { Kind = "statusCodeEquals", ExpectedInt = 200 }],
                    Extractions = [new LoadExtractionSpec("$.id", "orderId")]
                }
            ],
            DataDistribution = DataDistributionMode.Random,
            ThinkTimeMs = 150,
            CookiesPerVu = true,
            Thresholds =
            [
                new LoadThresholdDefinition("t1", LoadThresholdMetric.LatencyP95Ms, LoadThresholdOperator.LessThan, 500)
            ]
        };

        string savedPath = await repo.SaveLoadScenarioAsync(_tempDir, scenario);
        Assert.StartsWith("load-tests/", savedPath, StringComparison.Ordinal);
        Assert.EndsWith(".load.json", savedPath, StringComparison.Ordinal);

        WorkspaceLoadResult loaded = await repo.LoadAsync(_tempDir);
        Assert.NotNull(loaded.Snapshot);
        Assert.Empty(loaded.Diagnostics);
        PersistedItem<LoadScenarioDefinition> item = Assert.Single(loaded.Snapshot!.LoadScenarios);
        Assert.Equal("scen-1", item.Value.Id);
        Assert.Equal(LoadProfileKind.Stages, item.Value.Profile.Kind);
        Assert.Equal(3, item.Value.Profile.Stages.Count);
        Assert.Equal(DataDistributionMode.Random, item.Value.DataDistribution);
        Assert.True(item.Value.CookiesPerVu);
        Assert.Single(item.Value.Thresholds);

        await repo.DeleteLoadScenarioAsync(_tempDir, savedPath);
        WorkspaceLoadResult afterDelete = await repo.LoadAsync(_tempDir);
        Assert.Empty(afterDelete.Snapshot!.LoadScenarios);
    }

    [Fact]
    public async Task LoadHistoryStore_CapsAt50EntriesAndSupportsDeleteAndClear()
    {
        using var store = new LoadHistoryStore();

        for (int i = 0; i < 55; i++)
        {
            await store.AppendAsync(_tempDir, new LoadHistoryEntry
            {
                Id = $"h-{i}",
                RunId = $"r-{i}",
                ScenarioName = $"Scenario {i}",
                ProfileKind = "fixedVus",
                ProfileSummary = "10 VUs / 5s",
                Status = "completed",
                StartedAtUtc = DateTimeOffset.UtcNow.AddMinutes(i),
                FinishedAtUtc = DateTimeOffset.UtcNow.AddMinutes(i).AddSeconds(5),
                DurationSeconds = 5,
                PeakVus = 10,
                TotalRequests = 100 + i
            });
        }

        IReadOnlyList<LoadHistoryEntry> entries = await store.LoadAsync(_tempDir);
        Assert.Equal(LoadHistoryStore.MaxEntries, entries.Count);
        Assert.Equal("h-54", entries[0].Id);

        bool deleted = await store.DeleteAsync(_tempDir, "h-54");
        Assert.True(deleted);
        Assert.Equal(LoadHistoryStore.MaxEntries - 1, (await store.LoadAsync(_tempDir)).Count);

        await store.ClearAsync(_tempDir);
        Assert.Empty(await store.LoadAsync(_tempDir));
    }

    [Fact]
    public async Task LoadHistoryStore_CorruptedFile_ReturnsEmptyList()
    {
        string localDir = Path.Combine(_tempDir, ".senda.local");
        Directory.CreateDirectory(localDir);
        await File.WriteAllTextAsync(Path.Combine(localDir, "load-history.json"), "{ invalid json");

        using var store = new LoadHistoryStore();
        IReadOnlyList<LoadHistoryEntry> entries = await store.LoadAsync(_tempDir);
        Assert.Empty(entries);
    }
}

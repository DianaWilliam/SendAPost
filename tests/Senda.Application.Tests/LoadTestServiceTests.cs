using Senda.Application.Caching;
using Senda.Application.Contracts;
using Senda.Application.Execution;
using Senda.Application.Ipc;
using Senda.Application.Services;
using Senda.Application.State;
using Senda.Core.Domain;
using Senda.Core.Http;
using Senda.Core.Inspection;
using Senda.Core.Variables;
using Senda.Persistence.Repositories;
using Senda.Runner.Data;
using Senda.Runner.Evaluation;
using Senda.Runner.Execution;
using Senda.Runner.Load;
using Senda.Runner.Models;

namespace Senda.Application.Tests;

public sealed class LoadTestServiceTests : IDisposable
{
    private readonly string _tempDir;

    public LoadTestServiceTests()
    {
        _tempDir = Path.Combine(Path.GetTempPath(), $"senda-load-app-{Guid.NewGuid():N}");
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
    public async Task StartAsync_RejectsOutOfRangeVusAndTargetRps()
    {
        await using TestHarness harness = await TestHarness.CreateAsync(_tempDir);

        await Assert.ThrowsAsync<ApplicationErrorException>(() => harness.LoadTestService.StartAsync(new StartLoadTestParams
        {
            Profile = new LoadProfileDto { Kind = "fixedVus", Vus = 501, DurationSeconds = 5 },
            Steps = [new LoadScenarioStepDto { RequestId = harness.RequestId }]
        }));

        await Assert.ThrowsAsync<ApplicationErrorException>(() => harness.LoadTestService.StartAsync(new StartLoadTestParams
        {
            Profile = new LoadProfileDto { Kind = "targetRps", TargetRps = 5001, DurationSeconds = 5, MaxVusLimit = 10 },
            Steps = [new LoadScenarioStepDto { RequestId = harness.RequestId }]
        }));
    }

    [Fact]
    public async Task StartAsync_EnforcesMutualExclusionWithRunnerService()
    {
        await using TestHarness harness = await TestHarness.CreateAsync(_tempDir);
        Assert.True(harness.ExecutionGate.TryAcquire("collection-runner", "runner-1", out _));

        try
        {
            ApplicationErrorException ex = await Assert.ThrowsAsync<ApplicationErrorException>(() =>
                harness.LoadTestService.StartAsync(new StartLoadTestParams
                {
                    Profile = new LoadProfileDto { Kind = "fixedVus", Vus = 1, DurationSeconds = 1 },
                    Steps = [new LoadScenarioStepDto { RequestId = harness.RequestId }]
                }));

            Assert.Equal(IpcErrorCodes.Conflict, ex.Code);
        }
        finally
        {
            harness.ExecutionGate.Release("runner-1");
        }
    }

    [Fact]
    public async Task StartAsync_CompletesSavesHistoryAndExportsJsonAndCsv()
    {
        await using TestHarness harness = await TestHarness.CreateAsync(_tempDir);
        var completedTcs = new TaskCompletionSource<LoadTestCompletedEventDto>(TaskCreationOptions.RunContinuationsAsynchronously);
        harness.LoadTestService.NotificationProduced += (_, args) =>
        {
            if (args.EventName == IpcEventNames.LoadTestCompleted && args.Payload is LoadTestCompletedEventDto completed)
            {
                completedTcs.TrySetResult(completed);
            }
        };

        StartLoadTestResultDto started = await harness.LoadTestService.StartAsync(new StartLoadTestParams
        {
            ScenarioName = "Smoke Test",
            Profile = new LoadProfileDto { Kind = "fixedVus", Vus = 1, DurationSeconds = 1 },
            Steps = [new LoadScenarioStepDto { RequestId = harness.RequestId }]
        });

        LoadTestCompletedEventDto completedEvent = await completedTcs.Task.WaitAsync(TimeSpan.FromSeconds(10));
        Assert.Equal(started.RunId, completedEvent.RunId);
        Assert.Equal("completed", completedEvent.Status);
        Assert.NotNull(completedEvent.HistoryEntry);
        Assert.True(completedEvent.Summary.TotalRequests > 0);

        GetLoadHistoryResultDto history = await harness.LoadTestService.GetHistoryAsync();
        Assert.Single(history.Entries);

        string jsonPath = Path.Combine(_tempDir, "report.json");
        string csvPath = Path.Combine(_tempDir, "report.csv");

        ExportLoadReportResultDto jsonExport = await harness.LoadTestService.ExportReportAsync(new ExportLoadReportParams(started.RunId, "json", jsonPath));
        ExportLoadReportResultDto csvExport = await harness.LoadTestService.ExportReportAsync(new ExportLoadReportParams(started.RunId, "csv", csvPath));

        Assert.True(jsonExport.Exported && File.Exists(jsonPath));
        Assert.True(csvExport.Exported && File.Exists(csvPath));
        Assert.Contains("elapsedSeconds,timestampUtc", await File.ReadAllTextAsync(csvPath));
    }

    private sealed class TestHarness : IAsyncDisposable
    {
        private readonly WorkspaceRepository _repo;
        private readonly GlobalConfigStore _globalStore;
        private readonly ExecutionTracker _tracker;
        private readonly LoadHistoryStore _historyStore;
        private readonly WorkspaceSession _session;

        public required string RequestId { get; init; }
        public required ExecutionGate ExecutionGate { get; init; }
        public required LoadTestService LoadTestService { get; init; }

        private TestHarness(
            WorkspaceRepository repo,
            GlobalConfigStore globalStore,
            ExecutionTracker tracker,
            LoadHistoryStore historyStore,
            WorkspaceSession session)
        {
            _repo = repo;
            _globalStore = globalStore;
            _tracker = tracker;
            _historyStore = historyStore;
            _session = session;
        }

        public static async Task<TestHarness> CreateAsync(string rootPath)
        {
            var repo = new WorkspaceRepository();
            var globalStore = new GlobalConfigStore(baseDirectory: Path.Combine(rootPath, ".global"));
            var tracker = new ExecutionTracker();
            var gate = new ExecutionGate();
            var historyStore = new LoadHistoryStore();
            var session = new WorkspaceSession(repo, globalStore, new FakeWorkspaceWatcherFactory(), new InMemoryResponseStore(), tracker);

            await session.InitializeWorkspaceAsync(rootPath, "Load Test WS");
            var req = new RequestDefinition
            {
                Id = "req-load-1",
                Name = "Health",
                Method = "GET",
                UrlTemplate = "http://localhost/health"
            };
            await repo.SaveRequestAsync(rootPath, req);
            await session.ReloadCurrentWorkspaceAsync();

            var resolver = new RequestResolver(new VariableResolver());
            var jsonPath = new JsonPathEvaluator();
            var engine = new LoadTestEngine(
                resolver,
                new AssertionEvaluator(jsonPath),
                new RuntimeExtractor(jsonPath),
                new LoadTransportFactory(),
                _ => new FastStubHttpExecutor());

            var loadService = new LoadTestService(
                session,
                repo,
                historyStore,
                engine,
                new JsonDataFileReader(),
                tracker,
                gate,
                new FakeNativeDialogService());

            return new TestHarness(repo, globalStore, tracker, historyStore, session)
            {
                RequestId = req.Id,
                ExecutionGate = gate,
                LoadTestService = loadService
            };
        }

        public ValueTask DisposeAsync()
        {
            LoadTestService.Dispose();
            _historyStore.Dispose();
            _session.Dispose();
            _tracker.Dispose();
            _globalStore.Dispose();
            _repo.Dispose();
            return ValueTask.CompletedTask;
        }
    }

    private sealed class FastStubHttpExecutor : IHttpExecutor
    {
        public Task<HttpExecutionResult> ExecuteAsync(
            ResolvedHttpRequest request,
            TransportProfile profile,
            CancellationToken cancellationToken = default)
            => ExecuteAsync(request, profile, HttpExecutionOptions.Default, cancellationToken);

        public async Task<HttpExecutionResult> ExecuteAsync(
            ResolvedHttpRequest request,
            TransportProfile profile,
            HttpExecutionOptions options,
            CancellationToken cancellationToken = default)
        {
            await Task.Delay(5, cancellationToken).ConfigureAwait(false);
            return new HttpExecutionSuccess(new HttpResponseSnapshot
            {
                StatusCode = 200,
                ReasonPhrase = "OK",
                HttpVersion = new Version(1, 1),
                Headers = [],
                Body = ReadOnlyMemory<byte>.Empty,
                Metrics = new ResponseMetrics(DateTimeOffset.UtcNow, TimeSpan.FromMilliseconds(2), TimeSpan.FromMilliseconds(5), 16, 24)
            });
        }
    }
}

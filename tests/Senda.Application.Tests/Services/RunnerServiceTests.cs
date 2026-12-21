using System.Collections.Concurrent;
using System.Net;
using System.Text;
using System.Text.Json;
using Senda.Application.Caching;
using Senda.Application.Contracts;
using Senda.Application.Execution;
using Senda.Application.Ipc;
using Senda.Application.Services;
using Senda.Application.State;
using Senda.Core.Http;
using Senda.Core.Inspection;
using Senda.Core.Variables;
using Senda.Persistence.Repositories;
using Senda.Runner.Data;
using Senda.Runner.Evaluation;
using Senda.Runner.Execution;

namespace Senda.Application.Tests.Services;

public sealed class RunnerServiceTests
{
    [Fact]
    public async Task StartRunAsync_RejectsSecondConcurrentRunWithConflict()
    {
        using var appDir = new TempDirectory();
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

        var handler = new StubHttpMessageHandler(async (_, ct) =>
        {
            started.TrySetResult();
            await release.Task.WaitAsync(ct);
            return new HttpResponseMessage(HttpStatusCode.OK);
        });

        using TestFixture fixture = CreateFixture(appDir.FullPath, handler);
        var completed = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        fixture.RunnerService.NotificationProduced += (_, e) =>
        {
            if (e.EventName == IpcEventNames.RunnerCompleted)
            {
                completed.TrySetResult();
            }
        };

        StartRunParams params1 = BuildInlineRun("r1");
        StartRunResultDto first = await fixture.RunnerService.StartRunAsync(params1);
        await started.Task.WaitAsync(TimeSpan.FromSeconds(5));

        ApplicationErrorException conflict = await Assert.ThrowsAsync<ApplicationErrorException>(
            () => fixture.RunnerService.StartRunAsync(params1));
        Assert.Equal(IpcErrorCodes.Conflict, conflict.Code);

        release.TrySetResult();
        await completed.Task.WaitAsync(TimeSpan.FromSeconds(5));

        Assert.False(string.IsNullOrWhiteSpace(first.RunId));
    }

    [Fact]
    public async Task StartRunAsync_ValidatesDataFileVsIterationsAndEmptyInputs()
    {
        using var appDir = new TempDirectory();
        string emptyFile = Path.Combine(appDir.FullPath, "empty.json");
        string validFile = Path.Combine(appDir.FullPath, "valid.json");
        await File.WriteAllTextAsync(emptyFile, "[]");
        await File.WriteAllTextAsync(validFile, """[{"id":1}]""");

        var handler = new StubHttpMessageHandler((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)));
        using TestFixture fixture = CreateFixture(appDir.FullPath, handler);

        ApplicationErrorException noSteps = await Assert.ThrowsAsync<ApplicationErrorException>(
            () => fixture.RunnerService.StartRunAsync(new StartRunParams()));
        Assert.Equal(IpcErrorCodes.InvalidParams, noSteps.Code);

        ApplicationErrorException conflictIter = await Assert.ThrowsAsync<ApplicationErrorException>(
            () => fixture.RunnerService.StartRunAsync(new StartRunParams
            {
                DataFilePath = validFile,
                Iterations = 2,
                Steps = [new RunnerStepInputDto { Request = SimpleRequest("r1") }]
            }));
        Assert.Equal(IpcErrorCodes.InvalidParams, conflictIter.Code);

        ApplicationErrorException emptyData = await Assert.ThrowsAsync<ApplicationErrorException>(
            () => fixture.RunnerService.StartRunAsync(new StartRunParams
            {
                DataFilePath = emptyFile,
                Steps = [new RunnerStepInputDto { Request = SimpleRequest("r1") }]
            }));
        Assert.Equal(IpcErrorCodes.InvalidParams, emptyData.Code);

        ApplicationErrorException noWs = await Assert.ThrowsAsync<ApplicationErrorException>(
            () => fixture.RunnerService.StartRunAsync(new StartRunParams { RequestIds = ["req-1"] }));
        Assert.Equal(IpcErrorCodes.WorkspaceNotOpen, noWs.Code);
    }

    [Fact]
    public async Task RunnerService_EmitsBatchAndExportsMaskedJsonAndCsvReports()
    {
        using var appDir = new TempDirectory();
        var handler = new StubHttpMessageHandler((_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("""{"secretToken":"top-secret-xyz","ok":true}""", Encoding.UTF8, "application/json")
            }));

        using TestFixture fixture = CreateFixture(appDir.FullPath, handler);
        var events = new ConcurrentQueue<string>();
        var completed = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

        fixture.RunnerService.NotificationProduced += (_, e) =>
        {
            events.Enqueue(e.EventName);
            if (e.EventName == IpcEventNames.RunnerCompleted)
            {
                completed.TrySetResult();
            }
        };

        StartRunResultDto started = await fixture.RunnerService.StartRunAsync(new StartRunParams
        {
            Iterations = 2,
            Steps =
            [
                new RunnerStepInputDto
                {
                    Request = SimpleRequest("r-secret"),
                    Assertions = [new RunnerAssertionRuleDto { Kind = "statusCodeEquals", ExpectedInt = 200 }],
                    Extractions = [new RunnerExtractionRuleDto("$.secretToken", "tok", IsSecret: true)]
                }
            ]
        });

        await completed.Task.WaitAsync(TimeSpan.FromSeconds(5));

        Assert.Contains(IpcEventNames.RunnerBatch, events);
        Assert.Equal(IpcEventNames.RunnerCompleted, events.Last());

        string jsonOut = Path.Combine(appDir.FullPath, "report.json");
        string csvOut = Path.Combine(appDir.FullPath, "report.csv");

        ExportRunReportResultDto jsonResult = await fixture.RunnerService.ExportReportAsync(
            new ExportRunReportParams(started.RunId, Format: "json", OutputPath: jsonOut));
        ExportRunReportResultDto csvResult = await fixture.RunnerService.ExportReportAsync(
            new ExportRunReportParams(started.RunId, Format: "csv", OutputPath: csvOut));

        Assert.True(jsonResult.Exported);
        Assert.True(csvResult.Exported);

        string jsonContent = await File.ReadAllTextAsync(jsonOut);
        string csvContent = await File.ReadAllTextAsync(csvOut);

        Assert.DoesNotContain("top-secret-xyz", jsonContent, StringComparison.Ordinal);
        Assert.Contains("***", jsonContent, StringComparison.Ordinal);
        Assert.DoesNotContain("top-secret-xyz", csvContent, StringComparison.Ordinal);
        Assert.Contains("tok=***", csvContent, StringComparison.Ordinal);

        using JsonDocument doc = JsonDocument.Parse(jsonContent);
        Assert.Equal("completed", doc.RootElement.GetProperty("status").GetString());
    }

    [Fact]
    public async Task WorkspaceClose_CancelsActiveRun()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();
        var requestEntered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var completed = new TaskCompletionSource<RunnerCompletedEventDto>(TaskCreationOptions.RunContinuationsAsynchronously);

        var handler = new StubHttpMessageHandler(async (_, ct) =>
        {
            requestEntered.TrySetResult();
            await Task.Delay(TimeSpan.FromSeconds(15), ct);
            return new HttpResponseMessage(HttpStatusCode.OK);
        });

        using TestFixture fixture = CreateFixture(appDir.FullPath, handler);
        await fixture.Session.InitializeWorkspaceAsync(wsDir.FullPath, "Runner WS");

        fixture.RunnerService.NotificationProduced += (_, e) =>
        {
            if (e.EventName == IpcEventNames.RunnerCompleted && e.Payload is RunnerCompletedEventDto dto)
            {
                completed.TrySetResult(dto);
            }
        };

        await fixture.RunnerService.StartRunAsync(BuildInlineRun("r-long"));
        await requestEntered.Task.WaitAsync(TimeSpan.FromSeconds(5));

        await fixture.Session.CloseWorkspaceAsync();
        RunnerCompletedEventDto terminal = await completed.Task.WaitAsync(TimeSpan.FromSeconds(5));

        Assert.Equal("canceled", terminal.Status);
    }

    private static StartRunParams BuildInlineRun(string requestId) => new()
    {
        Steps = [new RunnerStepInputDto { Request = SimpleRequest(requestId) }]
    };

    private static RequestDto SimpleRequest(string id) => new()
    {
        Id = id,
        Name = "Test Request",
        Method = "GET",
        UrlTemplate = "https://api.senda.dev/test"
    };

    private static TestFixture CreateFixture(string appDir, HttpMessageHandler handler)
    {
        var repository = new WorkspaceRepository();
        var globalStore = new GlobalConfigStore(baseDirectory: appDir);
        var watcherFactory = new FakeWorkspaceWatcherFactory();
        var responseStore = new InMemoryResponseStore();
        var tracker = new ExecutionTracker();
        var session = new WorkspaceSession(repository, globalStore, watcherFactory, responseStore, tracker);
        var transportPool = new StubTransportPool(handler);
        var httpExecutor = new HttpExecutor(transportPool);
        var requestResolver = new RequestResolver(new VariableResolver());
        var jsonPath = new JsonPathEvaluator();
        var runner = new CollectionRunner(
            requestResolver,
            httpExecutor,
            new AssertionEvaluator(jsonPath),
            new RuntimeExtractor(jsonPath));
        var runnerService = new RunnerService(
            session,
            runner,
            new JsonDataFileReader(),
            tracker,
            new FakeNativeDialogService(),
            batchFlushInterval: TimeSpan.FromMilliseconds(20));

        return new TestFixture(repository, globalStore, session, transportPool, tracker, runnerService);
    }

    private sealed class TestFixture(
        WorkspaceRepository repository,
        GlobalConfigStore globalStore,
        WorkspaceSession session,
        StubTransportPool transportPool,
        ExecutionTracker tracker,
        RunnerService runnerService) : IDisposable
    {
        public WorkspaceSession Session => session;
        public RunnerService RunnerService => runnerService;

        public void Dispose()
        {
            runnerService.Dispose();
            session.Dispose();
            tracker.Dispose();
            transportPool.Dispose();
            globalStore.Dispose();
            repository.Dispose();
        }
    }
}

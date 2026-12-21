using System.Net;
using System.Text;
using Senda.Core.Domain;
using Senda.Core.Http;
using Senda.Core.Inspection;
using Senda.Core.Variables;
using Senda.Runner.Evaluation;
using Senda.Runner.Execution;
using Senda.Runner.Models;

namespace Senda.Runner.Tests.Execution;

public sealed class CollectionRunnerTests
{
    [Fact]
    public async Task RunAsync_ChainsRuntimeVariablesPerIterationWithParallelIsolation()
    {
        var handler = new StubHttpMessageHandler(async (req, ct) =>
        {
            if (req.RequestUri!.AbsolutePath == "/login")
            {
                string userId = req.RequestUri.Query.TrimStart('?').Split('=')[1];
                await Task.Delay(Random.Shared.Next(5, 25), ct);
                string json = $$"""{"token":"tok-{{userId}}"}""";
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(json, Encoding.UTF8, "application/json")
                };
            }

            string auth = req.Headers.GetValues("Authorization").Single();
            string pathUser = req.RequestUri.AbsolutePath.Split('/').Last();
            string expectedAuth = $"Bearer tok-{pathUser}";
            HttpStatusCode status = auth == expectedAuth ? HttpStatusCode.OK : HttpStatusCode.Forbidden;

            return new HttpResponseMessage(status)
            {
                Content = new StringContent($$"""{"user":"{{pathUser}}","auth":"{{auth}}"}""", Encoding.UTF8, "application/json")
            };
        });

        using var pool = new StubTransportPool(handler);
        CollectionRunner runner = CreateRunner(pool);

        DataFileRow[] rows = Enumerable.Range(1, 8)
            .Select(i => new DataFileRow(
                i - 1,
                new Dictionary<string, VariableValue>(StringComparer.Ordinal)
                {
                    ["userId"] = new($"u{i}")
                }))
            .ToArray();

        var plan = new RunPlan
        {
            RunId = "run-parallel",
            BaseScopeChain = VariableScopeChain.Empty,
            DataRows = rows,
            Options = new RunOptions { MaxConcurrency = 4 },
            Steps =
            [
                new RunnerStepDefinition
                {
                    StepIndex = 0,
                    Request = new RequestDefinition
                    {
                        Id = "login",
                        Name = "Login",
                        Method = "GET",
                        UrlTemplate = "https://api.test/login?id={{userId}}"
                    },
                    Extractions =
                    [
                        new ExtractionRule("$.token", "token", IsSecret: true, FailIfMissing: true)
                    ]
                },
                new RunnerStepDefinition
                {
                    StepIndex = 1,
                    Request = new RequestDefinition
                    {
                        Id = "profile",
                        Name = "Profile",
                        Method = "GET",
                        UrlTemplate = "https://api.test/users/{{userId}}",
                        Headers = [new KeyValueEntry("Authorization", "Bearer {{token}}")]
                    },
                    Assertions =
                    [
                        new AssertionRule { Kind = AssertionKind.StatusCodeEquals, ExpectedInt = 200 }
                    ]
                }
            ]
        };

        List<RunnerEvent> events = await CollectEventsAsync(runner, plan);
        RunCompletedEvent completed = Assert.IsType<RunCompletedEvent>(events.Last());

        Assert.Equal(RunStatus.Completed, completed.Summary.Status);
        Assert.Equal(8, completed.Summary.PassedIterations);
        Assert.Equal(16, completed.Summary.PassedSteps);
        Assert.Equal(0, completed.Summary.FailedSteps);
        Assert.Equal(8, completed.Summary.PassedAssertions);

        // Secret extraction previews must stay masked.
        foreach (StepCompletedEvent stepEv in events.OfType<StepCompletedEvent>().Where(e => e.Outcome.StepIndex == 0))
        {
            Assert.Equal(RuntimeExtractor.SecretMask, stepEv.Outcome.Extractions[0].ValuePreview);
        }
    }

    [Fact]
    public async Task RunAsync_SupportsIterationsWithoutDataFile()
    {
        int calls = 0;
        var handler = new StubHttpMessageHandler((_, _) =>
        {
            Interlocked.Increment(ref calls);
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("{\"ok\":true}", Encoding.UTF8, "application/json")
            });
        });

        using var pool = new StubTransportPool(handler);
        CollectionRunner runner = CreateRunner(pool);

        var plan = new RunPlan
        {
            RunId = "run-repeat",
            BaseScopeChain = VariableScopeChain.Empty,
            DataRows = null,
            Options = new RunOptions { Iterations = 3 },
            Steps =
            [
                new RunnerStepDefinition
                {
                    StepIndex = 0,
                    Request = new RequestDefinition
                    {
                        Id = "ping",
                        Name = "Ping",
                        Method = "GET",
                        UrlTemplate = "https://api.test/ping"
                    },
                    Assertions = [new AssertionRule { Kind = AssertionKind.StatusCodeEquals, ExpectedInt = 200 }]
                }
            ]
        };

        List<RunnerEvent> events = await CollectEventsAsync(runner, plan);
        RunCompletedEvent completed = Assert.IsType<RunCompletedEvent>(events.Last());

        Assert.Equal(3, calls);
        Assert.Equal(3, completed.Summary.CompletedIterations);
        Assert.Equal(3, completed.Summary.PassedSteps);
        Assert.True(completed.Summary.P95StepDurationMs >= completed.Summary.MinStepDurationMs);
        Assert.True(completed.Summary.MaxStepDurationMs >= completed.Summary.P95StepDurationMs);
    }

    [Fact]
    public async Task RunAsync_RespectsStopIterationAndStopRunFailurePolicies()
    {
        var handler = new StubHttpMessageHandler((req, _) =>
        {
            bool fail = req.RequestUri!.AbsolutePath.Contains("row-0", StringComparison.Ordinal);
            HttpStatusCode status = fail ? HttpStatusCode.InternalServerError : HttpStatusCode.OK;
            return Task.FromResult(new HttpResponseMessage(status)
            {
                Content = new StringContent(fail ? "boom" : "ok", Encoding.UTF8, "text/plain")
            });
        });

        using var pool = new StubTransportPool(handler);
        CollectionRunner runner = CreateRunner(pool);

        DataFileRow[] rows =
        [
            new(0, new Dictionary<string, VariableValue> { ["tag"] = new("row-0") }),
            new(1, new Dictionary<string, VariableValue> { ["tag"] = new("row-1") })
        ];

        RunnerStepDefinition[] steps =
        [
            new()
            {
                StepIndex = 0,
                Request = new RequestDefinition { Id = "s1", Name = "Step 1", Method = "GET", UrlTemplate = "https://api.test/{{tag}}/1" },
                Assertions = [new AssertionRule { Kind = AssertionKind.StatusCodeEquals, ExpectedInt = 200 }]
            },
            new()
            {
                StepIndex = 1,
                Request = new RequestDefinition { Id = "s2", Name = "Step 2", Method = "GET", UrlTemplate = "https://api.test/{{tag}}/2" },
                Assertions = [new AssertionRule { Kind = AssertionKind.StatusCodeEquals, ExpectedInt = 200 }]
            }
        ];

        var stopIterationPlan = new RunPlan
        {
            RunId = "run-stop-iter",
            BaseScopeChain = VariableScopeChain.Empty,
            DataRows = rows,
            Steps = steps,
            Options = new RunOptions { FailurePolicy = FailurePolicy.StopIterationOnFailure, MaxConcurrency = 1 }
        };

        List<RunnerEvent> stopIterEvents = await CollectEventsAsync(runner, stopIterationPlan);
        RunnerSummary stopIterSummary = Assert.IsType<RunCompletedEvent>(stopIterEvents.Last()).Summary;

        Assert.Equal(1, stopIterSummary.FailedSteps);
        Assert.Equal(1, stopIterSummary.SkippedSteps);
        Assert.Equal(2, stopIterSummary.PassedSteps);

        // Snippet captured on failure.
        StepExecutionOutcome failedOutcome = stopIterEvents
            .OfType<StepCompletedEvent>()
            .Single(e => e.Outcome.Status == StepStatus.Failed)
            .Outcome;
        Assert.Equal("boom", failedOutcome.ResponseSnippet);

        var stopRunPlan = new RunPlan
        {
            RunId = "run-stop-run",
            BaseScopeChain = VariableScopeChain.Empty,
            DataRows = rows,
            Steps = steps,
            Options = new RunOptions { FailurePolicy = FailurePolicy.StopRunOnFailure, MaxConcurrency = 1 }
        };

        List<RunnerEvent> stopRunEvents = await CollectEventsAsync(runner, stopRunPlan);
        RunnerSummary stopRunSummary = Assert.IsType<RunCompletedEvent>(stopRunEvents.Last()).Summary;

        Assert.Equal(RunStatus.Completed, stopRunSummary.Status);
        Assert.Equal(1, stopRunSummary.FailedSteps);
        Assert.Equal(0, stopRunSummary.PassedSteps);
    }

    [Fact]
    public async Task RunAsync_EmitsTerminalCanceledEventWhenCanceled()
    {
        var firstEntered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var handler = new StubHttpMessageHandler(async (_, ct) =>
        {
            firstEntered.TrySetResult();
            await Task.Delay(TimeSpan.FromSeconds(10), ct);
            return new HttpResponseMessage(HttpStatusCode.OK);
        });

        using var pool = new StubTransportPool(handler);
        CollectionRunner runner = CreateRunner(pool);

        var plan = new RunPlan
        {
            RunId = "run-cancel",
            BaseScopeChain = VariableScopeChain.Empty,
            Options = new RunOptions { Iterations = 2 },
            Steps =
            [
                new RunnerStepDefinition
                {
                    StepIndex = 0,
                    Request = new RequestDefinition { Id = "slow", Name = "Slow", Method = "GET", UrlTemplate = "https://api.test/slow" }
                }
            ]
        };

        using var cts = new CancellationTokenSource();
        var events = new List<RunnerEvent>();
        Task consumeTask = Task.Run(async () =>
        {
            await foreach (RunnerEvent ev in runner.RunAsync(plan, cts.Token))
            {
                events.Add(ev);
            }
        });

        await firstEntered.Task.WaitAsync(TimeSpan.FromSeconds(5));
        await cts.CancelAsync();
        await consumeTask.WaitAsync(TimeSpan.FromSeconds(5));

        RunCompletedEvent completed = Assert.IsType<RunCompletedEvent>(events.Last());
        Assert.Equal(RunStatus.Canceled, completed.Summary.Status);
    }

    private static CollectionRunner CreateRunner(IHttpTransportPool pool)
    {
        var jsonPath = new JsonPathEvaluator();
        return new CollectionRunner(
            new RequestResolver(new VariableResolver()),
            new HttpExecutor(pool),
            new AssertionEvaluator(jsonPath),
            new RuntimeExtractor(jsonPath));
    }

    private static async Task<List<RunnerEvent>> CollectEventsAsync(CollectionRunner runner, RunPlan plan)
    {
        var events = new List<RunnerEvent>();
        await foreach (RunnerEvent ev in runner.RunAsync(plan))
        {
            events.Add(ev);
        }

        return events;
    }

    private sealed class StubHttpMessageHandler(
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> sendAsync) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken) => sendAsync(request, cancellationToken);
    }

    private sealed class StubTransportPool(HttpMessageHandler handler) : IHttpTransportPool
    {
        private readonly HttpMessageInvoker _invoker = new(handler, disposeHandler: true);
        public HttpInvokerLease RentInvoker(TransportProfile profile) => new(_invoker);
        public void Clear() { }
        public void Dispose() => _invoker.Dispose();
    }
}

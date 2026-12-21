using System.Collections.Concurrent;
using System.Text;
using Senda.Core.Domain;
using Senda.Core.Http;
using Senda.Core.Inspection;
using Senda.Core.Variables;
using Senda.Runner.Evaluation;
using Senda.Runner.Load;
using Senda.Runner.Models;

namespace Senda.Runner.Tests.Load;

public sealed class LoadTestEngineTests
{
    private static LoadTestEngine CreateEngine(Func<ResolvedHttpRequest, HttpExecutionOptions, CancellationToken, Task<HttpExecutionResult>> handler)
    {
        var resolver = new RequestResolver(new VariableResolver());
        var jsonPath = new JsonPathEvaluator();
        var assertions = new AssertionEvaluator(jsonPath);
        var extractor = new RuntimeExtractor(jsonPath);

        return new LoadTestEngine(
            resolver,
            assertions,
            extractor,
            new LoadTransportFactory(),
            _ => new StubHttpExecutor(handler));
    }

    [Fact]
    public async Task FixedVus_MultiStep_DrainsBodyOnlyWhenNotRequired_AndExtractsRuntime()
    {
        var observedOptions = new ConcurrentQueue<(string Url, bool Discard)>();

        LoadTestEngine engine = CreateEngine((req, opts, _) =>
        {
            observedOptions.Enqueue((req.Url.AbsoluteUri, opts.DiscardResponseBody));
            string json = req.Url.AbsolutePath.Contains("login", StringComparison.Ordinal)
                ? "{\"token\":\"abc-123\"}"
                : "{\"ok\":true}";
            byte[] bytes = Encoding.UTF8.GetBytes(json);

            return Task.FromResult<HttpExecutionResult>(new HttpExecutionSuccess(new HttpResponseSnapshot
            {
                StatusCode = 200,
                ReasonPhrase = "OK",
                HttpVersion = new Version(1, 1),
                Headers = [],
                Body = opts.DiscardResponseBody ? ReadOnlyMemory<byte>.Empty : bytes,
                Metrics = new ResponseMetrics(DateTimeOffset.UtcNow, TimeSpan.FromMilliseconds(2), TimeSpan.FromMilliseconds(5), bytes.LongLength, 32)
            }));
        });

        var plan = new LoadTestPlan
        {
            RunId = "run-fixed",
            ScenarioName = "Multi-step",
            Profile = new LoadProfileDefinition { Kind = LoadProfileKind.FixedVus, Vus = 2, DurationSeconds = 1 },
            Steps =
            [
                new RunnerStepDefinition
                {
                    StepIndex = 0,
                    Request = new RequestDefinition { Id = "r1", Name = "Login", Method = "GET", UrlTemplate = "http://localhost/login" },
                    Extractions = [new ExtractionRule("$.token", "tok", FailIfMissing: true)]
                },
                new RunnerStepDefinition
                {
                    StepIndex = 1,
                    Request = new RequestDefinition { Id = "r2", Name = "Profile", Method = "GET", UrlTemplate = "http://localhost/profile/{{tok}}" },
                    Assertions = [new AssertionRule { Kind = AssertionKind.StatusCodeEquals, ExpectedInt = 200 }]
                }
            ],
            BaseScopeChain = VariableScopeChain.Empty,
            Thresholds =
            [
                new LoadThresholdDefinition("t1", LoadThresholdMetric.ErrorRatePct, LoadThresholdOperator.LessThan, 1),
                new LoadThresholdDefinition("t2", LoadThresholdMetric.LatencyP95Ms, LoadThresholdOperator.LessThan, 100, StepIndex: 1)
            ]
        };

        LoadTestSummary? summary = null;
        await foreach (LoadTestEvent evt in engine.RunAsync(plan))
        {
            if (evt is LoadTestCompletedEvent completed)
            {
                summary = completed.Summary;
            }
        }

        Assert.NotNull(summary);
        Assert.Equal(RunStatus.Completed, summary!.Status);
        Assert.True(summary.TotalRequests > 0);
        Assert.Equal(0, summary.FailedRequests);
        Assert.True(summary.AllThresholdsPassed);

        Assert.Contains(observedOptions, x => x.Url.EndsWith("/login", StringComparison.Ordinal) && !x.Discard);
        Assert.Contains(observedOptions, x => x.Url.EndsWith("/profile/abc-123", StringComparison.Ordinal) && x.Discard);
    }

    [Fact]
    public async Task TargetRps_WithSlowRequestsAndLowMaxVus_TracksDroppedIterations()
    {
        LoadTestEngine engine = CreateEngine(async (_, _, ct) =>
        {
            await Task.Delay(250, ct).ConfigureAwait(false);
            return new HttpExecutionSuccess(new HttpResponseSnapshot
            {
                StatusCode = 200,
                ReasonPhrase = "OK",
                HttpVersion = new Version(1, 1),
                Headers = [],
                Body = ReadOnlyMemory<byte>.Empty,
                Metrics = new ResponseMetrics(DateTimeOffset.UtcNow, TimeSpan.FromMilliseconds(250), TimeSpan.FromMilliseconds(250), 10, 10)
            });
        });

        var plan = new LoadTestPlan
        {
            RunId = "run-rps",
            ScenarioName = "Saturated RPS",
            Profile = new LoadProfileDefinition
            {
                Kind = LoadProfileKind.TargetRps,
                TargetRps = 50,
                DurationSeconds = 1,
                MaxVusLimit = 1
            },
            Steps =
            [
                new RunnerStepDefinition
                {
                    StepIndex = 0,
                    Request = new RequestDefinition { Id = "r1", Name = "Slow", Method = "GET", UrlTemplate = "http://localhost/slow" }
                }
            ],
            BaseScopeChain = VariableScopeChain.Empty
        };

        LoadTestSummary? summary = null;
        await foreach (LoadTestEvent evt in engine.RunAsync(plan))
        {
            if (evt is LoadTestCompletedEvent completed)
            {
                summary = completed.Summary;
            }
        }

        Assert.NotNull(summary);
        Assert.True(summary!.DroppedIterations > 0);
    }

    [Fact]
    public void ComputeTargetVus_StagesAndRampUp_InterpolateCorrectly()
    {
        var ramp = new LoadProfileDefinition { Kind = LoadProfileKind.RampUp, StartVus = 2, Vus = 20, RampUpSeconds = 10, HoldSeconds = 10 };
        Assert.Equal(2, LoadTestEngine.ComputeTargetVus(ramp, 0));
        Assert.Equal(11, LoadTestEngine.ComputeTargetVus(ramp, 5));
        Assert.Equal(20, LoadTestEngine.ComputeTargetVus(ramp, 10));
        Assert.Equal(20, LoadTestEngine.ComputeTargetVus(ramp, 18));

        var stages = new LoadProfileDefinition
        {
            Kind = LoadProfileKind.Stages,
            Stages =
            [
                new LoadStageDefinition(10, 10),
                new LoadStageDefinition(10, 10),
                new LoadStageDefinition(10, 0)
            ]
        };
        Assert.Equal(5, LoadTestEngine.ComputeTargetVus(stages, 5));
        Assert.Equal(10, LoadTestEngine.ComputeTargetVus(stages, 15));
        Assert.Equal(5, LoadTestEngine.ComputeTargetVus(stages, 25));
        Assert.Equal(0, LoadTestEngine.ComputeTargetVus(stages, 31));
    }

    private sealed class StubHttpExecutor(
        Func<ResolvedHttpRequest, HttpExecutionOptions, CancellationToken, Task<HttpExecutionResult>> handler) : IHttpExecutor
    {
        public Task<HttpExecutionResult> ExecuteAsync(
            ResolvedHttpRequest request,
            TransportProfile profile,
            CancellationToken cancellationToken = default)
            => handler(request, HttpExecutionOptions.Default, cancellationToken);

        public Task<HttpExecutionResult> ExecuteAsync(
            ResolvedHttpRequest request,
            TransportProfile profile,
            HttpExecutionOptions options,
            CancellationToken cancellationToken = default)
            => handler(request, options, cancellationToken);
    }
}

using System.Diagnostics;
using System.Diagnostics.CodeAnalysis;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Threading.Channels;
using Senda.Core.Domain;
using Senda.Core.Errors;
using Senda.Core.Http;
using Senda.Core.Variables;
using Senda.Runner.Evaluation;
using Senda.Runner.Models;

namespace Senda.Runner.Load;

public interface ILoadTestEngine
{
    IAsyncEnumerable<LoadTestEvent> RunAsync(
        LoadTestPlan plan,
        CancellationToken cancellationToken = default);
}

public sealed class LoadTestEngine : ILoadTestEngine
{
    private const int TickChannelCapacity = 16;
    private const int SchedulerIntervalMs = 200;
    private static readonly TimeSpan TickInterval = TimeSpan.FromSeconds(1);
    private static readonly ReadOnlyMemory<byte> Utf8Bom = new byte[] { 0xEF, 0xBB, 0xBF };
    private static readonly JsonDocumentOptions ParseOptions = new()
    {
        CommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true
    };

    private readonly IRequestResolver _requestResolver;
    private readonly IAssertionEvaluator _assertionEvaluator;
    private readonly IRuntimeExtractor _runtimeExtractor;
    private readonly ILoadTransportFactory _transportFactory;
    private readonly Func<IHttpTransportPool, IHttpExecutor> _httpExecutorFactory;
    private readonly IVariableResolver _variableResolver;
    private readonly IOAuth2TokenService? _oauth2TokenService;

    public LoadTestEngine(
        IRequestResolver requestResolver,
        IAssertionEvaluator assertionEvaluator,
        IRuntimeExtractor runtimeExtractor,
        ILoadTransportFactory? transportFactory = null,
        Func<IHttpTransportPool, IHttpExecutor>? httpExecutorFactory = null,
        IVariableResolver? variableResolver = null,
        IOAuth2TokenService? oauth2TokenService = null)
    {
        ArgumentNullException.ThrowIfNull(requestResolver);
        ArgumentNullException.ThrowIfNull(assertionEvaluator);
        ArgumentNullException.ThrowIfNull(runtimeExtractor);

        _requestResolver = requestResolver;
        _assertionEvaluator = assertionEvaluator;
        _runtimeExtractor = runtimeExtractor;
        _transportFactory = transportFactory ?? new LoadTransportFactory();
        _httpExecutorFactory = httpExecutorFactory ?? (static pool => new HttpExecutor(pool));
        _variableResolver = variableResolver ?? new VariableResolver();
        _oauth2TokenService = oauth2TokenService;
    }

    public async IAsyncEnumerable<LoadTestEvent> RunAsync(
        LoadTestPlan plan,
        [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(plan);
        ArgumentException.ThrowIfNullOrWhiteSpace(plan.RunId);
        ArgumentNullException.ThrowIfNull(plan.Profile);
        ArgumentNullException.ThrowIfNull(plan.Steps);
        ArgumentNullException.ThrowIfNull(plan.BaseScopeChain);

        if (plan.Steps.Count == 0)
        {
            throw new ArgumentException("Load test plan must contain at least one step.", nameof(plan));
        }

        var tickChannel = Channel.CreateBounded<LoadTestEvent>(new BoundedChannelOptions(TickChannelCapacity)
        {
            SingleReader = true,
            SingleWriter = false,
            FullMode = BoundedChannelFullMode.DropOldest
        });

        LoadTestCompletedEvent? terminalEvent = null;

        Task producerTask = Task.Run(
            async () =>
            {
                terminalEvent = await ExecutePlanAsync(plan, tickChannel.Writer, cancellationToken)
                    .ConfigureAwait(false);
            },
            CancellationToken.None);

        await foreach (LoadTestEvent loadEvent in tickChannel.Reader.ReadAllAsync(CancellationToken.None).ConfigureAwait(false))
        {
            yield return loadEvent;
        }

        await producerTask.ConfigureAwait(false);

        if (terminalEvent is not null)
        {
            yield return terminalEvent;
        }
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Load test producer must always return a terminal LoadTestCompletedEvent.")]
    private async Task<LoadTestCompletedEvent> ExecutePlanAsync(
        LoadTestPlan plan,
        ChannelWriter<LoadTestEvent> writer,
        CancellationToken externalToken)
    {
        DateTimeOffset startedAtUtc = DateTimeOffset.UtcNow;
        long runStartTimestamp = Stopwatch.GetTimestamp();

        int totalDurationSeconds = Math.Clamp(
            plan.Profile.ComputeTotalDurationSeconds(),
            LoadProfileDefinition.MinDurationSeconds,
            LoadProfileDefinition.MaxDurationSeconds);
        int peakTargetVus = plan.Profile.ComputePeakVus();

        var collector = new LoadMetricsCollector(plan.Steps, plan.Thresholds);
        var executionOptionsByStep = new HttpExecutionOptions[plan.Steps.Count];
        var stepNeedsJson = new bool[plan.Steps.Count];

        for (int i = 0; i < plan.Steps.Count; i++)
        {
            bool needsBody = RequiresResponseBody(plan.Steps[i]);
            executionOptionsByStep[i] = new HttpExecutionOptions(DiscardResponseBody: !needsBody);
            stepNeedsJson[i] = plan.Steps[i].Extractions.Count > 0 ||
                plan.Steps[i].Assertions.Any(IsJsonPathAssertion);
        }

        int activeVus = 0;
        int currentTargetVus = 0;
        var roundRobinCounter = new RoundRobinCounter();
        string? unexpectedError = null;
        bool failedUnexpectedly = false;

        using var runCts = CancellationTokenSource.CreateLinkedTokenSource(externalToken);
        using var tickCts = new CancellationTokenSource();
        using IHttpTransportPool? sharedPool = plan.CookiesPerVu
            ? null
            : _transportFactory.CreatePool(peakTargetVus, cookiesPerVu: false);
        IHttpExecutor? sharedExecutor = sharedPool is null ? null : _httpExecutorFactory(sharedPool);

        Task tickTask = Task.Run(
            () => RunTickLoopAsync(
                plan.RunId,
                totalDurationSeconds,
                runStartTimestamp,
                collector,
                writer,
                () => Volatile.Read(ref activeVus),
                () => Volatile.Read(ref currentTargetVus),
                tickCts.Token),
            CancellationToken.None);

        try
        {
            writer.TryWrite(new LoadTestStartedEvent(plan.RunId, startedAtUtc, totalDurationSeconds, peakTargetVus));

            if (plan.Profile.Kind == LoadProfileKind.TargetRps)
            {
                await RunOpenModelAsync(
                        plan,
                        totalDurationSeconds,
                        runStartTimestamp,
                        collector,
                        executionOptionsByStep,
                        stepNeedsJson,
                        sharedExecutor,
                        () => Interlocked.Increment(ref activeVus),
                        () => Interlocked.Decrement(ref activeVus),
                        target => Volatile.Write(ref currentTargetVus, target),
                        roundRobinCounter,
                        runCts.Token)
                    .ConfigureAwait(false);
            }
            else
            {
                await RunClosedModelAsync(
                        plan,
                        totalDurationSeconds,
                        runStartTimestamp,
                        collector,
                        executionOptionsByStep,
                        stepNeedsJson,
                        sharedExecutor,
                        () => Interlocked.Increment(ref activeVus),
                        () => Interlocked.Decrement(ref activeVus),
                        target => Volatile.Write(ref currentTargetVus, target),
                        roundRobinCounter,
                        runCts.Token)
                    .ConfigureAwait(false);
            }
        }
        catch (OperationCanceledException) when (externalToken.IsCancellationRequested)
        {
            // Expected on user cancel.
        }
        catch (Exception ex)
        {
            failedUnexpectedly = true;
            unexpectedError = ex.Message;
        }
        finally
        {
            await tickCts.CancelAsync().ConfigureAwait(false);
            try
            {
                await tickTask.ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
            }

            writer.TryComplete();
        }

        DateTimeOffset finishedAtUtc = DateTimeOffset.UtcNow;
        TimeSpan totalDuration = Stopwatch.GetElapsedTime(runStartTimestamp);
        RunStatus status = failedUnexpectedly
            ? RunStatus.Failed
            : externalToken.IsCancellationRequested
                ? RunStatus.Canceled
                : RunStatus.Completed;

        LoadTestSummary summary = collector.BuildFinalSummary(
            plan.RunId,
            status,
            startedAtUtc,
            finishedAtUtc,
            totalDuration.TotalMilliseconds,
            unexpectedError);

        return new LoadTestCompletedEvent(plan.RunId, finishedAtUtc, summary);
    }

    private static async Task RunTickLoopAsync(
        string runId,
        int totalDurationSeconds,
        long runStartTimestamp,
        LoadMetricsCollector collector,
        ChannelWriter<LoadTestEvent> writer,
        Func<int> getActiveVus,
        Func<int> getTargetVus,
        CancellationToken cancellationToken)
    {
        using var timer = new PeriodicTimer(TickInterval);
        long lastTickTimestamp = runStartTimestamp;
        int tickIndex = 0;

        try
        {
            while (await timer.WaitForNextTickAsync(cancellationToken).ConfigureAwait(false))
            {
                tickIndex++;
                double windowSec = Stopwatch.GetElapsedTime(lastTickTimestamp).TotalSeconds;
                lastTickTimestamp = Stopwatch.GetTimestamp();
                double totalElapsedSec = Stopwatch.GetElapsedTime(runStartTimestamp).TotalSeconds;

                int active = getActiveVus();
                int target = getTargetVus();
                DateTimeOffset now = DateTimeOffset.UtcNow;

                (LoadTimeSeriesPoint point, LoadTestLiveSnapshot snapshot) = collector.FlushTick(
                    tickIndex,
                    active,
                    target,
                    totalElapsedSec,
                    windowSec,
                    now);

                writer.TryWrite(new LoadTestTickEvent(
                    runId,
                    now,
                    tickIndex,
                    totalDurationSeconds,
                    active,
                    target,
                    point,
                    snapshot));
            }
        }
        catch (OperationCanceledException)
        {
        }
    }

    private async Task RunClosedModelAsync(
        LoadTestPlan plan,
        int totalDurationSeconds,
        long runStartTimestamp,
        LoadMetricsCollector collector,
        HttpExecutionOptions[] executionOptionsByStep,
        bool[] stepNeedsJson,
        IHttpExecutor? sharedExecutor,
        Func<int> onVuStart,
        Func<int> onVuStop,
        Action<int> setTargetVus,
        RoundRobinCounter roundRobinCounter,
        CancellationToken cancellationToken)
    {
        var activeHandles = new Stack<VuHandle>();
        var allTasks = new List<Task>();

        try
        {
            while (!cancellationToken.IsCancellationRequested)
            {
                double elapsedSec = Stopwatch.GetElapsedTime(runStartTimestamp).TotalSeconds;
                if (elapsedSec >= totalDurationSeconds)
                {
                    break;
                }

                int desiredVus = ComputeTargetVus(plan.Profile, elapsedSec);
                setTargetVus(desiredVus);

                while (activeHandles.Count < desiredVus)
                {
                    var vuCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                    Task vuTask = Task.Run(
                        () => RunVuLoopAsync(
                            plan,
                            collector,
                            executionOptionsByStep,
                            stepNeedsJson,
                            sharedExecutor,
                            onVuStart,
                            onVuStop,
                            roundRobinCounter,
                            vuCts.Token),
                        CancellationToken.None);

                    activeHandles.Push(new VuHandle(vuCts, vuTask));
                    allTasks.Add(vuTask);
                }

                while (activeHandles.Count > desiredVus)
                {
                    VuHandle excess = activeHandles.Pop();
                    await excess.Cts.CancelAsync().ConfigureAwait(false);
                    excess.DisposeLater();
                }

                await Task.Delay(SchedulerIntervalMs, cancellationToken).ConfigureAwait(false);
            }
        }
        catch (OperationCanceledException)
        {
            // Normal exit when run is canceled.
        }
        finally
        {
            while (activeHandles.Count > 0)
            {
                VuHandle handle = activeHandles.Pop();
                await handle.Cts.CancelAsync().ConfigureAwait(false);
                handle.DisposeLater();
            }

            try
            {
                await Task.WhenAll(allTasks).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
            }
        }
    }

    private async Task RunVuLoopAsync(
        LoadTestPlan plan,
        LoadMetricsCollector collector,
        HttpExecutionOptions[] executionOptionsByStep,
        bool[] stepNeedsJson,
        IHttpExecutor? sharedExecutor,
        Func<int> onVuStart,
        Func<int> onVuStop,
        RoundRobinCounter roundRobinCounter,
        CancellationToken vuToken)
    {
        int active = onVuStart();
        collector.ObserveActiveVus(active);

        using IHttpTransportPool? vuPool = sharedExecutor is null
            ? _transportFactory.CreateVuPool()
            : null;
        IHttpExecutor executor = sharedExecutor ?? _httpExecutorFactory(vuPool!);

        int iterationDelayMs = Math.Clamp(plan.IterationDelayMs, 0, LoadProfileDefinition.MaxThinkTimeMs);

        try
        {
            while (!vuToken.IsCancellationRequested)
            {
                DataFileRow? dataRow = PickDataRow(plan.DataRows, plan.DataDistribution, roundRobinCounter);
                await ExecuteIterationAsync(
                        plan,
                        dataRow,
                        executor,
                        executionOptionsByStep,
                        stepNeedsJson,
                        collector,
                        vuToken)
                    .ConfigureAwait(false);

                if (iterationDelayMs > 0 && !vuToken.IsCancellationRequested)
                {
                    await Task.Delay(iterationDelayMs, vuToken).ConfigureAwait(false);
                }
            }
        }
        catch (OperationCanceledException)
        {
            // Expected on scale-down or test end.
        }
        finally
        {
            onVuStop();
        }
    }

    private async Task RunOpenModelAsync(
        LoadTestPlan plan,
        int totalDurationSeconds,
        long runStartTimestamp,
        LoadMetricsCollector collector,
        HttpExecutionOptions[] executionOptionsByStep,
        bool[] stepNeedsJson,
        IHttpExecutor? sharedExecutor,
        Func<int> onIterationStart,
        Func<int> onIterationEnd,
        Action<int> setTargetVus,
        RoundRobinCounter roundRobinCounter,
        CancellationToken cancellationToken)
    {
        double targetRps = Math.Clamp(
            plan.Profile.TargetRps,
            LoadProfileDefinition.MinTargetRps,
            LoadProfileDefinition.MaxTargetRps);
        int maxVus = Math.Clamp(
            plan.Profile.MaxVusLimit,
            LoadProfileDefinition.MinVus,
            LoadProfileDefinition.MaxVus);

        setTargetVus(maxVus);

        using var concurrencyGate = new SemaphoreSlim(maxVus, maxVus);
        using var inFlightCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        var inFlight = new List<Task>();
        long dispatched = 0;

        try
        {
            while (!cancellationToken.IsCancellationRequested)
            {
                double elapsedSec = Stopwatch.GetElapsedTime(runStartTimestamp).TotalSeconds;
                if (elapsedSec >= totalDurationSeconds)
                {
                    break;
                }

                long expectedTotal = (long)Math.Floor(elapsedSec * targetRps) + 1;
                int batchCap = Math.Min(256, maxVus);
                int dispatchedThisTick = 0;

                while (dispatched < expectedTotal && dispatchedThisTick < batchCap && !cancellationToken.IsCancellationRequested)
                {
                    dispatched++;
                    dispatchedThisTick++;

                    if (!concurrencyGate.Wait(0, CancellationToken.None))
                    {
                        collector.RecordDroppedIteration();
                        continue;
                    }

                    DataFileRow? dataRow = PickDataRow(plan.DataRows, plan.DataDistribution, roundRobinCounter);
                    Task task = Task.Run(async () =>
                    {
                        int active = onIterationStart();
                        collector.ObserveActiveVus(active);
                        using IHttpTransportPool? iterPool = sharedExecutor is null
                            ? _transportFactory.CreateVuPool()
                            : null;
                        IHttpExecutor executor = sharedExecutor ?? _httpExecutorFactory(iterPool!);

                        try
                        {
                            await ExecuteIterationAsync(
                                    plan,
                                    dataRow,
                                    executor,
                                    executionOptionsByStep,
                                    stepNeedsJson,
                                    collector,
                                    inFlightCts.Token)
                                .ConfigureAwait(false);
                        }
                        catch (OperationCanceledException)
                        {
                        }
                        finally
                        {
                            onIterationEnd();
                            concurrencyGate.Release();
                        }
                    }, CancellationToken.None);

                    inFlight.Add(task);
                }

                if (inFlight.Count > maxVus * 2)
                {
                    inFlight.RemoveAll(static t => t.IsCompleted);
                }

                await Task.Delay(5, cancellationToken).ConfigureAwait(false);
            }
        }
        catch (OperationCanceledException)
        {
        }
        finally
        {
            await inFlightCts.CancelAsync().ConfigureAwait(false);
            try
            {
                await Task.WhenAll(inFlight).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
            }
        }
    }

    private async Task ExecuteIterationAsync(
        LoadTestPlan plan,
        DataFileRow? dataRow,
        IHttpExecutor executor,
        HttpExecutionOptions[] executionOptionsByStep,
        bool[] stepNeedsJson,
        LoadMetricsCollector collector,
        CancellationToken cancellationToken)
    {
        VariableScopeChain iterationBaseScope = dataRow is not null
            ? plan.BaseScopeChain.WithLayer(VariableLayer.DataFile, dataRow.Variables)
            : plan.BaseScopeChain;

        var iterationRuntime = plan.IncludeSessionRuntime && plan.InitialRuntimeVariables.Count > 0
            ? new Dictionary<string, VariableValue>(plan.InitialRuntimeVariables, StringComparer.Ordinal)
            : new Dictionary<string, VariableValue>(StringComparer.Ordinal);

        VariableScopeChain currentScope = iterationRuntime.Count > 0
            ? iterationBaseScope.WithLayer(VariableLayer.Runtime, iterationRuntime)
            : iterationBaseScope;

        int thinkTimeMs = Math.Clamp(plan.ThinkTimeMs, 0, LoadProfileDefinition.MaxThinkTimeMs);

        for (int i = 0; i < plan.Steps.Count; i++)
        {
            if (cancellationToken.IsCancellationRequested)
            {
                return;
            }

            RunnerStepDefinition step = plan.Steps[i];
            RequestResolutionResult resolution = _requestResolver.Resolve(step.Request, currentScope);
            DateTimeOffset timestampUtc = DateTimeOffset.UtcNow;

            if (resolution is RequestResolutionFailure resolutionFailure)
            {
                collector.RecordStepExecution(
                    i,
                    passed: false,
                    statusCode: null,
                    totalDurationMs: 0,
                    ttfbMs: 0,
                    bytesReceived: 0,
                    totalAssertions: 0,
                    passedAssertions: 0,
                    failedAssertions: 0,
                    failureKind: "ResolutionFailure",
                    errorMessage: resolutionFailure.ErrorMessage,
                    resolvedUrl: resolutionFailure.ResolvedUrlAttempt,
                    timestampUtc);
                continue;
            }

            ResolvedHttpRequest resolvedRequest = ((RequestResolutionSuccess)resolution).Request;
            TransportProfile profile = step.TransportOverride ?? step.Request.Transport ?? plan.DefaultTransport;

            AuthDefinition? effectiveAuth = step.EffectiveAuth ?? step.Request.Auth;
            if (effectiveAuth is not null && effectiveAuth.Type is not (AuthType.None or AuthType.Inherit))
            {
                VariableScopeChain authScope = step.Request.Variables.Count > 0
                    ? currentScope.WithLayer(VariableLayer.Request, step.Request.Variables)
                    : currentScope;
                try
                {
                    AuthApplicationResult authResult = await AuthApplier
                        .ApplyForExecutionAsync(
                            effectiveAuth,
                            resolvedRequest.Headers,
                            [],
                            authScope,
                            _variableResolver,
                            _oauth2TokenService,
                            profile,
                            cancellationToken)
                        .ConfigureAwait(false);

                    if (authResult.HeadersToAdd.Count > 0 || authResult.QueryParamsToAdd.Count > 0)
                    {
                        var nextHeaders = resolvedRequest.Headers.Count > 0
                            ? new List<KeyValuePair<string, string>>(resolvedRequest.Headers)
                            : [];
                        nextHeaders.AddRange(authResult.HeadersToAdd);
                        Uri nextUrl = AuthApplier.AppendQueryParams(resolvedRequest.Url, authResult.QueryParamsToAdd);
                        resolvedRequest = resolvedRequest with { Headers = nextHeaders, Url = nextUrl };
                    }
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    collector.RecordStepExecution(
                        i,
                        passed: false,
                        statusCode: null,
                        totalDurationMs: 0,
                        ttfbMs: 0,
                        bytesReceived: 0,
                        totalAssertions: 0,
                        passedAssertions: 0,
                        failedAssertions: 0,
                        failureKind: "AuthFailure",
                        errorMessage: ex.Message,
                        resolvedUrl: resolvedRequest.Url.AbsoluteUri,
                        timestampUtc);
                    continue;
                }
            }

            if (plan.RequestTransform is not null)
            {
                try
                {
                    resolvedRequest = plan.RequestTransform(resolvedRequest);
                }
                catch (Exception ex) when (ex is UnauthorizedAccessException or ArgumentException)
                {
                    collector.RecordStepExecution(
                        i,
                        passed: false,
                        statusCode: null,
                        totalDurationMs: 0,
                        ttfbMs: 0,
                        bytesReceived: 0,
                        totalAssertions: 0,
                        passedAssertions: 0,
                        failedAssertions: 0,
                        failureKind: nameof(TransportFailureKind.InvalidRequest),
                        errorMessage: ex.Message,
                        resolvedUrl: resolvedRequest.Url.AbsoluteUri,
                        timestampUtc);
                    continue;
                }
            }

            HttpExecutionResult executionResult = await executor
                .ExecuteAsync(resolvedRequest, profile, executionOptionsByStep[i], cancellationToken)
                .ConfigureAwait(false);

            if (executionResult is HttpExecutionFailure failure)
            {
                if (failure.Failure.Kind == TransportFailureKind.Canceled && cancellationToken.IsCancellationRequested)
                {
                    return;
                }

                collector.RecordStepExecution(
                    i,
                    passed: false,
                    statusCode: null,
                    totalDurationMs: failure.Elapsed.TotalMilliseconds,
                    ttfbMs: 0,
                    bytesReceived: 0,
                    totalAssertions: 0,
                    passedAssertions: 0,
                    failedAssertions: 0,
                    failureKind: failure.Failure.Kind.ToString(),
                    errorMessage: failure.Failure.Message,
                    resolvedUrl: resolvedRequest.Url.AbsoluteUri,
                    timestampUtc);
                continue;
            }

            HttpResponseSnapshot snapshot = ((HttpExecutionSuccess)executionResult).Response;
            JsonDocument? parsedJson = null;
            string? jsonParseError = null;
            if (stepNeedsJson[i] && !TryParseJson(snapshot, out parsedJson, out jsonParseError))
            {
                parsedJson = null;
            }

            using (parsedJson)
            {
                IReadOnlyList<ExtractionResult> extractionResults = [];
                if (step.Extractions.Count > 0)
                {
                    extractionResults = _runtimeExtractor.Extract(
                        step.Extractions,
                        parsedJson,
                        jsonParseError,
                        iterationRuntime,
                        out bool anyExtracted);

                    if (anyExtracted)
                    {
                        currentScope = iterationBaseScope.WithLayer(VariableLayer.Runtime, iterationRuntime);
                    }
                }

                int totalAssertions = step.Assertions.Count;
                int passedAssertions = 0;
                int failedAssertions = 0;
                string? firstFailureMessage = null;

                if (totalAssertions > 0)
                {
                    var lazyBodyText = new Lazy<string>(snapshot.DecodeBodyAsText, LazyThreadSafetyMode.None);
                    IReadOnlyList<AssertionResult> assertionResults = _assertionEvaluator.Evaluate(
                        snapshot,
                        step.Assertions,
                        parsedJson,
                        jsonParseError,
                        lazyBodyText);

                    for (int a = 0; a < assertionResults.Count; a++)
                    {
                        if (assertionResults[a].Passed)
                        {
                            passedAssertions++;
                        }
                        else
                        {
                            failedAssertions++;
                            firstFailureMessage ??= assertionResults[a].ErrorMessage ??
                                $"Assertion failed: {assertionResults[a].Label}";
                        }
                    }
                }

                bool requiredExtractionsPassed = true;
                for (int e = 0; e < extractionResults.Count; e++)
                {
                    if (!extractionResults[e].Succeeded && step.Extractions[e].FailIfMissing)
                    {
                        requiredExtractionsPassed = false;
                        firstFailureMessage ??= extractionResults[e].ErrorMessage ??
                            $"Required extraction '{extractionResults[e].VariableKey}' failed.";
                        break;
                    }
                }

                bool stepPassed = totalAssertions > 0
                    ? (failedAssertions == 0 && requiredExtractionsPassed)
                    : (snapshot.StatusCode is >= 200 and < 400 && requiredExtractionsPassed);

                if (!stepPassed && firstFailureMessage is null)
                {
                    firstFailureMessage = $"HTTP {snapshot.StatusCode} {snapshot.ReasonPhrase}".Trim();
                }

                collector.RecordStepExecution(
                    i,
                    stepPassed,
                    snapshot.StatusCode,
                    snapshot.Metrics.TotalDuration.TotalMilliseconds,
                    snapshot.Metrics.TimeToFirstByte.TotalMilliseconds,
                    snapshot.Metrics.BodySizeBytes + snapshot.Metrics.HeadersSizeBytes,
                    totalAssertions,
                    passedAssertions,
                    failedAssertions,
                    failureKind: stepPassed ? null : (failedAssertions > 0 ? "AssertionFailed" : $"HTTP {snapshot.StatusCode}"),
                    errorMessage: firstFailureMessage,
                    resolvedUrl: resolvedRequest.Url.AbsoluteUri,
                    timestampUtc);
            }

            if (thinkTimeMs > 0 && i < plan.Steps.Count - 1 && !cancellationToken.IsCancellationRequested)
            {
                await Task.Delay(thinkTimeMs, cancellationToken).ConfigureAwait(false);
            }
        }

        collector.RecordIterationCompleted();
    }

    public static int ComputeTargetVus(LoadProfileDefinition profile, double elapsedSeconds)
    {
        ArgumentNullException.ThrowIfNull(profile);

        switch (profile.Kind)
        {
            case LoadProfileKind.FixedVus:
                return Math.Clamp(profile.Vus, LoadProfileDefinition.MinVus, LoadProfileDefinition.MaxVus);

            case LoadProfileKind.RampUp:
                {
                    int start = Math.Clamp(profile.StartVus, LoadProfileDefinition.MinVus, LoadProfileDefinition.MaxVus);
                    int target = Math.Clamp(profile.Vus, LoadProfileDefinition.MinVus, LoadProfileDefinition.MaxVus);
                    int rampSec = Math.Max(0, profile.RampUpSeconds);

                    if (rampSec <= 0 || elapsedSeconds >= rampSec)
                    {
                        return target;
                    }

                    double ratio = Math.Clamp(elapsedSeconds / rampSec, 0, 1);
                    int interpolated = (int)Math.Round(start + ((target - start) * ratio), MidpointRounding.AwayFromZero);
                    return Math.Clamp(interpolated, LoadProfileDefinition.MinVus, LoadProfileDefinition.MaxVus);
                }

            case LoadProfileKind.Stages:
                {
                    if (profile.Stages.Count == 0)
                    {
                        return LoadProfileDefinition.MinVus;
                    }

                    double cursor = 0;
                    int prevTarget = 0;

                    for (int i = 0; i < profile.Stages.Count; i++)
                    {
                        LoadStageDefinition stage = profile.Stages[i];
                        int dur = Math.Max(0, stage.DurationSeconds);
                        int stageTarget = Math.Clamp(stage.TargetVus, 0, LoadProfileDefinition.MaxVus);

                        if (elapsedSeconds < cursor + dur)
                        {
                            double ratio = dur <= 0 ? 1.0 : Math.Clamp((elapsedSeconds - cursor) / dur, 0, 1);
                            int interpolated = (int)Math.Round(prevTarget + ((stageTarget - prevTarget) * ratio), MidpointRounding.AwayFromZero);
                            if (interpolated == 0 && stageTarget > 0 && ratio > 0)
                            {
                                interpolated = 1;
                            }

                            return Math.Clamp(interpolated, 0, LoadProfileDefinition.MaxVus);
                        }

                        cursor += dur;
                        prevTarget = stageTarget;
                    }

                    return 0;
                }

            default:
                return Math.Clamp(profile.Vus, LoadProfileDefinition.MinVus, LoadProfileDefinition.MaxVus);
        }
    }

    public static bool RequiresResponseBody(RunnerStepDefinition step)
    {
        ArgumentNullException.ThrowIfNull(step);

        if (step.Extractions.Count > 0)
        {
            return true;
        }

        for (int i = 0; i < step.Assertions.Count; i++)
        {
            if (step.Assertions[i].Kind is AssertionKind.BodyContains
                or AssertionKind.JsonPathExists
                or AssertionKind.JsonPathEquals
                or AssertionKind.JsonPathContains)
            {
                return true;
            }
        }

        return false;
    }

    private static bool IsJsonPathAssertion(AssertionRule rule) =>
        rule.Kind is AssertionKind.JsonPathExists
            or AssertionKind.JsonPathEquals
            or AssertionKind.JsonPathContains;

    private static DataFileRow? PickDataRow(
        IReadOnlyList<DataFileRow>? dataRows,
        DataDistributionMode distribution,
        RoundRobinCounter roundRobinCounter)
    {
        if (dataRows is null || dataRows.Count == 0)
        {
            return null;
        }

        if (distribution == DataDistributionMode.Random)
        {
            return dataRows[Random.Shared.Next(dataRows.Count)];
        }

        long idx = Interlocked.Increment(ref roundRobinCounter.Value);
        return dataRows[(int)((idx & long.MaxValue) % dataRows.Count)];
    }

    private static bool TryParseJson(
        HttpResponseSnapshot snapshot,
        out JsonDocument? document,
        out string? errorMessage)
    {
        ReadOnlyMemory<byte> payload = snapshot.Body;
        if (payload.IsEmpty)
        {
            document = null;
            errorMessage = "Response body is empty.";
            return false;
        }

        if (payload.Length >= Utf8Bom.Length &&
            payload.Span[..Utf8Bom.Length].SequenceEqual(Utf8Bom.Span))
        {
            payload = payload[Utf8Bom.Length..];
        }

        try
        {
            document = JsonDocument.Parse(payload, ParseOptions);
            errorMessage = null;
            return true;
        }
        catch (JsonException ex)
        {
            document = null;
            errorMessage = $"Response body is not valid JSON: {ex.Message}";
            return false;
        }
    }

    private sealed class RoundRobinCounter
    {
        public long Value = -1;
    }

    private sealed class VuHandle(CancellationTokenSource cts, Task task)
    {
        public CancellationTokenSource Cts { get; } = cts;

        public void DisposeLater()
        {
            _ = task.ContinueWith(
                static (_, state) => ((CancellationTokenSource)state!).Dispose(),
                Cts,
                CancellationToken.None,
                TaskContinuationOptions.ExecuteSynchronously,
                TaskScheduler.Default);
        }
    }
}

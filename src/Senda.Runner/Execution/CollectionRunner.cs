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

namespace Senda.Runner.Execution;

public interface ICollectionRunner
{
    IAsyncEnumerable<RunnerEvent> RunAsync(RunPlan plan, CancellationToken cancellationToken = default);
}

public sealed class CollectionRunner : ICollectionRunner
{
    private const int EventChannelCapacity = 256;
    private static readonly ReadOnlyMemory<byte> Utf8Bom = new byte[] { 0xEF, 0xBB, 0xBF };
    private static readonly JsonDocumentOptions ParseOptions = new()
    {
        CommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true
    };

    private readonly IRequestResolver _requestResolver;
    private readonly IHttpExecutor _httpExecutor;
    private readonly IAssertionEvaluator _assertionEvaluator;
    private readonly IRuntimeExtractor _runtimeExtractor;
    private readonly IVariableResolver _variableResolver;
    private readonly IOAuth2TokenService? _oauth2TokenService;

    public CollectionRunner(
        IRequestResolver requestResolver,
        IHttpExecutor httpExecutor,
        IAssertionEvaluator assertionEvaluator,
        IRuntimeExtractor runtimeExtractor,
        IVariableResolver? variableResolver = null,
        IOAuth2TokenService? oauth2TokenService = null)
    {
        ArgumentNullException.ThrowIfNull(requestResolver);
        ArgumentNullException.ThrowIfNull(httpExecutor);
        ArgumentNullException.ThrowIfNull(assertionEvaluator);
        ArgumentNullException.ThrowIfNull(runtimeExtractor);

        _requestResolver = requestResolver;
        _httpExecutor = httpExecutor;
        _assertionEvaluator = assertionEvaluator;
        _runtimeExtractor = runtimeExtractor;
        _variableResolver = variableResolver ?? new VariableResolver();
        _oauth2TokenService = oauth2TokenService;
    }

    public async IAsyncEnumerable<RunnerEvent> RunAsync(
        RunPlan plan,
        [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(plan);
        ArgumentException.ThrowIfNullOrWhiteSpace(plan.RunId);
        ArgumentNullException.ThrowIfNull(plan.Steps);
        ArgumentNullException.ThrowIfNull(plan.BaseScopeChain);

        if (plan.Steps.Count == 0)
        {
            throw new ArgumentException("Run plan must contain at least one step.", nameof(plan));
        }

        var channel = Channel.CreateBounded<RunnerEvent>(new BoundedChannelOptions(EventChannelCapacity)
        {
            SingleReader = true,
            SingleWriter = false,
            FullMode = BoundedChannelFullMode.Wait
        });

        Task producerTask = Task.Run(
            () => ExecutePlanAsync(plan, channel.Writer, cancellationToken),
            CancellationToken.None);

        // Intentionally do not pass cancellationToken here so the consumer always receives the terminal RunCompletedEvent.
        await foreach (RunnerEvent runnerEvent in channel.Reader.ReadAllAsync(CancellationToken.None).ConfigureAwait(false))
        {
            yield return runnerEvent;
        }

        await producerTask.ConfigureAwait(false);
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Producer must always emit a terminal RunCompletedEvent before closing the channel.")]
    private async Task ExecutePlanAsync(
        RunPlan plan,
        ChannelWriter<RunnerEvent> writer,
        CancellationToken externalToken)
    {
        DateTimeOffset startedAtUtc = DateTimeOffset.UtcNow;
        long runStartTimestamp = Stopwatch.GetTimestamp();

        int maxConcurrency = Math.Clamp(
            plan.Options.MaxConcurrency,
            RunOptions.MinConcurrency,
            RunOptions.MaxAllowedConcurrency);
        int totalIterations = plan.DataRows is not null
            ? plan.DataRows.Count
            : Math.Clamp(plan.Options.Iterations, RunOptions.MinIterations, RunOptions.MaxAllowedIterations);
        int totalSteps = totalIterations * plan.Steps.Count;

        var stats = new RunStatistics(totalIterations, totalSteps);
        using var runCts = CancellationTokenSource.CreateLinkedTokenSource(externalToken);
        string? unexpectedError = null;
        bool failedUnexpectedly = false;

        try
        {
            await writer
                .WriteAsync(new RunStartedEvent(plan.RunId, startedAtUtc, totalIterations, totalSteps), CancellationToken.None)
                .ConfigureAwait(false);

            if (totalIterations > 0)
            {
                if (maxConcurrency <= 1 || totalIterations == 1)
                {
                    for (int iterationIndex = 0; iterationIndex < totalIterations; iterationIndex++)
                    {
                        if (runCts.IsCancellationRequested)
                        {
                            break;
                        }

                        DataFileRow? dataRow = plan.DataRows?[iterationIndex];
                        await RunIterationAsync(plan, iterationIndex, dataRow, writer, stats, runCts)
                            .ConfigureAwait(false);
                    }
                }
                else
                {
                    using var gate = new SemaphoreSlim(maxConcurrency, maxConcurrency);
                    var tasks = new List<Task>(totalIterations);

                    for (int iterationIndex = 0; iterationIndex < totalIterations; iterationIndex++)
                    {
                        if (runCts.IsCancellationRequested)
                        {
                            break;
                        }

                        bool acquired = false;
                        try
                        {
                            await gate.WaitAsync(runCts.Token).ConfigureAwait(false);
                            acquired = true;
                        }
                        catch (OperationCanceledException)
                        {
                            break;
                        }

                        if (!acquired)
                        {
                            break;
                        }

                        int currentIteration = iterationIndex;
                        DataFileRow? dataRow = plan.DataRows?[currentIteration];

                        tasks.Add(Task.Run(async () =>
                        {
                            try
                            {
                                if (!runCts.IsCancellationRequested)
                                {
                                    await RunIterationAsync(plan, currentIteration, dataRow, writer, stats, runCts)
                                        .ConfigureAwait(false);
                                }
                            }
                            finally
                            {
                                gate.Release();
                            }
                        }, CancellationToken.None));
                    }

                    await Task.WhenAll(tasks).ConfigureAwait(false);
                }
            }
        }
        catch (OperationCanceledException) when (externalToken.IsCancellationRequested)
        {
            // Handled below via RunStatus.Canceled.
        }
        catch (Exception ex)
        {
            failedUnexpectedly = true;
            unexpectedError = ex.Message;
        }
        finally
        {
            DateTimeOffset finishedAtUtc = DateTimeOffset.UtcNow;
            TimeSpan totalDuration = Stopwatch.GetElapsedTime(runStartTimestamp);

            RunStatus status = failedUnexpectedly
                ? RunStatus.Failed
                : externalToken.IsCancellationRequested
                    ? RunStatus.Canceled
                    : RunStatus.Completed;

            RunnerSummary summary = stats.BuildSummary(
                plan.RunId,
                status,
                startedAtUtc,
                finishedAtUtc,
                totalDuration.TotalMilliseconds,
                unexpectedError);

            await writer
                .WriteAsync(new RunCompletedEvent(plan.RunId, finishedAtUtc, summary), CancellationToken.None)
                .ConfigureAwait(false);

            writer.TryComplete();
        }
    }

    private async Task RunIterationAsync(
        RunPlan plan,
        int iterationIndex,
        DataFileRow? dataRow,
        ChannelWriter<RunnerEvent> writer,
        RunStatistics stats,
        CancellationTokenSource runCts)
    {
        long iterationStartTimestamp = Stopwatch.GetTimestamp();
        bool iterationPassed = true;
        bool iterationCanceled = false;

        await writer
            .WriteAsync(new IterationStartedEvent(plan.RunId, DateTimeOffset.UtcNow, iterationIndex), CancellationToken.None)
            .ConfigureAwait(false);

        VariableScopeChain iterationBaseScope = dataRow is not null
            ? plan.BaseScopeChain.WithLayer(VariableLayer.DataFile, dataRow.Variables)
            : plan.BaseScopeChain;

        var iterationRuntime = plan.Options.IncludeSessionRuntime && plan.InitialRuntimeVariables.Count > 0
            ? new Dictionary<string, VariableValue>(plan.InitialRuntimeVariables, StringComparer.Ordinal)
            : new Dictionary<string, VariableValue>(StringComparer.Ordinal);

        VariableScopeChain currentScope = iterationRuntime.Count > 0
            ? iterationBaseScope.WithLayer(VariableLayer.Runtime, iterationRuntime)
            : iterationBaseScope;

        int delayMs = Math.Clamp(
            plan.Options.DelayBetweenRequestsMs,
            RunOptions.MinDelayMs,
            RunOptions.MaxAllowedDelayMs);

        for (int i = 0; i < plan.Steps.Count; i++)
        {
            if (runCts.IsCancellationRequested)
            {
                iterationCanceled = true;
                break;
            }

            RunnerStepDefinition step = plan.Steps[i];
            StepExecutionOutcome outcome = await ExecuteStepAsync(
                plan,
                iterationIndex,
                step,
                iterationBaseScope,
                iterationRuntime,
                currentScope,
                updatedScope => currentScope = updatedScope,
                runCts.Token).ConfigureAwait(false);

            stats.RecordStep(outcome);

            await writer
                .WriteAsync(new StepCompletedEvent(plan.RunId, DateTimeOffset.UtcNow, outcome), CancellationToken.None)
                .ConfigureAwait(false);

            if (outcome.Status == StepStatus.Canceled)
            {
                iterationCanceled = true;
                iterationPassed = false;
                break;
            }

            if (outcome.Status == StepStatus.Failed)
            {
                iterationPassed = false;

                if (plan.Options.FailurePolicy == FailurePolicy.StopIterationOnFailure)
                {
                    for (int skipIdx = i + 1; skipIdx < plan.Steps.Count; skipIdx++)
                    {
                        RunnerStepDefinition skippedStep = plan.Steps[skipIdx];
                        var skippedOutcome = new StepExecutionOutcome
                        {
                            IterationIndex = iterationIndex,
                            StepIndex = skippedStep.StepIndex,
                            RequestId = skippedStep.Request.Id,
                            RequestName = skippedStep.Request.Name,
                            Method = skippedStep.Request.Method,
                            Status = StepStatus.Skipped,
                            StartedAtUtc = DateTimeOffset.UtcNow
                        };

                        stats.RecordStep(skippedOutcome);

                        await writer
                            .WriteAsync(new StepCompletedEvent(plan.RunId, DateTimeOffset.UtcNow, skippedOutcome), CancellationToken.None)
                            .ConfigureAwait(false);
                    }

                    break;
                }

                if (plan.Options.FailurePolicy == FailurePolicy.StopRunOnFailure)
                {
                    await runCts.CancelAsync().ConfigureAwait(false);
                    break;
                }
            }

            if (delayMs > 0 && i < plan.Steps.Count - 1 && !runCts.IsCancellationRequested)
            {
                try
                {
                    await Task.Delay(delayMs, runCts.Token).ConfigureAwait(false);
                }
                catch (OperationCanceledException)
                {
                    iterationCanceled = true;
                    break;
                }
            }
        }

        if (!iterationCanceled)
        {
            TimeSpan iterationDuration = Stopwatch.GetElapsedTime(iterationStartTimestamp);
            stats.RecordIteration(iterationPassed);

            await writer
                .WriteAsync(
                    new IterationCompletedEvent(
                        plan.RunId,
                        DateTimeOffset.UtcNow,
                        iterationIndex,
                        iterationPassed,
                        iterationDuration.TotalMilliseconds),
                    CancellationToken.None)
                .ConfigureAwait(false);
        }
    }

    private async Task<StepExecutionOutcome> ExecuteStepAsync(
        RunPlan plan,
        int iterationIndex,
        RunnerStepDefinition step,
        VariableScopeChain iterationBaseScope,
        Dictionary<string, VariableValue> iterationRuntime,
        VariableScopeChain currentScope,
        Action<VariableScopeChain> updateScope,
        CancellationToken cancellationToken)
    {
        DateTimeOffset stepStartedAtUtc = DateTimeOffset.UtcNow;
        RequestResolutionResult resolution = _requestResolver.Resolve(step.Request, currentScope);
        IReadOnlyList<string> unresolvedVariables = resolution.Report.UnresolvedVariables;

        if (resolution is RequestResolutionFailure resolutionFailure)
        {
            return new StepExecutionOutcome
            {
                IterationIndex = iterationIndex,
                StepIndex = step.StepIndex,
                RequestId = step.Request.Id,
                RequestName = step.Request.Name,
                Method = step.Request.Method,
                ResolvedUrl = resolutionFailure.ResolvedUrlAttempt,
                Status = StepStatus.Failed,
                StartedAtUtc = stepStartedAtUtc,
                FailureKind = "ResolutionFailure",
                ErrorMessage = resolutionFailure.ErrorMessage,
                UnresolvedVariables = unresolvedVariables
            };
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
                return new StepExecutionOutcome
                {
                    IterationIndex = iterationIndex,
                    StepIndex = step.StepIndex,
                    RequestId = step.Request.Id,
                    RequestName = step.Request.Name,
                    Method = resolvedRequest.Method,
                    ResolvedUrl = resolvedRequest.Url.AbsoluteUri,
                    Status = StepStatus.Failed,
                    StartedAtUtc = stepStartedAtUtc,
                    FailureKind = "AuthFailure",
                    ErrorMessage = ex.Message,
                    UnresolvedVariables = unresolvedVariables
                };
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
                return new StepExecutionOutcome
                {
                    IterationIndex = iterationIndex,
                    StepIndex = step.StepIndex,
                    RequestId = step.Request.Id,
                    RequestName = step.Request.Name,
                    Method = resolvedRequest.Method,
                    ResolvedUrl = resolvedRequest.Url.AbsoluteUri,
                    Status = StepStatus.Failed,
                    StartedAtUtc = stepStartedAtUtc,
                    FailureKind = nameof(TransportFailureKind.InvalidRequest),
                    ErrorMessage = ex.Message,
                    UnresolvedVariables = unresolvedVariables
                };
            }
        }

        HttpExecutionResult executionResult = await _httpExecutor
            .ExecuteAsync(resolvedRequest, profile, cancellationToken)
            .ConfigureAwait(false);

        if (executionResult is HttpExecutionFailure failure)
        {
            bool wasCanceled = failure.Failure.Kind == TransportFailureKind.Canceled && cancellationToken.IsCancellationRequested;
            return new StepExecutionOutcome
            {
                IterationIndex = iterationIndex,
                StepIndex = step.StepIndex,
                RequestId = step.Request.Id,
                RequestName = step.Request.Name,
                Method = resolvedRequest.Method,
                ResolvedUrl = resolvedRequest.Url.AbsoluteUri,
                Status = wasCanceled ? StepStatus.Canceled : StepStatus.Failed,
                StartedAtUtc = failure.StartedAtUtc,
                TotalDurationMs = failure.Elapsed.TotalMilliseconds,
                FailureKind = failure.Failure.Kind.ToString(),
                ErrorMessage = failure.Failure.Message,
                UnresolvedVariables = unresolvedVariables
            };
        }

        HttpResponseSnapshot snapshot = ((HttpExecutionSuccess)executionResult).Response;
        bool needsJson = step.Extractions.Count > 0 || step.Assertions.Any(IsJsonPathAssertion);

        JsonDocument? parsedJson = null;
        string? jsonParseError = null;
        if (needsJson && !TryParseJson(snapshot, out parsedJson, out jsonParseError))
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
                    updateScope(iterationBaseScope.WithLayer(VariableLayer.Runtime, iterationRuntime));
                }
            }

            var lazyBodyText = new Lazy<string>(snapshot.DecodeBodyAsText, LazyThreadSafetyMode.None);
            IReadOnlyList<AssertionResult> assertionResults = _assertionEvaluator.Evaluate(
                snapshot,
                step.Assertions,
                parsedJson,
                jsonParseError,
                lazyBodyText);

            bool assertionsPassed = assertionResults.All(a => a.Passed);
            bool requiredExtractionsPassed = true;
            for (int i = 0; i < extractionResults.Count; i++)
            {
                if (!extractionResults[i].Succeeded && step.Extractions[i].FailIfMissing)
                {
                    requiredExtractionsPassed = false;
                    break;
                }
            }

            bool stepPassed = assertionsPassed && requiredExtractionsPassed;
            string? snippet = null;
            if (!stepPassed || plan.Options.CaptureResponseSnippet)
            {
                int maxSnippetLen = Math.Max(1, plan.Options.MaxSnippetLength);
                snippet = BuildBoundedSnippet(snapshot, lazyBodyText, maxSnippetLen);
            }

            string? errorMessage = null;
            if (!stepPassed)
            {
                AssertionResult? failedAssertion = assertionResults.FirstOrDefault(a => !a.Passed);
                if (failedAssertion is not null)
                {
                    errorMessage = failedAssertion.ErrorMessage ?? $"Assertion failed: {failedAssertion.Label}";
                }
                else
                {
                    for (int i = 0; i < extractionResults.Count; i++)
                    {
                        if (!extractionResults[i].Succeeded && step.Extractions[i].FailIfMissing)
                        {
                            errorMessage = extractionResults[i].ErrorMessage ??
                                $"Required extraction '{extractionResults[i].VariableKey}' failed.";
                            break;
                        }
                    }
                }
            }

            return new StepExecutionOutcome
            {
                IterationIndex = iterationIndex,
                StepIndex = step.StepIndex,
                RequestId = step.Request.Id,
                RequestName = step.Request.Name,
                Method = resolvedRequest.Method,
                ResolvedUrl = resolvedRequest.Url.AbsoluteUri,
                Status = stepPassed ? StepStatus.Passed : StepStatus.Failed,
                StatusCode = snapshot.StatusCode,
                ReasonPhrase = snapshot.ReasonPhrase,
                StartedAtUtc = snapshot.Metrics.StartedAtUtc,
                TimeToFirstByteMs = snapshot.Metrics.TimeToFirstByte.TotalMilliseconds,
                TotalDurationMs = snapshot.Metrics.TotalDuration.TotalMilliseconds,
                BodySizeBytes = snapshot.Metrics.BodySizeBytes,
                HeadersSizeBytes = snapshot.Metrics.HeadersSizeBytes,
                ErrorMessage = errorMessage,
                Assertions = assertionResults,
                Extractions = extractionResults,
                ResponseSnippet = snippet,
                UnresolvedVariables = unresolvedVariables
            };
        }
    }

    private static bool IsJsonPathAssertion(AssertionRule rule) =>
        rule.Kind is AssertionKind.JsonPathExists
            or AssertionKind.JsonPathEquals
            or AssertionKind.JsonPathContains;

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

    private static string? BuildBoundedSnippet(
        HttpResponseSnapshot snapshot,
        Lazy<string> lazyBodyText,
        int maxLength)
    {
        if (snapshot.Body.IsEmpty)
        {
            return null;
        }

        int probeLength = Math.Min(1024, snapshot.Body.Length);
        if (snapshot.Body.Span[..probeLength].Contains((byte)0))
        {
            return "[binary response]";
        }

        string text = lazyBodyText.Value;
        return text.Length <= maxLength
            ? text
            : string.Concat(text.AsSpan(0, maxLength), "... [truncated]");
    }

    private sealed class RunStatistics(int totalIterations, int totalSteps)
    {
        private readonly Lock _sync = new();
        private readonly List<double> _stepDurationsMs = [];

        private int _completedIterations;
        private int _passedIterations;
        private int _failedIterations;
        private int _completedSteps;
        private int _passedSteps;
        private int _failedSteps;
        private int _skippedSteps;
        private int _canceledSteps;
        private int _totalAssertions;
        private int _passedAssertions;
        private int _failedAssertions;

        public void RecordStep(StepExecutionOutcome outcome)
        {
            lock (_sync)
            {
                _completedSteps++;
                switch (outcome.Status)
                {
                    case StepStatus.Passed:
                        _passedSteps++;
                        _stepDurationsMs.Add(outcome.TotalDurationMs);
                        break;
                    case StepStatus.Failed:
                        _failedSteps++;
                        if (outcome.StatusCode.HasValue || outcome.TotalDurationMs > 0)
                        {
                            _stepDurationsMs.Add(outcome.TotalDurationMs);
                        }
                        break;
                    case StepStatus.Skipped:
                        _skippedSteps++;
                        break;
                    case StepStatus.Canceled:
                        _canceledSteps++;
                        break;
                }

                for (int i = 0; i < outcome.Assertions.Count; i++)
                {
                    _totalAssertions++;
                    if (outcome.Assertions[i].Passed)
                    {
                        _passedAssertions++;
                    }
                    else
                    {
                        _failedAssertions++;
                    }
                }
            }
        }

        public void RecordIteration(bool passed)
        {
            lock (_sync)
            {
                _completedIterations++;
                if (passed)
                {
                    _passedIterations++;
                }
                else
                {
                    _failedIterations++;
                }
            }
        }

        public RunnerSummary BuildSummary(
            string runId,
            RunStatus status,
            DateTimeOffset startedAtUtc,
            DateTimeOffset finishedAtUtc,
            double totalDurationMs,
            string? errorMessage)
        {
            lock (_sync)
            {
                double minMs = 0;
                double avgMs = 0;
                double p95Ms = 0;
                double maxMs = 0;

                if (_stepDurationsMs.Count > 0)
                {
                    _stepDurationsMs.Sort();
                    int count = _stepDurationsMs.Count;
                    minMs = _stepDurationsMs[0];
                    maxMs = _stepDurationsMs[count - 1];
                    avgMs = _stepDurationsMs.Sum() / count;
                    int p95Index = Math.Clamp((int)Math.Ceiling(0.95 * count) - 1, 0, count - 1);
                    p95Ms = _stepDurationsMs[p95Index];
                }

                return new RunnerSummary
                {
                    RunId = runId,
                    Status = status,
                    StartedAtUtc = startedAtUtc,
                    FinishedAtUtc = finishedAtUtc,
                    TotalDurationMs = totalDurationMs,
                    TotalIterations = totalIterations,
                    CompletedIterations = _completedIterations,
                    PassedIterations = _passedIterations,
                    FailedIterations = _failedIterations,
                    TotalSteps = totalSteps,
                    CompletedSteps = _completedSteps,
                    PassedSteps = _passedSteps,
                    FailedSteps = _failedSteps,
                    SkippedSteps = _skippedSteps,
                    CanceledSteps = _canceledSteps,
                    TotalAssertions = _totalAssertions,
                    PassedAssertions = _passedAssertions,
                    FailedAssertions = _failedAssertions,
                    MinStepDurationMs = minMs,
                    AvgStepDurationMs = avgMs,
                    P95StepDurationMs = p95Ms,
                    MaxStepDurationMs = maxMs,
                    ErrorMessage = errorMessage
                };
            }
        }
    }
}

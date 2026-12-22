using System.Diagnostics;
using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Text;
using System.Text.Json;
using Senda.Application.Contracts;
using Senda.Application.Execution;
using Senda.Application.Ipc;
using Senda.Application.State;
using Senda.Core.Domain;
using Senda.Persistence.FileSystem;
using Senda.Persistence.Repositories;
using Senda.Runner.Data;
using Senda.Runner.Evaluation;
using Senda.Runner.Execution;
using Senda.Runner.Models;

namespace Senda.Application.Services;

public sealed class RunnerNotificationEventArgs(string eventName, object payload) : EventArgs
{
    public string EventName { get; } = eventName;
    public object Payload { get; } = payload;
}

public interface IRunnerService : IDisposable
{
    event EventHandler<RunnerNotificationEventArgs>? NotificationProduced;

    Task<PickDataFileResultDto> PickDataFileAsync(
        PickDataFileParams query,
        CancellationToken cancellationToken = default);

    Task<PreviewDataFileResultDto> PreviewDataFileAsync(
        PreviewDataFileParams query,
        CancellationToken cancellationToken = default);

    Task<StartRunResultDto> StartRunAsync(
        StartRunParams command,
        CancellationToken cancellationToken = default);

    CancelRunResultDto CancelRun(CancelRunParams command);

    void CancelActiveRun();

    GetRunSnapshotResultDto GetRunSnapshot(GetRunSnapshotParams query);

    Task<ExportRunReportResultDto> ExportReportAsync(
        ExportRunReportParams command,
        CancellationToken cancellationToken = default);
}

public sealed class RunnerService : IRunnerService
{
    private const int DefaultBatchSize = 50;
    private const int DefaultMaxRetainedRuns = 3;
    private const int DefaultMaxRetainedOutcomesPerRun = 10_000;
    private const int DefaultSnapshotLimit = 200;
    private const int MaxSnapshotLimit = 1000;
    private const string RunnerTrackerPrefix = "runner:";
    private static readonly TimeSpan DefaultBatchFlushInterval = TimeSpan.FromMilliseconds(75);

    private readonly IWorkspaceSession _session;
    private readonly ICollectionRunner _collectionRunner;
    private readonly IDataFileReader _dataFileReader;
    private readonly IExecutionTracker _executionTracker;
    private readonly INativeDialogService _dialogService;
    private readonly IExecutionGate? _executionGate;
    private readonly TimeSpan _batchFlushInterval;
    private readonly int _maxBatchSize;
    private readonly int _maxRetainedOutcomesPerRun;
    private readonly Lock _sync = new();
    private readonly CancellationTokenSource _disposeCts = new();
    private readonly BoundedRunStore<RunRecord> _runStore;

    private RunRecord? _activeRun;
    private int _disposed;

    public RunnerService(
        IWorkspaceSession session,
        ICollectionRunner collectionRunner,
        IDataFileReader dataFileReader,
        IExecutionTracker executionTracker,
        INativeDialogService dialogService,
        TimeSpan? batchFlushInterval = null,
        int maxBatchSize = DefaultBatchSize,
        int maxRetainedRuns = DefaultMaxRetainedRuns,
        int maxRetainedOutcomesPerRun = DefaultMaxRetainedOutcomesPerRun,
        IExecutionGate? executionGate = null)
    {
        ArgumentNullException.ThrowIfNull(session);
        ArgumentNullException.ThrowIfNull(collectionRunner);
        ArgumentNullException.ThrowIfNull(dataFileReader);
        ArgumentNullException.ThrowIfNull(executionTracker);
        ArgumentNullException.ThrowIfNull(dialogService);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxBatchSize, 1);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxRetainedRuns, 1);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxRetainedOutcomesPerRun, 1);

        TimeSpan effectiveInterval = batchFlushInterval ?? DefaultBatchFlushInterval;
        if (effectiveInterval <= TimeSpan.Zero)
        {
            throw new ArgumentOutOfRangeException(nameof(batchFlushInterval), "Batch flush interval must be positive.");
        }

        _session = session;
        _collectionRunner = collectionRunner;
        _dataFileReader = dataFileReader;
        _executionTracker = executionTracker;
        _dialogService = dialogService;
        _executionGate = executionGate;
        _batchFlushInterval = effectiveInterval;
        _maxBatchSize = maxBatchSize;
        _runStore = new BoundedRunStore<RunRecord>(maxRetainedRuns);
        _maxRetainedOutcomesPerRun = maxRetainedOutcomesPerRun;
    }

    public event EventHandler<RunnerNotificationEventArgs>? NotificationProduced;

    public async Task<PickDataFileResultDto> PickDataFileAsync(
        PickDataFileParams query,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentNullException.ThrowIfNull(query);

        string? defaultPath = string.IsNullOrWhiteSpace(query.DefaultPath)
            ? _session.CurrentWorkspace?.RootPath
            : query.DefaultPath;

        string? selected = await _dialogService
            .PickFileAsync(
                string.IsNullOrWhiteSpace(query.Title) ? "Select Data File" : query.Title,
                defaultPath,
                ReportExportHelper.JsonFileFilters,
                cancellationToken)
            .ConfigureAwait(false);

        return new PickDataFileResultDto(selected);
    }

    public async Task<PreviewDataFileResultDto> PreviewDataFileAsync(
        PreviewDataFileParams query,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentNullException.ThrowIfNull(query);

        if (string.IsNullOrWhiteSpace(query.FilePath))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'filePath' is required.");
        }

        try
        {
            int maxRows = query.MaxRows ?? 50;
            DataFilePreview preview = await _dataFileReader
                .PreviewAsync(query.FilePath, maxRows, cancellationToken)
                .ConfigureAwait(false);

            return new PreviewDataFileResultDto(
                preview.FilePath,
                preview.TotalRows,
                preview.Columns,
                preview.SampleRows);
        }
        catch (FileNotFoundException ex)
        {
            throw new ApplicationErrorException(IpcErrorCodes.NotFound, ex.Message, innerException: ex);
        }
        catch (Exception ex) when (ex is FormatException or JsonException or InvalidDataException or ArgumentException)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, ex.Message, innerException: ex);
        }
    }

    public async Task<StartRunResultDto> StartRunAsync(
        StartRunParams command,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentNullException.ThrowIfNull(command);

        int maxConcurrency = command.MaxConcurrency ?? 1;
        if (maxConcurrency is < RunOptions.MinConcurrency or > RunOptions.MaxAllowedConcurrency)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Parameter 'maxConcurrency' must be between {RunOptions.MinConcurrency} and {RunOptions.MaxAllowedConcurrency}.");
        }

        int delayMs = command.DelayBetweenRequestsMs ?? 0;
        if (delayMs is < RunOptions.MinDelayMs or > RunOptions.MaxAllowedDelayMs)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Parameter 'delayBetweenRequestsMs' must be between {RunOptions.MinDelayMs} and {RunOptions.MaxAllowedDelayMs}.");
        }

        bool hasDataFile = !string.IsNullOrWhiteSpace(command.DataFilePath);
        if (hasDataFile && command.Iterations is > 1)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                "Parameter 'iterations' greater than 1 cannot be combined with 'dataFilePath'.");
        }

        int iterations = command.Iterations ?? 1;
        if (!hasDataFile && iterations is < RunOptions.MinIterations or > RunOptions.MaxAllowedIterations)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Parameter 'iterations' must be between {RunOptions.MinIterations} and {RunOptions.MaxAllowedIterations}.");
        }

        FailurePolicy failurePolicy = ParseFailurePolicy(command.FailurePolicy);
        WorkspaceScopeSnapshot scopeSnapshot = _session.CaptureScopeSnapshot(command.EnvironmentId);
        List<RunnerStepDefinition> steps = BuildSteps(command, scopeSnapshot.Workspace);

        IReadOnlyList<DataFileRow>? dataRows = null;
        if (hasDataFile)
        {
            DataFileLoadResult loaded = await LoadDataFileOrThrowAsync(command.DataFilePath!, cancellationToken)
                .ConfigureAwait(false);

            if (loaded.Rows.Count == 0)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.InvalidParams,
                    "Data file must contain at least one row object.");
            }

            dataRows = loaded.Rows;
        }

        int totalIterations = dataRows is not null ? dataRows.Count : iterations;
        int totalSteps = totalIterations * steps.Count;
        string runId = Guid.NewGuid().ToString("N");
        string trackerKey = RunnerTrackerPrefix + runId;
        string? workspaceRoot = scopeSnapshot.Workspace?.RootPath;

        var plan = new RunPlan
        {
            RunId = runId,
            Steps = steps,
            BaseScopeChain = scopeSnapshot.ScopeChain,
            InitialRuntimeVariables = scopeSnapshot.RuntimeVariables,
            DataRows = dataRows,
            DefaultTransport = scopeSnapshot.Workspace?.Config.DefaultTransport ?? TransportProfile.Default,
            Options = new RunOptions
            {
                MaxConcurrency = maxConcurrency,
                DelayBetweenRequestsMs = delayMs,
                FailurePolicy = failurePolicy,
                IncludeSessionRuntime = command.IncludeSessionRuntime,
                CaptureResponseSnippet = command.CaptureResponseSnippet,
                Iterations = iterations
            },
            RequestTransform = workspaceRoot is null
                ? null
                : request => WorkspaceMultipartPathResolver.Resolve(request, workspaceRoot)
        };

        var record = new RunRecord(runId, totalIterations, totalSteps, _maxRetainedOutcomesPerRun);
        CancellationTokenSource runCts;

        lock (_sync)
        {
            ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);

            if (_activeRun is not null)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.Conflict,
                    "A collection run is already in progress.");
            }

            if (_executionGate is not null &&
                !_executionGate.TryAcquire("collection-runner", runId, out string? activeOwner))
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.Conflict,
                    $"Cannot start collection run while a {activeOwner ?? "background execution"} is in progress.");
            }

            try
            {
                runCts = _executionTracker.Register(trackerKey, _disposeCts.Token);
            }
            catch
            {
                _executionGate?.Release(runId);
                throw;
            }
            _activeRun = record;
            _runStore.Add(runId, record, activeRunId: runId);
        }

        _ = Task.Run(() => ExecuteAndStreamAsync(record, plan, trackerKey, runCts), CancellationToken.None);
        return new StartRunResultDto(runId, totalIterations, totalSteps);
    }

    public CancelRunResultDto CancelRun(CancelRunParams command)
    {
        ArgumentNullException.ThrowIfNull(command);

        if (string.IsNullOrWhiteSpace(command.RunId))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'runId' is required.");
        }

        string runId = command.RunId.Trim();
        bool matchesActive;
        lock (_sync)
        {
            matchesActive = _activeRun is not null &&
                string.Equals(_activeRun.RunId, runId, StringComparison.Ordinal);
        }

        if (!matchesActive)
        {
            return new CancelRunResultDto(false);
        }

        bool canceled = _executionTracker.TryCancel(RunnerTrackerPrefix + runId);
        return new CancelRunResultDto(canceled);
    }

    public void CancelActiveRun()
    {
        string? activeRunId;
        lock (_sync)
        {
            activeRunId = _activeRun?.RunId;
        }

        if (!string.IsNullOrWhiteSpace(activeRunId))
        {
            _executionTracker.TryCancel(RunnerTrackerPrefix + activeRunId);
        }
    }

    public GetRunSnapshotResultDto GetRunSnapshot(GetRunSnapshotParams query)
    {
        ArgumentNullException.ThrowIfNull(query);

        if (string.IsNullOrWhiteSpace(query.RunId))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'runId' is required.");
        }

        if (query.Offset < 0)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'offset' cannot be negative.");
        }

        int limit = query.Limit ?? DefaultSnapshotLimit;
        if (limit <= 0)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'limit' must be greater than zero.");
        }

        limit = Math.Min(limit, MaxSnapshotLimit);
        RunRecord record = GetRunRecordOrThrow(query.RunId.Trim());
        return record.BuildSnapshot(query.Offset, limit);
    }

    public async Task<ExportRunReportResultDto> ExportReportAsync(
        ExportRunReportParams command,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentNullException.ThrowIfNull(command);

        if (string.IsNullOrWhiteSpace(command.RunId))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'runId' is required.");
        }

        string format = ReportExportHelper.NormalizeExportFormat(command.Format);
        RunRecord record = GetRunRecordOrThrow(command.RunId.Trim());

        (string status, RunnerSummaryDto? summary, IReadOnlyList<RunnerStepOutcomeDto> outcomes, bool truncated) =
            record.CaptureExportData();

        if (string.Equals(status, "running", StringComparison.Ordinal))
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.Conflict,
                "Cannot export report while the run is still in progress.");
        }

        string defaultFileName = $"senda-run-{record.RunId[..Math.Min(8, record.RunId.Length)]}.{format}";
        string? outputPath = await ReportExportHelper
            .ResolveOutputPathAsync(
                _dialogService,
                command.OutputPath,
                format,
                defaultFileName,
                _session.CurrentWorkspace?.RootPath,
                "Export Run Report",
                cancellationToken)
            .ConfigureAwait(false);

        if (outputPath is null)
        {
            return new ExportRunReportResultDto(false, null, format);
        }

        string content = string.Equals(format, "csv", StringComparison.Ordinal)
            ? BuildCsvReport(outcomes)
            : BuildJsonReport(record.RunId, status, summary, outcomes, truncated);

        string fullPath = await ReportExportHelper
            .WriteReportAsync(outputPath, content, cancellationToken)
            .ConfigureAwait(false);

        return new ExportRunReportResultDto(true, fullPath, format);
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0)
        {
            return;
        }

        try
        {
            _disposeCts.Cancel();
        }
        catch (ObjectDisposedException)
        {
        }

        CancelActiveRun();
        _disposeCts.Dispose();
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Background run orchestration must always release the active slot and emit runner.completed.")]
    private async Task ExecuteAndStreamAsync(
        RunRecord record,
        RunPlan plan,
        string trackerKey,
        CancellationTokenSource runCts)
    {
        using var flushCts = new CancellationTokenSource();
        Task flushTask = Task.Run(() => RunPeriodicFlushAsync(record, flushCts.Token), CancellationToken.None);

        RunnerSummaryDto? terminalSummary = null;
        string terminalStatus = "failed";
        string? terminalError = null;

        try
        {
            await foreach (RunnerEvent runnerEvent in _collectionRunner
                .RunAsync(plan, runCts.Token)
                .ConfigureAwait(false))
            {
                switch (runnerEvent)
                {
                    case IterationStartedEvent iterStarted:
                        {
                            var item = new RunnerEventItemDto
                            {
                                Type = "iterationStarted",
                                TimestampUtc = iterStarted.TimestampUtc,
                                IterationIndex = iterStarted.IterationIndex
                            };

                            if (record.EnqueueEvent(item, _maxBatchSize))
                            {
                                FlushBuffer(record);
                            }

                            break;
                        }

                    case StepCompletedEvent stepCompleted:
                        {
                            RunnerStepOutcomeDto outcomeDto = ToDto(stepCompleted.Outcome);
                            var item = new RunnerEventItemDto
                            {
                                Type = "stepCompleted",
                                TimestampUtc = stepCompleted.TimestampUtc,
                                IterationIndex = outcomeDto.IterationIndex,
                                Outcome = outcomeDto
                            };

                            if (record.RecordStepAndEnqueue(outcomeDto, item, _maxBatchSize))
                            {
                                FlushBuffer(record);
                            }

                            break;
                        }

                    case IterationCompletedEvent iterCompleted:
                        {
                            var item = new RunnerEventItemDto
                            {
                                Type = "iterationCompleted",
                                TimestampUtc = iterCompleted.TimestampUtc,
                                IterationIndex = iterCompleted.IterationIndex,
                                IterationPassed = iterCompleted.Passed,
                                IterationDurationMs = iterCompleted.DurationMs
                            };

                            if (record.RecordIterationAndEnqueue(item, _maxBatchSize))
                            {
                                FlushBuffer(record);
                            }

                            break;
                        }

                    case RunCompletedEvent completed:
                        {
                            terminalSummary = ToDto(completed.Summary);
                            terminalStatus = RunnerStepRuleParser.ToStatusName(completed.Summary.Status);
                            terminalError = completed.Summary.ErrorMessage;
                            break;
                        }
                }
            }
        }
        catch (Exception ex)
        {
            terminalStatus = "failed";
            terminalError = ex.Message;
        }
        finally
        {
            try
            {
                await flushCts.CancelAsync().ConfigureAwait(false);
                await flushTask.ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
            }

            FlushBuffer(record);

            terminalSummary ??= record.BuildFallbackSummary(terminalStatus, terminalError);
            record.MarkCompleted(terminalStatus, terminalSummary);

            lock (_sync)
            {
                if (ReferenceEquals(_activeRun, record))
                {
                    _activeRun = null;
                }
            }

            _executionTracker.Complete(trackerKey, runCts);
            _executionGate?.Release(record.RunId);

            EmitNotification(
                IpcEventNames.RunnerCompleted,
                new RunnerCompletedEventDto(record.RunId, terminalStatus, terminalSummary, terminalError));
        }
    }

    private async Task RunPeriodicFlushAsync(RunRecord record, CancellationToken cancellationToken)
    {
        using var timer = new PeriodicTimer(_batchFlushInterval);
        try
        {
            while (await timer.WaitForNextTickAsync(cancellationToken).ConfigureAwait(false))
            {
                FlushBuffer(record);
            }
        }
        catch (OperationCanceledException)
        {
        }
    }

    private void FlushBuffer(RunRecord record)
    {
        RunnerBatchEventDto? batch = record.DrainBatch();
        if (batch is not null)
        {
            EmitNotification(IpcEventNames.RunnerBatch, batch);
        }
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Event subscribers must not break run completion or active-slot cleanup.")]
    private void EmitNotification(string eventName, object payload)
    {
        try
        {
            NotificationProduced?.Invoke(this, new RunnerNotificationEventArgs(eventName, payload));
        }
        catch
        {
            // Subscriber isolates its own logging.
        }
    }

    private async Task<DataFileLoadResult> LoadDataFileOrThrowAsync(string filePath, CancellationToken cancellationToken)
    {
        try
        {
            return await _dataFileReader.LoadAsync(filePath, cancellationToken).ConfigureAwait(false);
        }
        catch (FileNotFoundException ex)
        {
            throw new ApplicationErrorException(IpcErrorCodes.NotFound, ex.Message, innerException: ex);
        }
        catch (Exception ex) when (ex is FormatException or JsonException or InvalidDataException or ArgumentException)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, ex.Message, innerException: ex);
        }
    }

    private static List<RunnerStepDefinition> BuildSteps(StartRunParams command, WorkspaceSnapshot? workspace)
    {
        var steps = new List<RunnerStepDefinition>();

        if (command.Steps is { Count: > 0 })
        {
            for (int i = 0; i < command.Steps.Count; i++)
            {
                RunnerStepInputDto input = command.Steps[i]
                    ?? throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, $"Step at index {i} cannot be null.");

                RequestDefinition request = ResolveStepRequest(input, workspace, i);
                TransportProfile? transport = input.TransportOverride is null
                    ? null
                    : ContractMapper.ToDomain(input.TransportOverride);

                AssertionRule[] assertions = RunnerStepRuleParser.ParseAssertions(input.Assertions, i);
                ExtractionRule[] extractions = RunnerStepRuleParser.ParseExtractions(input.Extractions, i);

                steps.Add(new RunnerStepDefinition
                {
                    StepIndex = i,
                    Request = request,
                    TransportOverride = transport,
                    Assertions = assertions,
                    Extractions = extractions
                });
            }

            return steps;
        }

        if (command.RequestIds is { Count: > 0 })
        {
            if (workspace is null)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.WorkspaceNotOpen,
                    "A workspace must be open when starting a run by 'requestIds'.");
            }

            for (int i = 0; i < command.RequestIds.Count; i++)
            {
                string requestId = command.RequestIds[i];
                RequestDefinition request = RunnerStepRuleParser.FindRequestOrThrow(workspace, requestId);
                steps.Add(new RunnerStepDefinition
                {
                    StepIndex = i,
                    Request = request
                });
            }

            return steps;
        }

        throw new ApplicationErrorException(
            IpcErrorCodes.InvalidParams,
            "Either 'steps' or 'requestIds' must contain at least one request.");
    }

    private static RequestDefinition ResolveStepRequest(
        RunnerStepInputDto input,
        WorkspaceSnapshot? workspace,
        int stepIndex)
    {
        if (input.Request is not null)
        {
            return ContractMapper.ToDomain(input.Request);
        }

        if (!string.IsNullOrWhiteSpace(input.RequestId))
        {
            if (workspace is null)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.WorkspaceNotOpen,
                    $"Cannot resolve requestId '{input.RequestId}' at step {stepIndex} without an open workspace.");
            }

            return RunnerStepRuleParser.FindRequestOrThrow(workspace, input.RequestId);
        }

        throw new ApplicationErrorException(
            IpcErrorCodes.InvalidParams,
            $"Step {stepIndex} must specify either 'request' or 'requestId'.");
    }

    private static FailurePolicy ParseFailurePolicy(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return FailurePolicy.ContinueAll;
        }

        if (Enum.TryParse(raw.Trim(), ignoreCase: true, out FailurePolicy parsed) &&
            Enum.IsDefined(parsed))
        {
            return parsed;
        }

        throw new ApplicationErrorException(
            IpcErrorCodes.InvalidParams,
            $"Invalid failurePolicy '{raw}'. Supported values: continueAll, stopIterationOnFailure, stopRunOnFailure.");
    }

    private RunRecord GetRunRecordOrThrow(string runId)
    {
        if (!_runStore.TryGet(runId, out RunRecord? record) || record is null)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.NotFound,
                $"Run '{runId}' was not found or was evicted from history.");
        }

        return record;
    }

    private static RunnerStepOutcomeDto ToDto(StepExecutionOutcome outcome)
    {
        return new RunnerStepOutcomeDto
        {
            IterationIndex = outcome.IterationIndex,
            StepIndex = outcome.StepIndex,
            RequestId = outcome.RequestId,
            RequestName = outcome.RequestName,
            Method = outcome.Method,
            ResolvedUrl = outcome.ResolvedUrl,
            Status = outcome.Status switch
            {
                StepStatus.Passed => "passed",
                StepStatus.Failed => "failed",
                StepStatus.Skipped => "skipped",
                StepStatus.Canceled => "canceled",
                _ => "failed"
            },
            StatusCode = outcome.StatusCode,
            ReasonPhrase = outcome.ReasonPhrase,
            StartedAtUtc = outcome.StartedAtUtc,
            TimeToFirstByteMs = outcome.TimeToFirstByteMs,
            TotalDurationMs = outcome.TotalDurationMs,
            BodySizeBytes = outcome.BodySizeBytes,
            HeadersSizeBytes = outcome.HeadersSizeBytes,
            FailureKind = outcome.FailureKind,
            ErrorMessage = outcome.ErrorMessage,
            Assertions = outcome.Assertions
                .Select(a => new RunnerAssertionResultDto(
                    a.Label,
                    a.Kind.ToString(),
                    a.Passed,
                    a.Expected,
                    a.Actual,
                    a.ErrorMessage))
                .ToArray(),
            Extractions = outcome.Extractions
                .Select(e => new RunnerExtractionResultDto(
                    e.VariableKey,
                    e.JsonPath,
                    e.Succeeded,
                    e.IsSecret,
                    e.IsSecret && e.Succeeded ? RuntimeExtractor.SecretMask : e.ValuePreview,
                    e.ErrorMessage))
                .ToArray(),
            ResponseSnippet = outcome.ResponseSnippet,
            UnresolvedVariables = outcome.UnresolvedVariables
        };
    }

    private static RunnerSummaryDto ToDto(RunnerSummary summary)
    {
        return new RunnerSummaryDto
        {
            RunId = summary.RunId,
            Status = RunnerStepRuleParser.ToStatusName(summary.Status),
            StartedAtUtc = summary.StartedAtUtc,
            FinishedAtUtc = summary.FinishedAtUtc,
            TotalDurationMs = summary.TotalDurationMs,
            TotalIterations = summary.TotalIterations,
            CompletedIterations = summary.CompletedIterations,
            PassedIterations = summary.PassedIterations,
            FailedIterations = summary.FailedIterations,
            TotalSteps = summary.TotalSteps,
            CompletedSteps = summary.CompletedSteps,
            PassedSteps = summary.PassedSteps,
            FailedSteps = summary.FailedSteps,
            SkippedSteps = summary.SkippedSteps,
            CanceledSteps = summary.CanceledSteps,
            TotalAssertions = summary.TotalAssertions,
            PassedAssertions = summary.PassedAssertions,
            FailedAssertions = summary.FailedAssertions,
            MinStepDurationMs = summary.MinStepDurationMs,
            AvgStepDurationMs = summary.AvgStepDurationMs,
            P95StepDurationMs = summary.P95StepDurationMs,
            MaxStepDurationMs = summary.MaxStepDurationMs,
            ErrorMessage = summary.ErrorMessage
        };
    }

    private static string BuildJsonReport(
        string runId,
        string status,
        RunnerSummaryDto? summary,
        IReadOnlyList<RunnerStepOutcomeDto> outcomes,
        bool outcomesTruncated)
    {
        var report = new
        {
            runId,
            status,
            summary,
            outcomesTruncated,
            outcomes
        };

        return JsonSerializer.Serialize(report, ReportExportHelper.IndentedJsonOptions);
    }

    private static string BuildCsvReport(IReadOnlyList<RunnerStepOutcomeDto> outcomes)
    {
        var builder = new StringBuilder();
        builder.AppendLine("iterationIndex,stepIndex,requestId,requestName,method,resolvedUrl,status,statusCode,totalDurationMs,bodySizeBytes,passedAssertions,failedAssertions,errorMessage,extractions");

        foreach (RunnerStepOutcomeDto o in outcomes)
        {
            int passedAssertions = o.Assertions.Count(a => a.Passed);
            int failedAssertions = o.Assertions.Count - passedAssertions;
            string extractions = string.Join(
                "; ",
                o.Extractions.Select(e =>
                    e.Succeeded
                        ? $"{e.VariableKey}={(e.IsSecret ? RuntimeExtractor.SecretMask : e.ValuePreview)}"
                        : $"{e.VariableKey}=<error>"));

            builder.Append(o.IterationIndex.ToString(CultureInfo.InvariantCulture)).Append(',')
                .Append(o.StepIndex.ToString(CultureInfo.InvariantCulture)).Append(',')
                .Append(ReportExportHelper.EscapeCsv(o.RequestId)).Append(',')
                .Append(ReportExportHelper.EscapeCsv(o.RequestName)).Append(',')
                .Append(ReportExportHelper.EscapeCsv(o.Method)).Append(',')
                .Append(ReportExportHelper.EscapeCsv(o.ResolvedUrl)).Append(',')
                .Append(ReportExportHelper.EscapeCsv(o.Status)).Append(',')
                .Append(o.StatusCode?.ToString(CultureInfo.InvariantCulture) ?? string.Empty).Append(',')
                .Append(o.TotalDurationMs.ToString("0.###", CultureInfo.InvariantCulture)).Append(',')
                .Append(o.BodySizeBytes.ToString(CultureInfo.InvariantCulture)).Append(',')
                .Append(passedAssertions.ToString(CultureInfo.InvariantCulture)).Append(',')
                .Append(failedAssertions.ToString(CultureInfo.InvariantCulture)).Append(',')
                .Append(ReportExportHelper.EscapeCsv(o.ErrorMessage)).Append(',')
                .Append(ReportExportHelper.EscapeCsv(extractions))
                .AppendLine();
        }

        return builder.ToString();
    }

    private sealed class RunRecord(
        string runId,
        int totalIterations,
        int totalSteps,
        int maxRetainedOutcomes)
    {
        private readonly Lock _sync = new();
        private readonly DateTimeOffset _startedAtUtc = DateTimeOffset.UtcNow;
        private readonly long _startTimestamp = Stopwatch.GetTimestamp();
        private readonly List<RunnerEventItemDto> _pendingEvents = [];
        private readonly List<RunnerStepOutcomeDto> _outcomes = [];

        private string _status = "running";
        private RunnerSummaryDto? _summary;
        private int _completedSteps;
        private int _passedSteps;
        private int _failedSteps;
        private int _skippedSteps;
        private int _canceledSteps;
        private int _completedIterations;
        private bool _outcomesTruncated;

        public string RunId { get; } = runId;

        public bool EnqueueEvent(RunnerEventItemDto item, int maxBatchSize)
        {
            lock (_sync)
            {
                _pendingEvents.Add(item);
                return _pendingEvents.Count >= maxBatchSize;
            }
        }

        public bool RecordStepAndEnqueue(
            RunnerStepOutcomeDto outcome,
            RunnerEventItemDto item,
            int maxBatchSize)
        {
            lock (_sync)
            {
                _completedSteps++;
                switch (outcome.Status)
                {
                    case "passed":
                        _passedSteps++;
                        break;
                    case "failed":
                        _failedSteps++;
                        break;
                    case "skipped":
                        _skippedSteps++;
                        break;
                    case "canceled":
                        _canceledSteps++;
                        break;
                }

                if (_outcomes.Count < maxRetainedOutcomes)
                {
                    _outcomes.Add(outcome);
                }
                else
                {
                    _outcomesTruncated = true;
                }

                _pendingEvents.Add(item);
                return _pendingEvents.Count >= maxBatchSize;
            }
        }

        public bool RecordIterationAndEnqueue(RunnerEventItemDto item, int maxBatchSize)
        {
            lock (_sync)
            {
                _completedIterations++;
                _pendingEvents.Add(item);
                return _pendingEvents.Count >= maxBatchSize;
            }
        }

        public RunnerBatchEventDto? DrainBatch()
        {
            lock (_sync)
            {
                if (_pendingEvents.Count == 0)
                {
                    return null;
                }

                RunnerEventItemDto[] events = _pendingEvents.ToArray();
                _pendingEvents.Clear();
                return new RunnerBatchEventDto(RunId, events, BuildProgressUnlocked());
            }
        }

        public void MarkCompleted(string status, RunnerSummaryDto summary)
        {
            lock (_sync)
            {
                _status = status;
                _summary = summary;
            }
        }

        public RunnerSummaryDto BuildFallbackSummary(string status, string? error)
        {
            lock (_sync)
            {
                return new RunnerSummaryDto
                {
                    RunId = RunId,
                    Status = status,
                    StartedAtUtc = _startedAtUtc,
                    FinishedAtUtc = DateTimeOffset.UtcNow,
                    TotalDurationMs = Stopwatch.GetElapsedTime(_startTimestamp).TotalMilliseconds,
                    TotalIterations = totalIterations,
                    CompletedIterations = _completedIterations,
                    TotalSteps = totalSteps,
                    CompletedSteps = _completedSteps,
                    PassedSteps = _passedSteps,
                    FailedSteps = _failedSteps,
                    SkippedSteps = _skippedSteps,
                    CanceledSteps = _canceledSteps,
                    ErrorMessage = error
                };
            }
        }

        public GetRunSnapshotResultDto BuildSnapshot(int offset, int limit)
        {
            lock (_sync)
            {
                int total = _outcomes.Count;
                RunnerStepOutcomeDto[] page = offset >= total
                    ? []
                    : _outcomes.Skip(offset).Take(limit).ToArray();

                return new GetRunSnapshotResultDto
                {
                    RunId = RunId,
                    Status = _status,
                    Progress = BuildProgressUnlocked(),
                    Summary = _summary,
                    TotalOutcomes = total,
                    OutcomesTruncated = _outcomesTruncated,
                    Offset = offset,
                    Limit = limit,
                    Outcomes = page
                };
            }
        }

        public (string Status, RunnerSummaryDto? Summary, IReadOnlyList<RunnerStepOutcomeDto> Outcomes, bool Truncated) CaptureExportData()
        {
            lock (_sync)
            {
                return (_status, _summary, _outcomes.ToArray(), _outcomesTruncated);
            }
        }

        private RunnerProgressDto BuildProgressUnlocked()
        {
            return new RunnerProgressDto
            {
                CompletedSteps = _completedSteps,
                TotalSteps = totalSteps,
                PassedSteps = _passedSteps,
                FailedSteps = _failedSteps,
                SkippedSteps = _skippedSteps,
                CanceledSteps = _canceledSteps,
                CompletedIterations = _completedIterations,
                TotalIterations = totalIterations,
                ElapsedMs = Stopwatch.GetElapsedTime(_startTimestamp).TotalMilliseconds
            };
        }
    }
}

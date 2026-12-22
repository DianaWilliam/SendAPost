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
using Senda.Runner.Load;
using Senda.Runner.Models;

namespace Senda.Application.Services;

public sealed class LoadTestNotificationEventArgs(string eventName, object payload) : EventArgs
{
    public string EventName { get; } = eventName;
    public object Payload { get; } = payload;
}

public interface ILoadTestService : IDisposable
{
    event EventHandler<LoadTestNotificationEventArgs>? NotificationProduced;

    Task<StartLoadTestResultDto> StartAsync(
        StartLoadTestParams command,
        CancellationToken cancellationToken = default);

    CancelLoadTestResultDto Cancel(CancelLoadTestParams command);

    void CancelActiveTest();

    GetLoadTestSnapshotResultDto GetSnapshot(GetLoadTestSnapshotParams query);

    Task<ExportLoadReportResultDto> ExportReportAsync(
        ExportLoadReportParams command,
        CancellationToken cancellationToken = default);

    Task<SaveLoadScenarioResultDto> SaveScenarioAsync(
        SaveLoadScenarioParams command,
        CancellationToken cancellationToken = default);

    Task<DeleteLoadScenarioResultDto> DeleteScenarioAsync(
        DeleteLoadScenarioParams command,
        CancellationToken cancellationToken = default);

    Task<GetLoadHistoryResultDto> GetHistoryAsync(CancellationToken cancellationToken = default);

    Task<DeleteLoadHistoryEntryResultDto> DeleteHistoryEntryAsync(
        DeleteLoadHistoryEntryParams command,
        CancellationToken cancellationToken = default);

    Task<ClearLoadHistoryResultDto> ClearHistoryAsync(CancellationToken cancellationToken = default);
}

public sealed class LoadTestService : ILoadTestService
{
    private const int DefaultMaxRetainedRuns = 3;
    private const string LoadTestTrackerPrefix = "loadtest:";

    private readonly IWorkspaceSession _session;
    private readonly IWorkspaceRepository _workspaceRepository;
    private readonly ILoadHistoryStore _historyStore;
    private readonly ILoadTestEngine _engine;
    private readonly IDataFileReader _dataFileReader;
    private readonly IExecutionTracker _executionTracker;
    private readonly IExecutionGate _executionGate;
    private readonly INativeDialogService _dialogService;
    private readonly Lock _sync = new();
    private readonly CancellationTokenSource _disposeCts = new();
    private readonly BoundedRunStore<LoadRunRecord> _runStore;

    private LoadRunRecord? _activeRun;
    private int _disposed;

    public LoadTestService(
        IWorkspaceSession session,
        IWorkspaceRepository workspaceRepository,
        ILoadHistoryStore historyStore,
        ILoadTestEngine engine,
        IDataFileReader dataFileReader,
        IExecutionTracker executionTracker,
        IExecutionGate executionGate,
        INativeDialogService dialogService,
        int maxRetainedRuns = DefaultMaxRetainedRuns)
    {
        ArgumentNullException.ThrowIfNull(session);
        ArgumentNullException.ThrowIfNull(workspaceRepository);
        ArgumentNullException.ThrowIfNull(historyStore);
        ArgumentNullException.ThrowIfNull(engine);
        ArgumentNullException.ThrowIfNull(dataFileReader);
        ArgumentNullException.ThrowIfNull(executionTracker);
        ArgumentNullException.ThrowIfNull(executionGate);
        ArgumentNullException.ThrowIfNull(dialogService);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxRetainedRuns, 1);

        _session = session;
        _workspaceRepository = workspaceRepository;
        _historyStore = historyStore;
        _engine = engine;
        _dataFileReader = dataFileReader;
        _executionTracker = executionTracker;
        _executionGate = executionGate;
        _dialogService = dialogService;
        _runStore = new BoundedRunStore<LoadRunRecord>(maxRetainedRuns);
    }

    public event EventHandler<LoadTestNotificationEventArgs>? NotificationProduced;

    public async Task<StartLoadTestResultDto> StartAsync(
        StartLoadTestParams command,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentNullException.ThrowIfNull(command);

        LoadProfileDefinition profile = ContractMapper.ToDomain(command.Profile ?? new LoadProfileDto());
        ValidateProfile(profile);

        if (command.ThinkTimeMs is < 0 or > LoadProfileDefinition.MaxThinkTimeMs)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Parameter 'thinkTimeMs' must be between 0 and {LoadProfileDefinition.MaxThinkTimeMs}.");
        }

        if (command.IterationDelayMs is < 0 or > LoadProfileDefinition.MaxThinkTimeMs)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Parameter 'iterationDelayMs' must be between 0 and {LoadProfileDefinition.MaxThinkTimeMs}.");
        }

        DataDistributionMode distribution = ContractMapper.ParseDataDistribution(command.DataDistribution);
        LoadThresholdDefinition[] thresholds = command.Thresholds?
            .Select(ContractMapper.ToDomain)
            .ToArray() ?? [];

        WorkspaceScopeSnapshot scopeSnapshot = _session.CaptureScopeSnapshot(command.EnvironmentId);
        if (scopeSnapshot.Workspace is null)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.WorkspaceNotOpen,
                "A workspace must be open to start a load test.");
        }

        List<RunnerStepDefinition> steps = BuildSteps(command.Steps, scopeSnapshot.Workspace);

        IReadOnlyList<DataFileRow>? dataRows = null;
        if (!string.IsNullOrWhiteSpace(command.DataFilePath))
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

        string runId = Guid.NewGuid().ToString("N");
        string trackerKey = LoadTestTrackerPrefix + runId;
        string scenarioName = string.IsNullOrWhiteSpace(command.ScenarioName)
            ? "Ad-hoc Load Test"
            : command.ScenarioName.Trim();
        int totalDurationSeconds = profile.ComputeTotalDurationSeconds();
        int peakVus = profile.ComputePeakVus();
        string workspaceRoot = scopeSnapshot.Workspace.RootPath;

        var plan = new LoadTestPlan
        {
            RunId = runId,
            ScenarioName = scenarioName,
            Profile = profile,
            Steps = steps,
            BaseScopeChain = scopeSnapshot.ScopeChain,
            InitialRuntimeVariables = scopeSnapshot.RuntimeVariables,
            DataRows = dataRows,
            DataDistribution = distribution,
            DefaultTransport = scopeSnapshot.Workspace.Config.DefaultTransport ?? TransportProfile.Default,
            ThinkTimeMs = command.ThinkTimeMs,
            IterationDelayMs = command.IterationDelayMs,
            CookiesPerVu = command.CookiesPerVu,
            IncludeSessionRuntime = command.IncludeSessionRuntime,
            Thresholds = thresholds,
            RequestTransform = request => WorkspaceMultipartPathResolver.Resolve(request, workspaceRoot)
        };

        var record = new LoadRunRecord(
            runId,
            command.ScenarioId,
            scenarioName,
            profile,
            workspaceRoot,
            totalDurationSeconds);

        CancellationTokenSource runCts;
        lock (_sync)
        {
            ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);

            if (_activeRun is not null)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.Conflict,
                    "A load test is already in progress.");
            }

            if (!_executionGate.TryAcquire("load-test", runId, out string? activeOwner))
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.Conflict,
                    $"Cannot start load test while a {activeOwner ?? "background execution"} is in progress.");
            }

            try
            {
                runCts = _executionTracker.Register(trackerKey, _disposeCts.Token);
            }
            catch
            {
                _executionGate.Release(runId);
                throw;
            }

            _activeRun = record;
            _runStore.Add(runId, record, activeRunId: runId);
        }

        _ = Task.Run(() => ExecuteAndStreamAsync(record, plan, trackerKey, runCts), CancellationToken.None);
        return new StartLoadTestResultDto(runId, totalDurationSeconds, peakVus);
    }

    public CancelLoadTestResultDto Cancel(CancelLoadTestParams command)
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
            return new CancelLoadTestResultDto(false);
        }

        bool canceled = _executionTracker.TryCancel(LoadTestTrackerPrefix + runId);
        return new CancelLoadTestResultDto(canceled);
    }

    public void CancelActiveTest()
    {
        string? activeRunId;
        lock (_sync)
        {
            activeRunId = _activeRun?.RunId;
        }

        if (!string.IsNullOrWhiteSpace(activeRunId))
        {
            _executionTracker.TryCancel(LoadTestTrackerPrefix + activeRunId);
        }
    }

    public GetLoadTestSnapshotResultDto GetSnapshot(GetLoadTestSnapshotParams query)
    {
        ArgumentNullException.ThrowIfNull(query);

        if (string.IsNullOrWhiteSpace(query.RunId))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'runId' is required.");
        }

        LoadRunRecord record = GetRunRecordOrThrow(query.RunId.Trim());
        return record.BuildSnapshot();
    }

    public async Task<ExportLoadReportResultDto> ExportReportAsync(
        ExportLoadReportParams command,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentNullException.ThrowIfNull(command);

        if (string.IsNullOrWhiteSpace(command.RunId))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'runId' is required.");
        }

        string format = ReportExportHelper.NormalizeExportFormat(command.Format);
        LoadRunRecord record = GetRunRecordOrThrow(command.RunId.Trim());
        (string status, LoadTestSummaryDto? summary) = record.CaptureExportData();

        if (string.Equals(status, "running", StringComparison.Ordinal) || summary is null)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.Conflict,
                "Cannot export report while the load test is still in progress.");
        }

        string defaultFileName = $"senda-load-{record.RunId[..Math.Min(8, record.RunId.Length)]}.{format}";
        string? outputPath = await ReportExportHelper
            .ResolveOutputPathAsync(
                _dialogService,
                command.OutputPath,
                format,
                defaultFileName,
                _session.CurrentWorkspace?.RootPath,
                "Export Load Test Report",
                cancellationToken)
            .ConfigureAwait(false);

        if (outputPath is null)
        {
            return new ExportLoadReportResultDto(false, null, format);
        }

        string content = string.Equals(format, "csv", StringComparison.Ordinal)
            ? BuildCsvReport(summary)
            : BuildJsonReport(record, summary);

        string fullPath = await ReportExportHelper
            .WriteReportAsync(outputPath, content, cancellationToken)
            .ConfigureAwait(false);

        return new ExportLoadReportResultDto(true, fullPath, format);
    }

    public async Task<SaveLoadScenarioResultDto> SaveScenarioAsync(
        SaveLoadScenarioParams command,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentNullException.ThrowIfNull(command);

        WorkspaceSnapshot workspace = RequireOpenWorkspace();
        LoadScenarioDefinition scenario = ContractMapper.ToDomain(command.Scenario);
        ValidateProfile(scenario.Profile);

        string relativePath = await _workspaceRepository
            .SaveLoadScenarioAsync(workspace.RootPath, scenario, command.ExistingRelativePath, cancellationToken)
            .ConfigureAwait(false);

        await _session.ReloadCurrentWorkspaceAsync(cancellationToken).ConfigureAwait(false);
        return new SaveLoadScenarioResultDto(relativePath, ContractMapper.ToDto(scenario));
    }

    public async Task<DeleteLoadScenarioResultDto> DeleteScenarioAsync(
        DeleteLoadScenarioParams command,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentNullException.ThrowIfNull(command);

        if (string.IsNullOrWhiteSpace(command.RelativePath))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'relativePath' is required.");
        }

        WorkspaceSnapshot workspace = RequireOpenWorkspace();
        await _workspaceRepository
            .DeleteLoadScenarioAsync(workspace.RootPath, command.RelativePath.Trim(), cancellationToken)
            .ConfigureAwait(false);

        await _session.ReloadCurrentWorkspaceAsync(cancellationToken).ConfigureAwait(false);
        return new DeleteLoadScenarioResultDto(true);
    }

    public async Task<GetLoadHistoryResultDto> GetHistoryAsync(CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        WorkspaceSnapshot? workspace = _session.CurrentWorkspace;
        if (workspace is null)
        {
            return new GetLoadHistoryResultDto([]);
        }

        IReadOnlyList<LoadHistoryEntry> entries = await _historyStore
            .LoadAsync(workspace.RootPath, cancellationToken)
            .ConfigureAwait(false);

        return new GetLoadHistoryResultDto(entries.Select(ToDto).ToArray());
    }

    public async Task<DeleteLoadHistoryEntryResultDto> DeleteHistoryEntryAsync(
        DeleteLoadHistoryEntryParams command,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentNullException.ThrowIfNull(command);

        if (string.IsNullOrWhiteSpace(command.EntryId))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'entryId' is required.");
        }

        WorkspaceSnapshot workspace = RequireOpenWorkspace();
        bool deleted = await _historyStore
            .DeleteAsync(workspace.RootPath, command.EntryId, cancellationToken)
            .ConfigureAwait(false);

        return new DeleteLoadHistoryEntryResultDto(deleted);
    }

    public async Task<ClearLoadHistoryResultDto> ClearHistoryAsync(CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        WorkspaceSnapshot workspace = RequireOpenWorkspace();
        await _historyStore.ClearAsync(workspace.RootPath, cancellationToken).ConfigureAwait(false);
        return new ClearLoadHistoryResultDto(true);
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

        CancelActiveTest();
        _disposeCts.Dispose();
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Background load test orchestration must always release the active slot and emit loadTest.completed.")]
    private async Task ExecuteAndStreamAsync(
        LoadRunRecord record,
        LoadTestPlan plan,
        string trackerKey,
        CancellationTokenSource runCts)
    {
        LoadTestSummaryDto? terminalSummary = null;
        string terminalStatus = "failed";
        string? terminalError = null;
        LoadHistoryEntryDto? historyEntryDto = null;

        try
        {
            await foreach (LoadTestEvent loadEvent in _engine.RunAsync(plan, runCts.Token).ConfigureAwait(false))
            {
                switch (loadEvent)
                {
                    case LoadTestTickEvent tick:
                        {
                            LoadTestTickEventDto dto = ToDto(tick);
                            record.RecordTick(dto);
                            EmitNotification(IpcEventNames.LoadTestTick, dto);
                            break;
                        }

                    case LoadTestCompletedEvent completed:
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
            terminalSummary ??= record.BuildFallbackSummary(terminalStatus, terminalError);
            record.MarkCompleted(terminalStatus, terminalSummary);

            if (terminalSummary.TotalRequests > 0 && !string.IsNullOrWhiteSpace(record.WorkspaceRootPath))
            {
                try
                {
                    int maxHistoryEntries = _session.GlobalConfig.Settings.LoadTest.MaxHistoryEntries;
                    LoadHistoryEntry entry = BuildHistoryEntry(record, terminalSummary);
                    await _historyStore.AppendAsync(record.WorkspaceRootPath, entry, maxHistoryEntries, CancellationToken.None)
                        .ConfigureAwait(false);
                    historyEntryDto = ToDto(entry);
                }
                catch
                {
                    // History persistence must not break run completion.
                }
            }

            lock (_sync)
            {
                if (ReferenceEquals(_activeRun, record))
                {
                    _activeRun = null;
                }
            }

            _executionTracker.Complete(trackerKey, runCts);
            _executionGate.Release(record.RunId);

            EmitNotification(
                IpcEventNames.LoadTestCompleted,
                new LoadTestCompletedEventDto(record.RunId, terminalStatus, terminalSummary, historyEntryDto, terminalError));
        }
    }

    private WorkspaceSnapshot RequireOpenWorkspace()
    {
        WorkspaceSnapshot? workspace = _session.CurrentWorkspace;
        if (workspace is null)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.WorkspaceNotOpen,
                "A workspace must be open for this operation.");
        }

        return workspace;
    }

    private LoadRunRecord GetRunRecordOrThrow(string runId)
    {
        if (_runStore.TryGet(runId, out LoadRunRecord? record) && record is not null)
        {
            return record;
        }

        throw new ApplicationErrorException(IpcErrorCodes.NotFound, $"Load test run '{runId}' was not found.");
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

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Event subscribers must not break load test completion or slot cleanup.")]
    private void EmitNotification(string eventName, object payload)
    {
        try
        {
            NotificationProduced?.Invoke(this, new LoadTestNotificationEventArgs(eventName, payload));
        }
        catch
        {
        }
    }

    private static void ValidateProfile(LoadProfileDefinition profile)
    {
        switch (profile.Kind)
        {
            case LoadProfileKind.FixedVus:
                if (profile.Vus is < LoadProfileDefinition.MinVus or > LoadProfileDefinition.MaxVus)
                {
                    throw new ApplicationErrorException(
                        IpcErrorCodes.InvalidParams,
                        $"Parameter 'profile.vus' must be between {LoadProfileDefinition.MinVus} and {LoadProfileDefinition.MaxVus}.");
                }

                if (profile.DurationSeconds is < LoadProfileDefinition.MinDurationSeconds or > LoadProfileDefinition.MaxDurationSeconds)
                {
                    throw new ApplicationErrorException(
                        IpcErrorCodes.InvalidParams,
                        $"Parameter 'profile.durationSeconds' must be between {LoadProfileDefinition.MinDurationSeconds} and {LoadProfileDefinition.MaxDurationSeconds}.");
                }

                break;

            case LoadProfileKind.RampUp:
                if (profile.StartVus is < LoadProfileDefinition.MinVus or > LoadProfileDefinition.MaxVus ||
                    profile.Vus is < LoadProfileDefinition.MinVus or > LoadProfileDefinition.MaxVus)
                {
                    throw new ApplicationErrorException(
                        IpcErrorCodes.InvalidParams,
                        $"Parameters 'profile.startVus' and 'profile.vus' must be between {LoadProfileDefinition.MinVus} and {LoadProfileDefinition.MaxVus}.");
                }

                if (profile.RampUpSeconds < 0 || profile.HoldSeconds < 0)
                {
                    throw new ApplicationErrorException(
                        IpcErrorCodes.InvalidParams,
                        "Parameters 'profile.rampUpSeconds' and 'profile.holdSeconds' cannot be negative.");
                }

                int rampTotal = profile.RampUpSeconds + profile.HoldSeconds;
                if (rampTotal is < LoadProfileDefinition.MinDurationSeconds or > LoadProfileDefinition.MaxDurationSeconds)
                {
                    throw new ApplicationErrorException(
                        IpcErrorCodes.InvalidParams,
                        $"Total ramp-up duration must be between {LoadProfileDefinition.MinDurationSeconds} and {LoadProfileDefinition.MaxDurationSeconds} seconds.");
                }

                break;

            case LoadProfileKind.Stages:
                if (profile.Stages.Count == 0 || profile.Stages.Count > LoadProfileDefinition.MaxStages)
                {
                    throw new ApplicationErrorException(
                        IpcErrorCodes.InvalidParams,
                        $"Parameter 'profile.stages' must contain between 1 and {LoadProfileDefinition.MaxStages} stages.");
                }

                int totalStageSec = 0;
                bool hasPositiveVu = false;
                for (int i = 0; i < profile.Stages.Count; i++)
                {
                    LoadStageDefinition stage = profile.Stages[i];
                    if (stage.DurationSeconds < 1)
                    {
                        throw new ApplicationErrorException(
                            IpcErrorCodes.InvalidParams,
                            $"Stage {i + 1} duration must be at least 1 second.");
                    }

                    if (stage.TargetVus < 0 || stage.TargetVus > LoadProfileDefinition.MaxVus)
                    {
                        throw new ApplicationErrorException(
                            IpcErrorCodes.InvalidParams,
                            $"Stage {i + 1} targetVus must be between 0 and {LoadProfileDefinition.MaxVus}.");
                    }

                    totalStageSec += stage.DurationSeconds;
                    if (stage.TargetVus > 0)
                    {
                        hasPositiveVu = true;
                    }
                }

                if (!hasPositiveVu)
                {
                    throw new ApplicationErrorException(
                        IpcErrorCodes.InvalidParams,
                        "At least one stage must target 1 or more VUs.");
                }

                if (totalStageSec > LoadProfileDefinition.MaxDurationSeconds)
                {
                    throw new ApplicationErrorException(
                        IpcErrorCodes.InvalidParams,
                        $"Total stages duration cannot exceed {LoadProfileDefinition.MaxDurationSeconds} seconds.");
                }

                break;

            case LoadProfileKind.TargetRps:
                if (profile.TargetRps is < LoadProfileDefinition.MinTargetRps or > LoadProfileDefinition.MaxTargetRps)
                {
                    throw new ApplicationErrorException(
                        IpcErrorCodes.InvalidParams,
                        $"Parameter 'profile.targetRps' must be between {LoadProfileDefinition.MinTargetRps} and {LoadProfileDefinition.MaxTargetRps}.");
                }

                if (profile.MaxVusLimit is < LoadProfileDefinition.MinVus or > LoadProfileDefinition.MaxVus)
                {
                    throw new ApplicationErrorException(
                        IpcErrorCodes.InvalidParams,
                        $"Parameter 'profile.maxVusLimit' must be between {LoadProfileDefinition.MinVus} and {LoadProfileDefinition.MaxVus}.");
                }

                if (profile.DurationSeconds is < LoadProfileDefinition.MinDurationSeconds or > LoadProfileDefinition.MaxDurationSeconds)
                {
                    throw new ApplicationErrorException(
                        IpcErrorCodes.InvalidParams,
                        $"Parameter 'profile.durationSeconds' must be between {LoadProfileDefinition.MinDurationSeconds} and {LoadProfileDefinition.MaxDurationSeconds}.");
                }

                break;

            default:
                throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, $"Unsupported load profile kind '{profile.Kind}'.");
        }
    }

    private static List<RunnerStepDefinition> BuildSteps(IReadOnlyList<LoadScenarioStepDto>? stepDtos, WorkspaceSnapshot workspace)
    {
        if (stepDtos is null || stepDtos.Count == 0)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                "Parameter 'steps' must contain at least one request.");
        }

        var steps = new List<RunnerStepDefinition>(stepDtos.Count);
        for (int i = 0; i < stepDtos.Count; i++)
        {
            LoadScenarioStepDto dto = stepDtos[i]
                ?? throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, $"Step at index {i} cannot be null.");

            if (string.IsNullOrWhiteSpace(dto.RequestId))
            {
                throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, $"Step {i} is missing 'requestId'.");
            }

            RequestDefinition request = RunnerStepRuleParser.FindRequestOrThrow(workspace, dto.RequestId);

            TransportProfile? transport = dto.TransportOverride is null
                ? null
                : ContractMapper.ToDomain(dto.TransportOverride);
            AssertionRule[] assertions = RunnerStepRuleParser.ParseAssertions(dto.Assertions, i);
            ExtractionRule[] extractions = RunnerStepRuleParser.ParseExtractions(dto.Extractions, i);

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

    private static string BuildJsonReport(LoadRunRecord record, LoadTestSummaryDto summary)
    {
        var payload = new
        {
            record.RunId,
            record.ScenarioId,
            record.ScenarioName,
            Profile = BuildProfileSummary(record.Profile),
            Summary = summary
        };

        return JsonSerializer.Serialize(payload, ReportExportHelper.IndentedJsonOptions);
    }

    private static string BuildCsvReport(LoadTestSummaryDto summary)
    {
        var sb = new StringBuilder();
        sb.AppendLine("elapsedSeconds,timestampUtc,activeVus,targetVus,requestsPerSec,errorsPerSec,p50Ms,p95Ms,p99Ms,avgMs,bytesPerSec,droppedPerSec");
        foreach (LoadTimeSeriesPointDto point in summary.TimeSeries)
        {
            sb.Append(CultureInfo.InvariantCulture, $"{point.ElapsedSeconds},{point.TimestampUtc:O},{point.ActiveVus},{point.TargetVus},{point.RequestsPerSec:0.##},{point.ErrorsPerSec:0.##},{point.LatencyP50Ms:0.##},{point.LatencyP95Ms:0.##},{point.LatencyP99Ms:0.##},{point.LatencyAvgMs:0.##},{point.BytesPerSec:0.##},{point.DroppedIterationsPerSec:0.##}");
            sb.AppendLine();
        }

        sb.AppendLine();
        sb.AppendLine("stepIndex,method,requestName,totalRequests,failedRequests,errorRatePct,avgRps,minMs,avgMs,p50Ms,p90Ms,p95Ms,p99Ms,maxMs");
        foreach (LoadStepMetricsDto step in summary.Steps)
        {
            sb.Append(CultureInfo.InvariantCulture, $"{step.StepIndex},{ReportExportHelper.EscapeCsv(step.Method)},{ReportExportHelper.EscapeCsv(step.RequestName)},{step.TotalRequests},{step.FailedRequests},{step.ErrorRatePct:0.##},{step.AvgRps:0.##},{step.MinMs:0.##},{step.AvgMs:0.##},{step.P50Ms:0.##},{step.P90Ms:0.##},{step.P95Ms:0.##},{step.P99Ms:0.##},{step.MaxMs:0.##}");
            sb.AppendLine();
        }

        return sb.ToString();
    }

    private static string BuildProfileSummary(LoadProfileDefinition profile)
    {
        return profile.Kind switch
        {
            LoadProfileKind.FixedVus => $"{profile.Vus} VUs / {profile.DurationSeconds}s",
            LoadProfileKind.RampUp => $"{profile.StartVus}→{profile.Vus} VUs ({profile.RampUpSeconds}s + {profile.HoldSeconds}s)",
            LoadProfileKind.Stages => $"{profile.Stages.Count} stages / {profile.ComputeTotalDurationSeconds()}s (peak {profile.ComputePeakVus()} VUs)",
            LoadProfileKind.TargetRps => $"{profile.TargetRps} RPS / {profile.DurationSeconds}s (max {profile.MaxVusLimit} VUs)",
            _ => profile.Kind.ToString()
        };
    }

    private static LoadHistoryEntry BuildHistoryEntry(LoadRunRecord record, LoadTestSummaryDto summary)
    {
        int passedThresholds = summary.Thresholds.Count(static t => t.Passed);
        return new LoadHistoryEntry
        {
            Id = Guid.NewGuid().ToString("N"),
            RunId = record.RunId,
            ScenarioId = record.ScenarioId,
            ScenarioName = record.ScenarioName,
            ProfileKind = ContractMapper.ToCamelEnum(record.Profile.Kind),
            ProfileSummary = BuildProfileSummary(record.Profile),
            Status = summary.Status,
            StartedAtUtc = summary.StartedAtUtc,
            FinishedAtUtc = summary.FinishedAtUtc,
            DurationSeconds = summary.TotalDurationMs / 1000.0,
            PeakVus = summary.PeakVus,
            TotalRequests = summary.TotalRequests,
            TotalIterations = summary.TotalIterations,
            DroppedIterations = summary.DroppedIterations,
            FailedRequests = summary.FailedRequests,
            ErrorRatePct = summary.ErrorRatePct,
            AvgRps = summary.AvgRps,
            PeakRps = summary.PeakRps,
            MinMs = summary.MinMs,
            AvgMs = summary.AvgMs,
            P50Ms = summary.P50Ms,
            P90Ms = summary.P90Ms,
            P95Ms = summary.P95Ms,
            P99Ms = summary.P99Ms,
            MaxMs = summary.MaxMs,
            AvgTtfbMs = summary.AvgTtfbMs,
            ThroughputBytesPerSec = summary.ThroughputBytesPerSec,
            ThresholdsPassed = summary.AllThresholdsPassed,
            PassedThresholds = passedThresholds,
            TotalThresholds = summary.Thresholds.Count,
            Steps = summary.Steps
                .Select(static s => new LoadHistoryStepSummary(
                    s.StepIndex,
                    s.RequestId,
                    s.RequestName,
                    s.Method,
                    s.TotalRequests,
                    s.FailedRequests,
                    s.AvgMs,
                    s.P50Ms,
                    s.P95Ms,
                    s.P99Ms))
                .ToArray()
        };
    }

    private static LoadTimeSeriesPointDto ToDto(LoadTimeSeriesPoint point) => new()
    {
        ElapsedSeconds = point.ElapsedSeconds,
        TimestampUtc = point.TimestampUtc,
        ActiveVus = point.ActiveVus,
        TargetVus = point.TargetVus,
        RequestsPerSec = point.RequestsPerSec,
        ErrorsPerSec = point.ErrorsPerSec,
        BytesPerSec = point.BytesPerSec,
        LatencyP50Ms = point.LatencyP50Ms,
        LatencyP95Ms = point.LatencyP95Ms,
        LatencyP99Ms = point.LatencyP99Ms,
        LatencyAvgMs = point.LatencyAvgMs,
        DroppedIterationsPerSec = point.DroppedIterationsPerSec
    };

    private static LoadStepMetricsDto ToDto(LoadStepMetrics step) => new()
    {
        StepIndex = step.StepIndex,
        RequestId = step.RequestId,
        RequestName = step.RequestName,
        Method = step.Method,
        TotalRequests = step.TotalRequests,
        PassedRequests = step.PassedRequests,
        FailedRequests = step.FailedRequests,
        ErrorRatePct = step.ErrorRatePct,
        AvgRps = step.AvgRps,
        MinMs = step.MinMs,
        AvgMs = step.AvgMs,
        P50Ms = step.P50Ms,
        P90Ms = step.P90Ms,
        P95Ms = step.P95Ms,
        P99Ms = step.P99Ms,
        MaxMs = step.MaxMs,
        AvgTtfbMs = step.AvgTtfbMs,
        TotalBytes = step.TotalBytes,
        StatusCodes = step.StatusCodes.ToDictionary(static kv => kv.Key.ToString(CultureInfo.InvariantCulture), static kv => kv.Value)
    };

    private static LoadErrorSampleDto ToDto(LoadErrorSample sample) => new(
        sample.TimestampUtc,
        sample.StepIndex,
        sample.RequestName,
        sample.StatusCode,
        sample.FailureKind,
        sample.Message,
        sample.ResolvedUrl);

    private static LoadThresholdResultDto ToDto(LoadThresholdResult result) => new(
        result.ThresholdId,
        result.Label,
        ContractMapper.ToCamelEnum(result.Metric),
        ContractMapper.ToCamelEnum(result.Operator),
        result.Threshold,
        result.ActualValue,
        result.StepIndex,
        result.Passed);

    private static LoadTestTickEventDto ToDto(LoadTestTickEvent tick) => new()
    {
        RunId = tick.RunId,
        TimestampUtc = tick.TimestampUtc,
        ElapsedSeconds = tick.ElapsedSeconds,
        TotalDurationSeconds = tick.TotalDurationSeconds,
        ActiveVus = tick.ActiveVus,
        TargetVus = tick.TargetVus,
        LatestPoint = ToDto(tick.LatestPoint),
        LiveSnapshot = new LoadTestLiveSnapshotDto
        {
            TotalRequests = tick.LiveSnapshot.TotalRequests,
            TotalIterations = tick.LiveSnapshot.TotalIterations,
            DroppedIterations = tick.LiveSnapshot.DroppedIterations,
            PassedRequests = tick.LiveSnapshot.PassedRequests,
            FailedRequests = tick.LiveSnapshot.FailedRequests,
            ErrorRatePct = tick.LiveSnapshot.ErrorRatePct,
            TotalAssertions = tick.LiveSnapshot.TotalAssertions,
            PassedAssertions = tick.LiveSnapshot.PassedAssertions,
            FailedAssertions = tick.LiveSnapshot.FailedAssertions,
            ChecksPassRatePct = tick.LiveSnapshot.ChecksPassRatePct,
            AvgRps = tick.LiveSnapshot.AvgRps,
            PeakRps = tick.LiveSnapshot.PeakRps,
            TotalBytesReceived = tick.LiveSnapshot.TotalBytesReceived,
            ThroughputBytesPerSec = tick.LiveSnapshot.ThroughputBytesPerSec,
            MinMs = tick.LiveSnapshot.MinMs,
            AvgMs = tick.LiveSnapshot.AvgMs,
            P50Ms = tick.LiveSnapshot.P50Ms,
            P90Ms = tick.LiveSnapshot.P90Ms,
            P95Ms = tick.LiveSnapshot.P95Ms,
            P99Ms = tick.LiveSnapshot.P99Ms,
            MaxMs = tick.LiveSnapshot.MaxMs,
            AvgTtfbMs = tick.LiveSnapshot.AvgTtfbMs,
            PeakVus = tick.LiveSnapshot.PeakVus,
            StatusCodes = tick.LiveSnapshot.StatusCodes.ToDictionary(static kv => kv.Key.ToString(CultureInfo.InvariantCulture), static kv => kv.Value),
            Steps = tick.LiveSnapshot.Steps.Select(ToDto).ToArray(),
            Thresholds = tick.LiveSnapshot.Thresholds.Select(ToDto).ToArray(),
            RecentErrors = tick.LiveSnapshot.RecentErrors.Select(ToDto).ToArray()
        }
    };

    private static LoadTestSummaryDto ToDto(LoadTestSummary summary) => new()
    {
        RunId = summary.RunId,
        Status = RunnerStepRuleParser.ToStatusName(summary.Status),
        StartedAtUtc = summary.StartedAtUtc,
        FinishedAtUtc = summary.FinishedAtUtc,
        TotalDurationMs = summary.TotalDurationMs,
        PeakVus = summary.PeakVus,
        TotalIterations = summary.TotalIterations,
        DroppedIterations = summary.DroppedIterations,
        TotalRequests = summary.TotalRequests,
        PassedRequests = summary.PassedRequests,
        FailedRequests = summary.FailedRequests,
        ErrorRatePct = summary.ErrorRatePct,
        TotalAssertions = summary.TotalAssertions,
        PassedAssertions = summary.PassedAssertions,
        FailedAssertions = summary.FailedAssertions,
        ChecksPassRatePct = summary.ChecksPassRatePct,
        AvgRps = summary.AvgRps,
        PeakRps = summary.PeakRps,
        TotalBytesReceived = summary.TotalBytesReceived,
        ThroughputBytesPerSec = summary.ThroughputBytesPerSec,
        MinMs = summary.MinMs,
        AvgMs = summary.AvgMs,
        P50Ms = summary.P50Ms,
        P90Ms = summary.P90Ms,
        P95Ms = summary.P95Ms,
        P99Ms = summary.P99Ms,
        MaxMs = summary.MaxMs,
        AvgTtfbMs = summary.AvgTtfbMs,
        StatusCodes = summary.StatusCodes.ToDictionary(static kv => kv.Key.ToString(CultureInfo.InvariantCulture), static kv => kv.Value),
        Steps = summary.Steps.Select(ToDto).ToArray(),
        Thresholds = summary.Thresholds.Select(ToDto).ToArray(),
        AllThresholdsPassed = summary.AllThresholdsPassed,
        TimeSeries = summary.TimeSeries.Select(ToDto).ToArray(),
        RecentErrors = summary.RecentErrors.Select(ToDto).ToArray(),
        ErrorMessage = summary.ErrorMessage
    };

    private static LoadHistoryEntryDto ToDto(LoadHistoryEntry entry) => new()
    {
        Id = entry.Id,
        RunId = entry.RunId,
        ScenarioId = entry.ScenarioId,
        ScenarioName = entry.ScenarioName,
        ProfileKind = entry.ProfileKind,
        ProfileSummary = entry.ProfileSummary,
        Status = entry.Status,
        StartedAtUtc = entry.StartedAtUtc,
        FinishedAtUtc = entry.FinishedAtUtc,
        DurationSeconds = entry.DurationSeconds,
        PeakVus = entry.PeakVus,
        TotalRequests = entry.TotalRequests,
        TotalIterations = entry.TotalIterations,
        DroppedIterations = entry.DroppedIterations,
        FailedRequests = entry.FailedRequests,
        ErrorRatePct = entry.ErrorRatePct,
        AvgRps = entry.AvgRps,
        PeakRps = entry.PeakRps,
        MinMs = entry.MinMs,
        AvgMs = entry.AvgMs,
        P50Ms = entry.P50Ms,
        P90Ms = entry.P90Ms,
        P95Ms = entry.P95Ms,
        P99Ms = entry.P99Ms,
        MaxMs = entry.MaxMs,
        AvgTtfbMs = entry.AvgTtfbMs,
        ThroughputBytesPerSec = entry.ThroughputBytesPerSec,
        ThresholdsPassed = entry.ThresholdsPassed,
        PassedThresholds = entry.PassedThresholds,
        TotalThresholds = entry.TotalThresholds,
        Steps = entry.Steps
            .Select(static s => new LoadHistoryStepSummaryDto(
                s.StepIndex,
                s.RequestId,
                s.RequestName,
                s.Method,
                s.TotalRequests,
                s.FailedRequests,
                s.AvgMs,
                s.P50Ms,
                s.P95Ms,
                s.P99Ms))
            .ToArray()
    };

    private sealed class LoadRunRecord(
        string runId,
        string? scenarioId,
        string scenarioName,
        LoadProfileDefinition profile,
        string workspaceRootPath,
        int totalDurationSeconds)
    {
        private readonly Lock _sync = new();
        private readonly List<LoadTimeSeriesPointDto> _timeSeries = [];
        private readonly DateTimeOffset _startedAtUtc = DateTimeOffset.UtcNow;

        private string _status = "running";
        private int _elapsedSeconds;
        private int _activeVus;
        private int _targetVus;
        private LoadTestLiveSnapshotDto? _latestSnapshot;
        private LoadTestSummaryDto? _summary;

        public string RunId { get; } = runId;
        public string? ScenarioId { get; } = scenarioId;
        public string ScenarioName { get; } = scenarioName;
        public LoadProfileDefinition Profile { get; } = profile;
        public string WorkspaceRootPath { get; } = workspaceRootPath;

        public void RecordTick(LoadTestTickEventDto tick)
        {
            lock (_sync)
            {
                _elapsedSeconds = tick.ElapsedSeconds;
                _activeVus = tick.ActiveVus;
                _targetVus = tick.TargetVus;
                _timeSeries.Add(tick.LatestPoint);
                _latestSnapshot = tick.LiveSnapshot;
            }
        }

        public void MarkCompleted(string status, LoadTestSummaryDto summary)
        {
            lock (_sync)
            {
                _status = status;
                _summary = summary;
                _activeVus = 0;
            }
        }

        public GetLoadTestSnapshotResultDto BuildSnapshot()
        {
            lock (_sync)
            {
                return new GetLoadTestSnapshotResultDto
                {
                    RunId = RunId,
                    Status = _status,
                    ElapsedSeconds = _elapsedSeconds,
                    TotalDurationSeconds = totalDurationSeconds,
                    ActiveVus = _activeVus,
                    TargetVus = _targetVus,
                    TimeSeries = _timeSeries.ToArray(),
                    LiveSnapshot = _latestSnapshot,
                    Summary = _summary
                };
            }
        }

        public (string Status, LoadTestSummaryDto? Summary) CaptureExportData()
        {
            lock (_sync)
            {
                return (_status, _summary);
            }
        }

        public LoadTestSummaryDto BuildFallbackSummary(string status, string? errorMessage)
        {
            lock (_sync)
            {
                return new LoadTestSummaryDto
                {
                    RunId = RunId,
                    Status = status,
                    StartedAtUtc = _startedAtUtc,
                    FinishedAtUtc = DateTimeOffset.UtcNow,
                    TimeSeries = _timeSeries.ToArray(),
                    ErrorMessage = errorMessage
                };
            }
        }
    }
}

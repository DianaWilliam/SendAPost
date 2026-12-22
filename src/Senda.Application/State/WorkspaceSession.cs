using System.Collections.ObjectModel;
using Senda.Application.Caching;
using Senda.Application.Contracts;
using Senda.Application.Execution;
using Senda.Application.Ipc;
using Senda.Core.Domain;
using Senda.Core.Variables;
using Senda.Persistence.Repositories;
using Senda.Persistence.Watching;

namespace Senda.Application.State;

public sealed class WorkspaceSessionReloadedEventArgs(
    WorkspaceSnapshot snapshot,
    IReadOnlyList<PersistenceDiagnostic> diagnostics,
    WorkspaceChangeBatch? changeBatch) : EventArgs
{
    public WorkspaceSnapshot Snapshot { get; } = snapshot;
    public IReadOnlyList<PersistenceDiagnostic> Diagnostics { get; } = diagnostics;
    public WorkspaceChangeBatch? ChangeBatch { get; } = changeBatch;
}

public sealed record WorkspaceScopeSnapshot(
    GlobalConfig GlobalConfig,
    WorkspaceSnapshot? Workspace,
    string? EffectiveEnvironmentId,
    EnvironmentDefinition? EffectiveEnvironment,
    IReadOnlyDictionary<string, VariableValue> RuntimeVariables,
    VariableScopeChain ScopeChain);

public interface IWorkspaceSession : IDisposable
{
    WorkspaceSnapshot? CurrentWorkspace { get; }
    IReadOnlyList<PersistenceDiagnostic> CurrentDiagnostics { get; }
    GlobalConfig GlobalConfig { get; }
    string? ActiveEnvironmentId { get; }
    IReadOnlyDictionary<string, VariableValue> RuntimeVariables { get; }

    event EventHandler<WorkspaceSessionReloadedEventArgs>? WorkspaceReloaded;

    Task<GlobalConfig> LoadGlobalConfigAsync(CancellationToken cancellationToken = default);
    Task<GlobalConfig> EnsureGlobalConfigLoadedAsync(CancellationToken cancellationToken = default);
    Task SaveGlobalConfigAsync(GlobalConfig config, CancellationToken cancellationToken = default);
    Task<WorkspaceSnapshot> InitializeWorkspaceAsync(
        string rootPath,
        string workspaceName,
        CancellationToken cancellationToken = default);
    Task<WorkspaceLoadResult> OpenWorkspaceAsync(
        string rootPath,
        CancellationToken cancellationToken = default);
    Task<WorkspaceLoadResult> ReloadCurrentWorkspaceAsync(CancellationToken cancellationToken = default);
    Task CloseWorkspaceAsync(CancellationToken cancellationToken = default);
    void SetActiveEnvironment(string? environmentId);
    Task SetActiveEnvironmentAsync(string? environmentId, CancellationToken cancellationToken = default);
    void SetRuntimeVariable(string key, string value, bool isSecret = false);
    bool RemoveRuntimeVariable(string key);
    void ClearRuntimeVariables();
    WorkspaceScopeSnapshot CaptureScopeSnapshot(string? environmentIdOverride = null);
    VariableScopeChain BuildScopeChain(string? environmentIdOverride = null);
    EnvironmentDefinition? ResolveEnvironment(string? environmentId = null);
}

public sealed class WorkspaceSession : IWorkspaceSession
{
    private const int MaxRecentWorkspaces = 20;

    private readonly IWorkspaceRepository _workspaceRepository;
    private readonly IGlobalConfigStore _globalConfigStore;
    private readonly IWorkspaceWatcherFactory _watcherFactory;
    private readonly IResponseStore _responseStore;
    private readonly IExecutionTracker _executionTracker;
    private readonly Lock _sync = new();
    private readonly SemaphoreSlim _lifecycleGate = new(1, 1);
    private readonly CancellationTokenSource _disposeCts = new();
    private readonly Dictionary<string, VariableValue> _runtimeVariables = new(StringComparer.Ordinal);

    private WorkspaceSnapshot? _currentWorkspace;
    private IReadOnlyList<PersistenceDiagnostic> _currentDiagnostics = [];
    private GlobalConfig _globalConfig = GlobalConfig.Empty;
    private bool _globalConfigLoaded;
    private string? _activeEnvironmentId;
    private IWorkspaceWatcher? _watcher;
    private bool _disposed;

    public WorkspaceSession(
        IWorkspaceRepository workspaceRepository,
        IGlobalConfigStore globalConfigStore,
        IWorkspaceWatcherFactory watcherFactory,
        IResponseStore responseStore,
        IExecutionTracker executionTracker)
    {
        ArgumentNullException.ThrowIfNull(workspaceRepository);
        ArgumentNullException.ThrowIfNull(globalConfigStore);
        ArgumentNullException.ThrowIfNull(watcherFactory);
        ArgumentNullException.ThrowIfNull(responseStore);
        ArgumentNullException.ThrowIfNull(executionTracker);

        _workspaceRepository = workspaceRepository;
        _globalConfigStore = globalConfigStore;
        _watcherFactory = watcherFactory;
        _responseStore = responseStore;
        _executionTracker = executionTracker;
    }

    public event EventHandler<WorkspaceSessionReloadedEventArgs>? WorkspaceReloaded;

    public WorkspaceSnapshot? CurrentWorkspace
    {
        get
        {
            lock (_sync)
            {
                return _currentWorkspace;
            }
        }
    }

    public IReadOnlyList<PersistenceDiagnostic> CurrentDiagnostics
    {
        get
        {
            lock (_sync)
            {
                return _currentDiagnostics;
            }
        }
    }

    public GlobalConfig GlobalConfig
    {
        get
        {
            lock (_sync)
            {
                return _globalConfig;
            }
        }
    }

    public string? ActiveEnvironmentId
    {
        get
        {
            lock (_sync)
            {
                return _activeEnvironmentId;
            }
        }
    }

    public IReadOnlyDictionary<string, VariableValue> RuntimeVariables
    {
        get
        {
            lock (_sync)
            {
                return new ReadOnlyDictionary<string, VariableValue>(
                    new Dictionary<string, VariableValue>(_runtimeVariables, StringComparer.Ordinal));
            }
        }
    }

    public async Task<GlobalConfig> LoadGlobalConfigAsync(CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);

        GlobalConfig loaded = await _globalConfigStore.LoadAsync(cancellationToken).ConfigureAwait(false);
        lock (_sync)
        {
            _globalConfig = loaded;
            _globalConfigLoaded = true;
        }

        return loaded;
    }

    public Task<GlobalConfig> EnsureGlobalConfigLoadedAsync(CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);

        lock (_sync)
        {
            if (_globalConfigLoaded)
            {
                return Task.FromResult(_globalConfig);
            }
        }

        return LoadGlobalConfigAsync(cancellationToken);
    }

    public async Task SaveGlobalConfigAsync(GlobalConfig config, CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentNullException.ThrowIfNull(config);

        await _globalConfigStore.SaveAsync(config, cancellationToken).ConfigureAwait(false);
        lock (_sync)
        {
            _globalConfig = config;
            _globalConfigLoaded = true;
        }
    }

    public async Task<WorkspaceSnapshot> InitializeWorkspaceAsync(
        string rootPath,
        string workspaceName,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        ArgumentException.ThrowIfNullOrWhiteSpace(workspaceName);

        await _lifecycleGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            WorkspaceSnapshot snapshot;
            try
            {
                snapshot = await _workspaceRepository
                    .InitializeAsync(rootPath, workspaceName, cancellationToken)
                    .ConfigureAwait(false);
            }
            catch (InvalidOperationException ex)
            {
                throw new ApplicationErrorException(IpcErrorCodes.Conflict, ex.Message, innerException: ex);
            }

            await ActivateWorkspaceAsync(snapshot, [], cancellationToken).ConfigureAwait(false);
            return snapshot;
        }
        finally
        {
            _lifecycleGate.Release();
        }
    }

    public async Task<WorkspaceLoadResult> OpenWorkspaceAsync(
        string rootPath,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);

        await _lifecycleGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            WorkspaceLoadResult result = await _workspaceRepository
                .LoadAsync(rootPath, cancellationToken)
                .ConfigureAwait(false);

            if (result.Snapshot is null)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.NotFound,
                    $"Could not open workspace at '{rootPath}'.",
                    details: result.Diagnostics.Select(ContractMapper.ToDto).ToArray());
            }

            await ActivateWorkspaceAsync(result.Snapshot, result.Diagnostics, cancellationToken)
                .ConfigureAwait(false);

            return result;
        }
        finally
        {
            _lifecycleGate.Release();
        }
    }

    public async Task<WorkspaceLoadResult> ReloadCurrentWorkspaceAsync(CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);

        await _lifecycleGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            string? rootPath;
            string? previousEnvId;
            lock (_sync)
            {
                rootPath = _currentWorkspace?.RootPath;
                previousEnvId = _activeEnvironmentId;
            }

            if (string.IsNullOrWhiteSpace(rootPath))
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.WorkspaceNotOpen,
                    "No workspace is currently open.");
            }

            WorkspaceLoadResult result = await _workspaceRepository
                .LoadAsync(rootPath, cancellationToken)
                .ConfigureAwait(false);

            if (result.Snapshot is null)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.NotFound,
                    $"Could not reload workspace at '{rootPath}'.",
                    details: result.Diagnostics.Select(ContractMapper.ToDto).ToArray());
            }

            ApplyReloadedSnapshot(result.Snapshot, result.Diagnostics, previousEnvId);
            return result;
        }
        finally
        {
            _lifecycleGate.Release();
        }
    }

    public async Task CloseWorkspaceAsync(CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);

        await _lifecycleGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            CloseWorkspaceCore();
            await ClearLastActiveWorkspaceAsync(cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            _lifecycleGate.Release();
        }
    }

    public void SetActiveEnvironment(string? environmentId)
    {
        lock (_sync)
        {
            if (_currentWorkspace is null)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.WorkspaceNotOpen,
                    "No workspace is currently open.");
            }

            if (string.IsNullOrWhiteSpace(environmentId))
            {
                _activeEnvironmentId = null;
                return;
            }

            bool exists = _currentWorkspace.Environments.Any(
                e => string.Equals(e.Value.Id, environmentId, StringComparison.Ordinal));

            if (!exists)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.NotFound,
                    $"Environment '{environmentId}' was not found in the active workspace.");
            }

            _activeEnvironmentId = environmentId;
        }
    }

    public async Task SetActiveEnvironmentAsync(string? environmentId, CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);

        string? normalizedEnvironmentId = string.IsNullOrWhiteSpace(environmentId) ? null : environmentId;
        string rootPath;
        lock (_sync)
        {
            if (_currentWorkspace is null)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.WorkspaceNotOpen,
                    "No workspace is currently open.");
            }

            if (normalizedEnvironmentId is not null)
            {
                bool exists = _currentWorkspace.Environments.Any(
                    e => string.Equals(e.Value.Id, normalizedEnvironmentId, StringComparison.Ordinal));

                if (!exists)
                {
                    throw new ApplicationErrorException(
                        IpcErrorCodes.NotFound,
                        $"Environment '{normalizedEnvironmentId}' was not found in the active workspace.");
                }
            }

            _activeEnvironmentId = normalizedEnvironmentId;
            rootPath = _currentWorkspace.RootPath;
        }

        await _lifecycleGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            await PersistActiveEnvironmentAsync(rootPath, normalizedEnvironmentId, cancellationToken)
                .ConfigureAwait(false);
        }
        finally
        {
            _lifecycleGate.Release();
        }
    }

    public void SetRuntimeVariable(string key, string value, bool isSecret = false)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(key);
        ArgumentNullException.ThrowIfNull(value);

        lock (_sync)
        {
            _runtimeVariables[key] = new VariableValue(value, isSecret);
        }
    }

    public bool RemoveRuntimeVariable(string key)
    {
        if (string.IsNullOrWhiteSpace(key))
        {
            return false;
        }

        lock (_sync)
        {
            return _runtimeVariables.Remove(key);
        }
    }

    public void ClearRuntimeVariables()
    {
        lock (_sync)
        {
            _runtimeVariables.Clear();
        }
    }

    public WorkspaceScopeSnapshot CaptureScopeSnapshot(string? environmentIdOverride = null)
    {
        GlobalConfig globalConfig;
        WorkspaceSnapshot? workspace;
        string? effectiveEnvId;
        ReadOnlyDictionary<string, VariableValue> runtimeSnapshot;

        lock (_sync)
        {
            globalConfig = _globalConfig;
            workspace = _currentWorkspace;
            effectiveEnvId = string.IsNullOrWhiteSpace(environmentIdOverride)
                ? _activeEnvironmentId
                : environmentIdOverride;
            runtimeSnapshot = new ReadOnlyDictionary<string, VariableValue>(
                new Dictionary<string, VariableValue>(_runtimeVariables, StringComparer.Ordinal));
        }

        VariableScopeChain chain = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Global, globalConfig.Variables);

        EnvironmentDefinition? effectiveEnv = null;

        if (workspace is not null)
        {
            chain = chain.WithLayer(VariableLayer.Workspace, workspace.Config.Variables);

            if (!string.IsNullOrWhiteSpace(effectiveEnvId))
            {
                effectiveEnv = FindEnvironmentOrThrow(workspace, effectiveEnvId);
                chain = chain.WithLayer(VariableLayer.Environment, effectiveEnv.Variables);
            }
        }
        else if (!string.IsNullOrWhiteSpace(environmentIdOverride))
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.WorkspaceNotOpen,
                $"Cannot select environment '{environmentIdOverride}' without an open workspace.");
        }

        if (runtimeSnapshot.Count > 0)
        {
            chain = chain.WithLayer(VariableLayer.Runtime, runtimeSnapshot);
        }

        return new WorkspaceScopeSnapshot(
            globalConfig,
            workspace,
            effectiveEnvId,
            effectiveEnv,
            runtimeSnapshot,
            chain);
    }

    public VariableScopeChain BuildScopeChain(string? environmentIdOverride = null)
    {
        return CaptureScopeSnapshot(environmentIdOverride).ScopeChain;
    }

    public EnvironmentDefinition? ResolveEnvironment(string? environmentId = null)
    {
        lock (_sync)
        {
            if (_currentWorkspace is null)
            {
                return null;
            }

            string? targetId = string.IsNullOrWhiteSpace(environmentId)
                ? _activeEnvironmentId
                : environmentId;

            if (string.IsNullOrWhiteSpace(targetId))
            {
                return null;
            }

            return _currentWorkspace.Environments
                .Select(e => e.Value)
                .FirstOrDefault(e => string.Equals(e.Id, targetId, StringComparison.Ordinal));
        }
    }

    public void Dispose()
    {
        lock (_sync)
        {
            if (_disposed)
            {
                return;
            }

            _disposed = true;
        }

        _disposeCts.Cancel();
        CloseWorkspaceCore();

        bool acquired = false;
        try
        {
            acquired = _lifecycleGate.Wait(TimeSpan.FromSeconds(2));
        }
        catch (ObjectDisposedException)
        {
            // Already disposed.
        }
        finally
        {
            if (acquired)
            {
                _lifecycleGate.Release();
            }

            _lifecycleGate.Dispose();
            _disposeCts.Dispose();
        }
    }

    private void CloseWorkspaceCore()
    {
        IWorkspaceWatcher? watcherToDispose;
        lock (_sync)
        {
            watcherToDispose = _watcher;
            _watcher = null;
            _currentWorkspace = null;
            _currentDiagnostics = [];
            _activeEnvironmentId = null;
            _runtimeVariables.Clear();
        }

        DisposeWatcher(watcherToDispose);
        _executionTracker.CancelAll();
        _responseStore.Clear();
    }

    private async Task ActivateWorkspaceAsync(
        WorkspaceSnapshot snapshot,
        IReadOnlyList<PersistenceDiagnostic> diagnostics,
        CancellationToken cancellationToken)
    {
        IWorkspaceWatcher? previousWatcher;
        lock (_sync)
        {
            previousWatcher = _watcher;
            _watcher = null;
        }

        DisposeWatcher(previousWatcher);
        _executionTracker.CancelAll();
        _responseStore.Clear();

        GlobalConfig currentGlobal = await EnsureGlobalConfigLoadedAsync(cancellationToken).ConfigureAwait(false);
        string? restoredEnvId = ResolveSavedEnvironmentId(currentGlobal, snapshot);

        IWorkspaceWatcher newWatcher = _watcherFactory.Create(snapshot.RootPath);
        newWatcher.ChangesDetected += OnWatcherChangesDetected;

        lock (_sync)
        {
            _currentWorkspace = snapshot;
            _currentDiagnostics = diagnostics;
            _activeEnvironmentId = restoredEnvId;
            _runtimeVariables.Clear();
            _watcher = newWatcher;
        }

        newWatcher.Start();
        await RecordRecentWorkspaceAsync(snapshot, restoredEnvId, cancellationToken).ConfigureAwait(false);
    }

    private void ApplyReloadedSnapshot(
        WorkspaceSnapshot snapshot,
        IReadOnlyList<PersistenceDiagnostic> diagnostics,
        string? previousEnvironmentId)
    {
        string? nextEnvId = null;
        if (!string.IsNullOrWhiteSpace(previousEnvironmentId) &&
            snapshot.Environments.Any(e => string.Equals(e.Value.Id, previousEnvironmentId, StringComparison.Ordinal)))
        {
            nextEnvId = previousEnvironmentId;
        }

        lock (_sync)
        {
            _currentWorkspace = snapshot;
            _currentDiagnostics = diagnostics;
            _activeEnvironmentId = nextEnvId;
        }
    }

    private async Task RecordRecentWorkspaceAsync(
        WorkspaceSnapshot snapshot,
        string? activeEnvironmentId,
        CancellationToken cancellationToken)
    {
        GlobalConfig currentGlobal = await EnsureGlobalConfigLoadedAsync(cancellationToken).ConfigureAwait(false);

        var updatedRecents = new List<RecentWorkspaceEntry>(MaxRecentWorkspaces)
        {
            new(snapshot.Config.Name, snapshot.RootPath, DateTimeOffset.UtcNow, activeEnvironmentId)
        };

        StringComparer pathComparer = OperatingSystem.IsLinux()
            ? StringComparer.Ordinal
            : StringComparer.OrdinalIgnoreCase;

        foreach (RecentWorkspaceEntry entry in currentGlobal.RecentWorkspaces)
        {
            if (updatedRecents.Count >= MaxRecentWorkspaces)
            {
                break;
            }

            if (pathComparer.Equals(
                Path.GetFullPath(entry.RootPath),
                Path.GetFullPath(snapshot.RootPath)))
            {
                continue;
            }

            updatedRecents.Add(entry);
        }

        GlobalConfig updatedGlobal = currentGlobal with
        {
            RecentWorkspaces = updatedRecents,
            LastActiveWorkspacePath = snapshot.RootPath
        };
        await _globalConfigStore.SaveAsync(updatedGlobal, cancellationToken).ConfigureAwait(false);

        lock (_sync)
        {
            _globalConfig = updatedGlobal;
            _globalConfigLoaded = true;
        }
    }

    private async Task PersistActiveEnvironmentAsync(
        string rootPath,
        string? environmentId,
        CancellationToken cancellationToken)
    {
        try
        {
            GlobalConfig currentGlobal = await EnsureGlobalConfigLoadedAsync(cancellationToken).ConfigureAwait(false);
            StringComparer pathComparer = OperatingSystem.IsLinux()
                ? StringComparer.Ordinal
                : StringComparer.OrdinalIgnoreCase;
            string normalizedTarget = Path.GetFullPath(rootPath);

            bool updatedAny = false;
            var updatedRecents = new List<RecentWorkspaceEntry>(currentGlobal.RecentWorkspaces.Count);
            foreach (RecentWorkspaceEntry entry in currentGlobal.RecentWorkspaces)
            {
                if (pathComparer.Equals(Path.GetFullPath(entry.RootPath), normalizedTarget))
                {
                    if (string.Equals(entry.LastActiveEnvironmentId, environmentId, StringComparison.Ordinal))
                    {
                        return;
                    }

                    updatedRecents.Add(entry with { LastActiveEnvironmentId = environmentId });
                    updatedAny = true;
                }
                else
                {
                    updatedRecents.Add(entry);
                }
            }

            if (!updatedAny)
            {
                return;
            }

            GlobalConfig updatedGlobal = currentGlobal with { RecentWorkspaces = updatedRecents };
            await _globalConfigStore.SaveAsync(updatedGlobal, cancellationToken).ConfigureAwait(false);

            lock (_sync)
            {
                _globalConfig = updatedGlobal;
                _globalConfigLoaded = true;
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Keep environment switching responsive even if persisting to disk fails.
        }
    }

    private static string? ResolveSavedEnvironmentId(GlobalConfig globalConfig, WorkspaceSnapshot snapshot)
    {
        StringComparer pathComparer = OperatingSystem.IsLinux()
            ? StringComparer.Ordinal
            : StringComparer.OrdinalIgnoreCase;
        string normalizedTarget = Path.GetFullPath(snapshot.RootPath);

        RecentWorkspaceEntry? match = globalConfig.RecentWorkspaces.FirstOrDefault(
            entry => pathComparer.Equals(Path.GetFullPath(entry.RootPath), normalizedTarget));

        string? savedEnvId = match?.LastActiveEnvironmentId;
        if (string.IsNullOrWhiteSpace(savedEnvId))
        {
            return null;
        }

        return snapshot.Environments.Any(e => string.Equals(e.Value.Id, savedEnvId, StringComparison.Ordinal))
            ? savedEnvId
            : null;
    }

    private async Task ClearLastActiveWorkspaceAsync(CancellationToken cancellationToken)
    {
        GlobalConfig currentGlobal = await EnsureGlobalConfigLoadedAsync(cancellationToken).ConfigureAwait(false);
        if (string.IsNullOrWhiteSpace(currentGlobal.LastActiveWorkspacePath))
        {
            return;
        }

        GlobalConfig updatedGlobal = currentGlobal with { LastActiveWorkspacePath = null };
        await _globalConfigStore.SaveAsync(updatedGlobal, cancellationToken).ConfigureAwait(false);

        lock (_sync)
        {
            _globalConfig = updatedGlobal;
            _globalConfigLoaded = true;
        }
    }

    private void OnWatcherChangesDetected(object? sender, WorkspaceChangeBatch batch)
    {
        _ = HandleWatcherChangesAsync(sender, batch);
    }

    private async Task HandleWatcherChangesAsync(object? sender, WorkspaceChangeBatch batch)
    {
        if (_disposed)
        {
            return;
        }

        WorkspaceSessionReloadedEventArgs? eventArgs = null;

        try
        {
            await _lifecycleGate.WaitAsync(_disposeCts.Token).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is ObjectDisposedException or OperationCanceledException)
        {
            return;
        }

        try
        {
            string? rootPath;
            string? previousEnvId;
            lock (_sync)
            {
                if (_disposed || !ReferenceEquals(_watcher, sender) || _currentWorkspace is null)
                {
                    return;
                }

                rootPath = _currentWorkspace.RootPath;
                previousEnvId = _activeEnvironmentId;
            }

            WorkspaceLoadResult result = await _workspaceRepository
                .LoadAsync(rootPath, _disposeCts.Token)
                .ConfigureAwait(false);

            if (result.Snapshot is null)
            {
                return;
            }

            ApplyReloadedSnapshot(result.Snapshot, result.Diagnostics, previousEnvId);
            eventArgs = new WorkspaceSessionReloadedEventArgs(result.Snapshot, result.Diagnostics, batch);
        }
        catch (OperationCanceledException) when (_disposeCts.IsCancellationRequested)
        {
            return;
        }
        catch (IOException)
        {
            // Transient file system error during external edit; next change batch will retry.
            return;
        }
        catch (UnauthorizedAccessException)
        {
            return;
        }
        finally
        {
            ReleaseLifecycleGateSafe();
        }

        if (eventArgs is not null)
        {
            WorkspaceReloaded?.Invoke(this, eventArgs);
        }
    }

    private void ReleaseLifecycleGateSafe()
    {
        try
        {
            _lifecycleGate.Release();
        }
        catch (ObjectDisposedException)
        {
            // Session disposed while watcher reload was shutting down.
        }
    }

    private static EnvironmentDefinition FindEnvironmentOrThrow(WorkspaceSnapshot workspace, string environmentId)
    {
        PersistedItem<EnvironmentDefinition>? found = workspace.Environments
            .FirstOrDefault(e => string.Equals(e.Value.Id, environmentId, StringComparison.Ordinal));

        if (found is null)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.NotFound,
                $"Environment '{environmentId}' was not found in the active workspace.");
        }

        return found.Value;
    }

    private void DisposeWatcher(IWorkspaceWatcher? watcher)
    {
        if (watcher is null)
        {
            return;
        }

        watcher.ChangesDetected -= OnWatcherChangesDetected;
        watcher.Dispose();
    }
}

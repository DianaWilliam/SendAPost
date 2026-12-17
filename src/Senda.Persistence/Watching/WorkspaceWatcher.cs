using System.Diagnostics.CodeAnalysis;
using Senda.Persistence.Documents;
using Senda.Persistence.FileSystem;

namespace Senda.Persistence.Watching;

public enum WorkspaceFileChangeKind
{
    Created,
    Modified,
    Deleted,
    Renamed
}

public sealed record WorkspaceFileChange(
    string RelativePath,
    WorkspaceFileChangeKind Kind,
    string? OldRelativePath = null);

public sealed record WorkspaceChangeBatch(
    IReadOnlyList<WorkspaceFileChange> Changes,
    bool RequiresFullReload);

public interface IWorkspaceWatcher : IDisposable
{
    event EventHandler<WorkspaceChangeBatch>? ChangesDetected;
    void Start();

    [SuppressMessage("Naming", "CA1716:Identifiers should not match keywords", Justification = "Matches Start/Stop lifecycle pair for C# consumers.")]
    void Stop();
}

public sealed class WorkspaceWatcher : IWorkspaceWatcher
{
    private const int WatcherBufferSizeBytes = 64 * 1024;
    private static readonly TimeSpan DefaultDebounceInterval = TimeSpan.FromMilliseconds(200);

    private readonly string _rootPath;
    private readonly ISelfWriteTracker? _selfWriteTracker;
    private readonly TimeSpan _debounceInterval;
    private readonly Lock _sync = new();
    private readonly Dictionary<string, WorkspaceFileChange> _pendingChanges = new(PathGuard.PathComparer);

    private FileSystemWatcher? _watcher;
    private Timer? _debounceTimer;
    private bool _requiresFullReload;
    private bool _disposed;

    public WorkspaceWatcher(
        string rootPath,
        ISelfWriteTracker? selfWriteTracker = null,
        TimeSpan? debounceInterval = null)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);

        _rootPath = Path.GetFullPath(rootPath);
        _selfWriteTracker = selfWriteTracker;
        _debounceInterval = debounceInterval ?? DefaultDebounceInterval;
    }

    public event EventHandler<WorkspaceChangeBatch>? ChangesDetected;

    public void Start()
    {
        lock (_sync)
        {
            ObjectDisposedException.ThrowIf(_disposed, this);

            if (_watcher is not null)
            {
                return;
            }

            if (!Directory.Exists(_rootPath))
            {
                throw new DirectoryNotFoundException($"Workspace directory does not exist: '{_rootPath}'.");
            }

            _debounceTimer = new Timer(OnDebounceElapsed, null, Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);

            var watcher = new FileSystemWatcher(_rootPath)
            {
                IncludeSubdirectories = true,
                NotifyFilter = NotifyFilters.FileName | NotifyFilters.DirectoryName | NotifyFilters.LastWrite,
                InternalBufferSize = WatcherBufferSizeBytes
            };

            watcher.Created += OnFileEvent;
            watcher.Changed += OnFileEvent;
            watcher.Deleted += OnFileEvent;
            watcher.Renamed += OnFileRenamed;
            watcher.Error += OnWatcherError;
            watcher.EnableRaisingEvents = true;

            _watcher = watcher;
        }
    }

    public void Stop()
    {
        FileSystemWatcher? watcherToDispose;
        Timer? timerToDispose;

        lock (_sync)
        {
            watcherToDispose = _watcher;
            _watcher = null;

            timerToDispose = _debounceTimer;
            _debounceTimer = null;

            _pendingChanges.Clear();
            _requiresFullReload = false;
        }

        if (watcherToDispose is not null)
        {
            watcherToDispose.EnableRaisingEvents = false;
            watcherToDispose.Created -= OnFileEvent;
            watcherToDispose.Changed -= OnFileEvent;
            watcherToDispose.Deleted -= OnFileEvent;
            watcherToDispose.Renamed -= OnFileRenamed;
            watcherToDispose.Error -= OnWatcherError;
            watcherToDispose.Dispose();
        }

        timerToDispose?.Dispose();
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

        Stop();
    }

    private void OnFileEvent(object sender, FileSystemEventArgs e)
    {
        if (ShouldIgnorePath(e.FullPath))
        {
            return;
        }

        WorkspaceFileChangeKind kind = e.ChangeType switch
        {
            WatcherChangeTypes.Created => WorkspaceFileChangeKind.Created,
            WatcherChangeTypes.Deleted => WorkspaceFileChangeKind.Deleted,
            _ => WorkspaceFileChangeKind.Modified
        };

        string relativePath = ToRelativePosixPath(e.FullPath);
        EnqueueChange(new WorkspaceFileChange(relativePath, kind));
    }

    private void OnFileRenamed(object sender, RenamedEventArgs e)
    {
        if (ShouldIgnorePath(e.FullPath))
        {
            if (!ShouldIgnorePath(e.OldFullPath))
            {
                string deletedRelativePath = ToRelativePosixPath(e.OldFullPath);
                EnqueueChange(new WorkspaceFileChange(deletedRelativePath, WorkspaceFileChangeKind.Deleted));
            }

            return;
        }

        string relativePath = ToRelativePosixPath(e.FullPath);

        if (IsIgnoredRelativeOrTemp(e.OldFullPath))
        {
            EnqueueChange(new WorkspaceFileChange(relativePath, WorkspaceFileChangeKind.Modified));
            return;
        }

        string oldRelativePath = ToRelativePosixPath(e.OldFullPath);
        EnqueueChange(new WorkspaceFileChange(relativePath, WorkspaceFileChangeKind.Renamed, oldRelativePath));
    }

    private void OnWatcherError(object sender, ErrorEventArgs e)
    {
        lock (_sync)
        {
            if (_disposed || _debounceTimer is null)
            {
                return;
            }

            _requiresFullReload = true;
            _debounceTimer.Change(_debounceInterval, Timeout.InfiniteTimeSpan);
        }
    }

    private void EnqueueChange(WorkspaceFileChange change)
    {
        lock (_sync)
        {
            if (_disposed || _debounceTimer is null)
            {
                return;
            }

            switch (change.Kind)
            {
                case WorkspaceFileChangeKind.Renamed when change.OldRelativePath is not null:
                    if (_pendingChanges.Remove(change.OldRelativePath, out WorkspaceFileChange? oldPending))
                    {
                        if (oldPending.Kind == WorkspaceFileChangeKind.Created)
                        {
                            change = new WorkspaceFileChange(change.RelativePath, WorkspaceFileChangeKind.Created);
                        }
                        else if (oldPending.Kind == WorkspaceFileChangeKind.Renamed && oldPending.OldRelativePath is not null)
                        {
                            change = new WorkspaceFileChange(
                                change.RelativePath,
                                WorkspaceFileChangeKind.Renamed,
                                oldPending.OldRelativePath);
                        }
                    }

                    _pendingChanges[change.RelativePath] = change;
                    break;

                case WorkspaceFileChangeKind.Modified:
                    if (!_pendingChanges.TryGetValue(change.RelativePath, out WorkspaceFileChange? existingModified) ||
                        existingModified.Kind is not (WorkspaceFileChangeKind.Renamed or WorkspaceFileChangeKind.Created))
                    {
                        _pendingChanges[change.RelativePath] = change;
                    }

                    break;

                case WorkspaceFileChangeKind.Deleted:
                    if (_pendingChanges.TryGetValue(change.RelativePath, out WorkspaceFileChange? existingDeleted) &&
                        existingDeleted.Kind == WorkspaceFileChangeKind.Renamed &&
                        existingDeleted.OldRelativePath is not null)
                    {
                        _pendingChanges.Remove(change.RelativePath);
                        _pendingChanges[existingDeleted.OldRelativePath] = new WorkspaceFileChange(
                            existingDeleted.OldRelativePath,
                            WorkspaceFileChangeKind.Deleted);
                    }
                    else
                    {
                        _pendingChanges[change.RelativePath] = change;
                    }

                    break;

                default:
                    _pendingChanges[change.RelativePath] = change;
                    break;
            }

            _debounceTimer.Change(_debounceInterval, Timeout.InfiniteTimeSpan);
        }
    }

    private void OnDebounceElapsed(object? state)
    {
        WorkspaceChangeBatch? batch = null;

        lock (_sync)
        {
            if (_disposed)
            {
                return;
            }

            if (_pendingChanges.Count == 0 && !_requiresFullReload)
            {
                return;
            }

            WorkspaceFileChange[] changes = [.. _pendingChanges.Values];
            bool requiresFullReload = _requiresFullReload;

            _pendingChanges.Clear();
            _requiresFullReload = false;

            batch = new WorkspaceChangeBatch(changes, requiresFullReload);
        }

        ChangesDetected?.Invoke(this, batch);
    }

    private bool ShouldIgnorePath(string fullPath)
    {
        if (IsIgnoredRelativeOrTemp(fullPath))
        {
            return true;
        }

        return _selfWriteTracker?.IsRecentSelfWrite(fullPath) == true;
    }

    private bool IsIgnoredRelativeOrTemp(string fullPath)
    {
        if (string.IsNullOrWhiteSpace(fullPath))
        {
            return true;
        }

        if (fullPath.EndsWith(".tmp", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        string relative = ToRelativePosixPath(fullPath);
        if (string.Equals(relative, ".git", StringComparison.OrdinalIgnoreCase) ||
            relative.StartsWith(".git/", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        if (string.Equals(relative, SchemaConstants.LocalDirectoryName, StringComparison.OrdinalIgnoreCase) ||
            relative.StartsWith($"{SchemaConstants.LocalDirectoryName}/", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        return false;
    }

    private string ToRelativePosixPath(string fullPath)
    {
        return Path.GetRelativePath(_rootPath, Path.GetFullPath(fullPath)).Replace('\\', '/');
    }
}

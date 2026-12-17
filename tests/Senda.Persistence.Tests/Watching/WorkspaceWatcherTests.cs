using Senda.Persistence.Documents;
using Senda.Persistence.FileSystem;
using Senda.Persistence.Watching;

namespace Senda.Persistence.Tests.Watching;

public sealed class WorkspaceWatcherTests
{
    [Fact]
    public async Task Watcher_ShouldEmitDebouncedBatchForExternalWrites()
    {
        using var temp = new TempDirectory();
        using var watcher = new WorkspaceWatcher(temp.FullPath, debounceInterval: TimeSpan.FromMilliseconds(50));

        var batchTcs = new TaskCompletionSource<WorkspaceChangeBatch>(TaskCreationOptions.RunContinuationsAsynchronously);
        watcher.ChangesDetected += (_, batch) => batchTcs.TrySetResult(batch);
        watcher.Start();

        string externalFile = Path.Combine(temp.FullPath, "collections", "ping.request.json");
        Directory.CreateDirectory(Path.GetDirectoryName(externalFile)!);
        await File.WriteAllTextAsync(externalFile, "{\"id\":\"1\"}\n");

        WorkspaceChangeBatch batch = await batchTcs.Task.WaitAsync(TimeSpan.FromSeconds(5));
        Assert.Contains(batch.Changes, c => c.RelativePath == "collections/ping.request.json");
    }

    [Fact]
    public async Task Watcher_ShouldIgnoreGitLocalTempAndSelfWrites()
    {
        using var temp = new TempDirectory();
        var tracker = new SelfWriteTracker(TimeSpan.FromSeconds(2));
        var writer = new AtomicFileWriter(tracker);
        using var watcher = new WorkspaceWatcher(temp.FullPath, tracker, TimeSpan.FromMilliseconds(40));

        var batchTcs = new TaskCompletionSource<WorkspaceChangeBatch>(TaskCreationOptions.RunContinuationsAsynchronously);
        watcher.ChangesDetected += (_, batch) => batchTcs.TrySetResult(batch);
        watcher.Start();

        string gitDir = Path.Combine(temp.FullPath, ".git");
        Directory.CreateDirectory(gitDir);
        await File.WriteAllTextAsync(Path.Combine(gitDir, "index.lock"), "lock");

        string localDir = Path.Combine(temp.FullPath, SchemaConstants.LocalDirectoryName);
        Directory.CreateDirectory(localDir);
        await File.WriteAllTextAsync(Path.Combine(localDir, "secrets.json"), "{}");

        await File.WriteAllTextAsync(Path.Combine(temp.FullPath, "scratch.tmp"), "tmp");

        string selfWrittenPath = Path.Combine(temp.FullPath, SchemaConstants.WorkspaceFileName);
        await writer.WriteAllTextAsync(selfWrittenPath, "{\"id\":\"self\"}\n");

        // Wait longer than debounce window and verify nothing fired yet.
        await Task.Delay(250);
        Assert.False(batchTcs.Task.IsCompleted);

        // Now perform an external write to prove the watcher is still active and listening.
        string externalRequest = Path.Combine(temp.FullPath, "external.request.json");
        await File.WriteAllTextAsync(externalRequest, "{}");

        WorkspaceChangeBatch batch = await batchTcs.Task.WaitAsync(TimeSpan.FromSeconds(5));
        Assert.DoesNotContain(batch.Changes, c => c.RelativePath.StartsWith(".git", StringComparison.OrdinalIgnoreCase));
        Assert.DoesNotContain(batch.Changes, c => c.RelativePath.StartsWith(".senda.local", StringComparison.OrdinalIgnoreCase));
        Assert.DoesNotContain(batch.Changes, c => c.RelativePath.EndsWith(".tmp", StringComparison.OrdinalIgnoreCase));
        Assert.DoesNotContain(batch.Changes, c => c.RelativePath == SchemaConstants.WorkspaceFileName);
        Assert.Contains(batch.Changes, c => c.RelativePath == "external.request.json");
    }

    [Fact]
    public async Task Watcher_ShouldPreserveOldRelativePathWhenRenameIsFollowedByModify()
    {
        using var temp = new TempDirectory();
        string collectionsDir = Path.Combine(temp.FullPath, "collections");
        Directory.CreateDirectory(collectionsDir);

        string oldPath = Path.Combine(collectionsDir, "old.request.json");
        string newPath = Path.Combine(collectionsDir, "renamed.request.json");
        await File.WriteAllTextAsync(oldPath, "{\"id\":\"1\"}\n");

        using var watcher = new WorkspaceWatcher(temp.FullPath, debounceInterval: TimeSpan.FromMilliseconds(150));
        var batchTcs = new TaskCompletionSource<WorkspaceChangeBatch>(TaskCreationOptions.RunContinuationsAsynchronously);
        watcher.ChangesDetected += (_, batch) => batchTcs.TrySetResult(batch);
        watcher.Start();

        File.Move(oldPath, newPath);
        await File.WriteAllTextAsync(newPath, "{\"id\":\"1\",\"name\":\"updated\"}\n");

        WorkspaceChangeBatch batch = await batchTcs.Task.WaitAsync(TimeSpan.FromSeconds(5));
        WorkspaceFileChange renamedChange = Assert.Single(
            batch.Changes,
            c => c.RelativePath == "collections/renamed.request.json");
        Assert.Equal(WorkspaceFileChangeKind.Renamed, renamedChange.Kind);
        Assert.Equal("collections/old.request.json", renamedChange.OldRelativePath);
    }

    [Fact]
    public async Task Watcher_ShouldEmitDeletedWhenTrackedFileIsRenamedToIgnoredTempFile()
    {
        using var temp = new TempDirectory();
        string collectionsDir = Path.Combine(temp.FullPath, "collections");
        Directory.CreateDirectory(collectionsDir);

        string trackedPath = Path.Combine(collectionsDir, "tracked.request.json");
        await File.WriteAllTextAsync(trackedPath, "{\"id\":\"1\"}\n");

        using var watcher = new WorkspaceWatcher(temp.FullPath, debounceInterval: TimeSpan.FromMilliseconds(50));
        var batchTcs = new TaskCompletionSource<WorkspaceChangeBatch>(TaskCreationOptions.RunContinuationsAsynchronously);
        watcher.ChangesDetected += (_, batch) => batchTcs.TrySetResult(batch);
        watcher.Start();

        File.Move(trackedPath, string.Concat(trackedPath, ".tmp"));

        WorkspaceChangeBatch batch = await batchTcs.Task.WaitAsync(TimeSpan.FromSeconds(5));
        WorkspaceFileChange deletedChange = Assert.Single(
            batch.Changes,
            c => c.RelativePath == "collections/tracked.request.json");
        Assert.Equal(WorkspaceFileChangeKind.Deleted, deletedChange.Kind);
        Assert.DoesNotContain(batch.Changes, c => c.RelativePath.EndsWith(".tmp", StringComparison.OrdinalIgnoreCase));
    }
}

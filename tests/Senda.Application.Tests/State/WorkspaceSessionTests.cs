using Senda.Application.Caching;
using Senda.Application.Execution;
using Senda.Application.State;
using Senda.Core.Domain;
using Senda.Persistence.Repositories;
using Senda.Persistence.Watching;

namespace Senda.Application.Tests.State;

public sealed class WorkspaceSessionTests
{
    [Fact]
    public async Task OpenAndCloseWorkspace_ShouldManageWatcherRecentWorkspacesAndState()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        using var repository = new WorkspaceRepository();
        using var globalStore = new GlobalConfigStore(baseDirectory: appDir.FullPath);
        var watcherFactory = new FakeWorkspaceWatcherFactory();
        var responseStore = new InMemoryResponseStore();
        using var tracker = new ExecutionTracker();
        using var session = new WorkspaceSession(repository, globalStore, watcherFactory, responseStore, tracker);

        await repository.InitializeAsync(wsDir.FullPath, "Senda Test WS");
        await repository.SaveEnvironmentAsync(
            wsDir.FullPath,
            new EnvironmentDefinition { Id = "env-dev", Name = "Development" });

        WorkspaceLoadResult opened = await session.OpenWorkspaceAsync(wsDir.FullPath);

        Assert.NotNull(opened.Snapshot);
        Assert.NotNull(session.CurrentWorkspace);
        Assert.Null(session.ActiveEnvironmentId);
        FakeWorkspaceWatcher watcher = Assert.Single(watcherFactory.CreatedWatchers);
        Assert.True(watcher.IsStarted);

        session.SetActiveEnvironment("env-dev");
        session.SetRuntimeVariable("token", "rt-123");
        responseStore.Store(CreateSnapshot());

        GlobalConfig savedGlobal = await globalStore.LoadAsync();
        RecentWorkspaceEntry recent = Assert.Single(savedGlobal.RecentWorkspaces);
        Assert.Equal("Senda Test WS", recent.Name);

        await session.CloseWorkspaceAsync();

        Assert.Null(session.CurrentWorkspace);
        Assert.Null(session.ActiveEnvironmentId);
        Assert.Empty(session.RuntimeVariables);
        Assert.Equal(0, responseStore.Count);
        Assert.True(watcher.IsDisposed);
    }

    [Fact]
    public async Task WatcherChanges_ShouldReloadWorkspaceAndPreserveActiveEnvironmentIfPresent()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        using var repository = new WorkspaceRepository();
        using var globalStore = new GlobalConfigStore(baseDirectory: appDir.FullPath);
        var watcherFactory = new FakeWorkspaceWatcherFactory();
        var responseStore = new InMemoryResponseStore();
        using var tracker = new ExecutionTracker();
        using var session = new WorkspaceSession(repository, globalStore, watcherFactory, responseStore, tracker);

        await session.InitializeWorkspaceAsync(wsDir.FullPath, "Live Reload WS");
        await repository.SaveEnvironmentAsync(
            wsDir.FullPath,
            new EnvironmentDefinition { Id = "env-prod", Name = "Prod" });
        await session.ReloadCurrentWorkspaceAsync();
        session.SetActiveEnvironment("env-prod");

        await repository.SaveRequestAsync(
            wsDir.FullPath,
            new RequestDefinition { Id = "req-ext", Name = "External Request", UrlTemplate = "https://api.test" });

        var reloadedTcs = new TaskCompletionSource<WorkspaceSessionReloadedEventArgs>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        session.WorkspaceReloaded += (_, args) => reloadedTcs.TrySetResult(args);

        FakeWorkspaceWatcher watcher = Assert.Single(watcherFactory.CreatedWatchers);
        watcher.EmitChanges(new WorkspaceChangeBatch(
            [new WorkspaceFileChange("collections/external-request.request.json", WorkspaceFileChangeKind.Created)],
            RequiresFullReload: false));

        WorkspaceSessionReloadedEventArgs args = await reloadedTcs.Task.WaitAsync(TimeSpan.FromSeconds(5));

        Assert.Single(args.Snapshot.Requests);
        Assert.Equal("env-prod", session.ActiveEnvironmentId);
    }

    [Fact]
    public async Task SwitchingWorkspace_ShouldCancelInFlightExecutionsAndIgnoreOldWatcher()
    {
        using var appDir = new TempDirectory();
        using var ws1 = new TempDirectory();
        using var ws2 = new TempDirectory();

        using var repository = new WorkspaceRepository();
        using var globalStore = new GlobalConfigStore(baseDirectory: appDir.FullPath);
        var watcherFactory = new FakeWorkspaceWatcherFactory();
        var responseStore = new InMemoryResponseStore();
        using var tracker = new ExecutionTracker();
        using var session = new WorkspaceSession(repository, globalStore, watcherFactory, responseStore, tracker);

        await session.InitializeWorkspaceAsync(ws1.FullPath, "WS 1");
        using CancellationTokenSource inFlight = tracker.Register("exec-1");

        await session.InitializeWorkspaceAsync(ws2.FullPath, "WS 2");

        Assert.True(inFlight.IsCancellationRequested);
        Assert.Equal(2, watcherFactory.CreatedWatchers.Count);
        Assert.True(watcherFactory.CreatedWatchers[0].IsDisposed);

        bool reloadedCalled = false;
        session.WorkspaceReloaded += (_, _) => reloadedCalled = true;
        watcherFactory.CreatedWatchers[0].EmitChanges(new WorkspaceChangeBatch([], RequiresFullReload: true));

        await Task.Delay(50);
        Assert.False(reloadedCalled);
    }

    [Fact]
    public async Task OpenWorkspaceAsync_BeforeLoadGlobalConfig_ShouldPreserveExistingGlobalConfigAndSecrets()
    {
        using var appDir = new TempDirectory();
        using var prevWsDir = new TempDirectory();
        using var newWsDir = new TempDirectory();

        using var repository = new WorkspaceRepository();
        using var globalStore = new GlobalConfigStore(baseDirectory: appDir.FullPath);

        DateTimeOffset previousOpenedAt = new(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);
        await globalStore.SaveAsync(new GlobalConfig
        {
            Variables =
            [
                new VariableDefinition("globalUrl", "https://global.senda.dev"),
                new VariableDefinition("globalToken", "top-secret-global", IsSecret: true)
            ],
            RecentWorkspaces =
            [
                new RecentWorkspaceEntry("Previous WS", prevWsDir.FullPath, previousOpenedAt)
            ]
        });

        await repository.InitializeAsync(newWsDir.FullPath, "New WS");

        var watcherFactory = new FakeWorkspaceWatcherFactory();
        var responseStore = new InMemoryResponseStore();
        using var tracker = new ExecutionTracker();
        using var session = new WorkspaceSession(repository, globalStore, watcherFactory, responseStore, tracker);

        // Intentionally call OpenWorkspaceAsync BEFORE LoadGlobalConfigAsync.
        await session.OpenWorkspaceAsync(newWsDir.FullPath);

        GlobalConfig persisted = await globalStore.LoadAsync();
        Assert.Equal("https://global.senda.dev", persisted.Variables.Single(v => v.Key == "globalUrl").Value);
        Assert.Equal("top-secret-global", persisted.Variables.Single(v => v.Key == "globalToken").Value);
        Assert.Equal(2, persisted.RecentWorkspaces.Count);
        Assert.Equal("New WS", persisted.RecentWorkspaces[0].Name);
        Assert.Equal("Previous WS", persisted.RecentWorkspaces[1].Name);
    }

    [Fact]
    public async Task ReopenWorkspace_ShouldRestoreLastActiveEnvironmentAndIgnoreDeletedOne()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        using var repository = new WorkspaceRepository();
        using var globalStore = new GlobalConfigStore(baseDirectory: appDir.FullPath);
        var watcherFactory = new FakeWorkspaceWatcherFactory();
        var responseStore = new InMemoryResponseStore();
        using var tracker = new ExecutionTracker();

        await repository.InitializeAsync(wsDir.FullPath, "Env Persist WS");
        string devPath = await repository.SaveEnvironmentAsync(
            wsDir.FullPath,
            new EnvironmentDefinition { Id = "env-dev", Name = "Development" });
        await repository.SaveEnvironmentAsync(
            wsDir.FullPath,
            new EnvironmentDefinition { Id = "env-prod", Name = "Production" });

        using (var firstSession = new WorkspaceSession(repository, globalStore, watcherFactory, responseStore, tracker))
        {
            await firstSession.OpenWorkspaceAsync(wsDir.FullPath);
            Assert.Null(firstSession.ActiveEnvironmentId);

            await firstSession.SetActiveEnvironmentAsync("env-dev");
            Assert.Equal("env-dev", firstSession.ActiveEnvironmentId);
        }

        using (var secondSession = new WorkspaceSession(repository, globalStore, watcherFactory, responseStore, tracker))
        {
            await secondSession.OpenWorkspaceAsync(wsDir.FullPath);
            Assert.Equal("env-dev", secondSession.ActiveEnvironmentId);

            await secondSession.SetActiveEnvironmentAsync(null);
            Assert.Null(secondSession.ActiveEnvironmentId);
        }

        using (var thirdSession = new WorkspaceSession(repository, globalStore, watcherFactory, responseStore, tracker))
        {
            await thirdSession.OpenWorkspaceAsync(wsDir.FullPath);
            Assert.Null(thirdSession.ActiveEnvironmentId);

            await thirdSession.SetActiveEnvironmentAsync("env-dev");
        }

        await repository.DeleteEnvironmentAsync(wsDir.FullPath, devPath, "env-dev");

        using (var fourthSession = new WorkspaceSession(repository, globalStore, watcherFactory, responseStore, tracker))
        {
            await fourthSession.OpenWorkspaceAsync(wsDir.FullPath);
            Assert.Null(fourthSession.ActiveEnvironmentId);
        }
    }

    private static HttpResponseSnapshot CreateSnapshot() => new()
    {
        StatusCode = 200,
        ReasonPhrase = "OK",
        HttpVersion = new Version(1, 1),
        Body = new byte[4],
        Metrics = new ResponseMetrics(
            DateTimeOffset.UtcNow,
            TimeSpan.FromMilliseconds(1),
            TimeSpan.FromMilliseconds(2),
            4,
            10)
    };
}

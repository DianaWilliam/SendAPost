using Senda.Application.Caching;
using Senda.Application.Contracts;
using Senda.Application.Execution;
using Senda.Application.Ipc;
using Senda.Application.Services;
using Senda.Application.State;
using Senda.Persistence.Repositories;

namespace Senda.Application.Tests.Services;

public sealed class WorkspaceServiceTests
{
    [Fact]
    public async Task SaveEnvironment_ShouldMaskSecretsInDtosPreserveNullSecretsAndAllowExplicitReveal()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        using var repository = new WorkspaceRepository();
        using var globalStore = new GlobalConfigStore(baseDirectory: appDir.FullPath);
        var watcherFactory = new FakeWorkspaceWatcherFactory();
        using var tracker = new ExecutionTracker();
        using var session = new WorkspaceSession(
            repository,
            globalStore,
            watcherFactory,
            new InMemoryResponseStore(),
            tracker);
        var dialogService = new FakeNativeDialogService(wsDir.FullPath);
        var service = new WorkspaceService(session, repository, dialogService);

        WorkspaceSnapshotDto init = await service.InitializeWorkspaceAsync(
            new InitializeWorkspaceParams(wsDir.FullPath, "Service WS"));

        Assert.Equal("Service WS", init.Config.Name);

        SaveItemResultDto envSaved = await service.SaveEnvironmentAsync(new SaveEnvironmentParams(
            new EnvironmentDto(
                "env-prod",
                "Production",
                [
                    new VariableItemDto("baseUrl", "https://api.prod.test"),
                    new VariableItemDto("apiSecret", "initial-secret", IsSecret: true)
                ])));

        Assert.Equal("environments/production.env.json", envSaved.RelativePath);

        BootstrapDto bootstrap = await service.GetBootstrapAsync();
        Assert.NotNull(bootstrap.ActiveWorkspace);
        PersistedEnvironmentDto envDto = Assert.Single(bootstrap.ActiveWorkspace.Environments);
        VariableItemDto secretDto = envDto.Environment.Variables.Single(v => v.Key == "apiSecret");

        Assert.True(secretDto.IsSecret);
        Assert.True(secretDto.HasValue);
        Assert.Null(secretDto.Value);

        // Save again passing Value = null for secret -> must preserve "initial-secret".
        await service.SaveEnvironmentAsync(new SaveEnvironmentParams(
            new EnvironmentDto(
                "env-prod",
                "Production",
                [
                    new VariableItemDto("baseUrl", "https://api-v2.prod.test"),
                    new VariableItemDto("apiSecret", null, IsSecret: true, HasValue: true)
                ]),
            ExistingRelativePath: envSaved.RelativePath));

        RevealSecretResultDto revealed = service.RevealSecret(
            new RevealSecretParams("environment", "apiSecret", EnvironmentId: "env-prod"));
        Assert.Equal("initial-secret", revealed.Value);

        // Explicitly update secret value.
        await service.SaveEnvironmentAsync(new SaveEnvironmentParams(
            new EnvironmentDto(
                "env-prod",
                "Production",
                [
                    new VariableItemDto("apiSecret", "rotated-secret", IsSecret: true)
                ]),
            ExistingRelativePath: envSaved.RelativePath));

        RevealSecretResultDto rotated = service.RevealSecret(
            new RevealSecretParams("environment", "apiSecret", EnvironmentId: "env-prod"));
        Assert.Equal("rotated-secret", rotated.Value);
    }

    [Fact]
    public async Task SaveMoveDeleteRequest_ShouldKeepSessionSnapshotInSync()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        using var repository = new WorkspaceRepository();
        using var globalStore = new GlobalConfigStore(baseDirectory: appDir.FullPath);
        var watcherFactory = new FakeWorkspaceWatcherFactory();
        using var tracker = new ExecutionTracker();
        using var session = new WorkspaceSession(
            repository,
            globalStore,
            watcherFactory,
            new InMemoryResponseStore(),
            tracker);
        var service = new WorkspaceService(session, repository, new FakeNativeDialogService());

        await service.InitializeWorkspaceAsync(new InitializeWorkspaceParams(wsDir.FullPath, "CRUD WS"));

        SaveItemResultDto saved = await service.SaveRequestAsync(new SaveRequestParams(
            new RequestDto
            {
                Id = "req-1",
                Name = "List Users",
                Method = "GET",
                UrlTemplate = "https://api.test/users"
            },
            FolderRelativePath: "users"));

        Assert.Equal("collections/users/list-users.request.json", saved.RelativePath);
        Assert.Single(saved.Snapshot.Requests);
        Assert.Single(session.CurrentWorkspace!.Requests);

        SaveItemResultDto moved = await service.MoveOrRenameRequestAsync(new MoveOrRenameRequestParams(
            saved.RelativePath,
            TargetFolderRelativePath: "admin",
            NewFileBaseName: "Get All Users"));

        Assert.Equal("collections/admin/get-all-users.request.json", moved.RelativePath);
        Assert.Equal(moved.RelativePath, Assert.Single(moved.Snapshot.Requests).RelativePath);
        Assert.Equal(moved.RelativePath, Assert.Single(session.CurrentWorkspace!.Requests).RelativePath);

        DeleteItemResultDto deleted = await service.DeleteRequestAsync(new DeleteRequestParams(moved.RelativePath));
        Assert.True(deleted.Deleted);
        Assert.Empty(deleted.Snapshot.Requests);
        Assert.Empty(session.CurrentWorkspace!.Requests);
    }

    [Fact]
    public async Task OperationsWithoutWorkspace_ShouldThrowWorkspaceNotOpen()
    {
        using var appDir = new TempDirectory();
        using var repository = new WorkspaceRepository();
        using var globalStore = new GlobalConfigStore(baseDirectory: appDir.FullPath);
        using var tracker = new ExecutionTracker();
        using var session = new WorkspaceSession(
            repository,
            globalStore,
            new FakeWorkspaceWatcherFactory(),
            new InMemoryResponseStore(),
            tracker);
        var service = new WorkspaceService(session, repository, new FakeNativeDialogService());

        var ex = await Assert.ThrowsAsync<ApplicationErrorException>(() =>
            service.SaveRequestAsync(new SaveRequestParams(new RequestDto
            {
                Id = "req-1",
                Name = "Test",
                UrlTemplate = "https://api.test"
            })));

        Assert.Equal(IpcErrorCodes.WorkspaceNotOpen, ex.Code);
    }

    [Fact]
    public async Task SaveGlobalConfigAsync_ShouldPreserveRecentWorkspacesUnlessExplicitlyReplaced()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        using var repository = new WorkspaceRepository();
        using var globalStore = new GlobalConfigStore(baseDirectory: appDir.FullPath);
        using var tracker = new ExecutionTracker();
        using var session = new WorkspaceSession(
            repository,
            globalStore,
            new FakeWorkspaceWatcherFactory(),
            new InMemoryResponseStore(),
            tracker);
        var service = new WorkspaceService(session, repository, new FakeNativeDialogService());

        await service.InitializeWorkspaceAsync(new InitializeWorkspaceParams(wsDir.FullPath, "Recent Preserve WS"));

        GlobalConfigDto preserved = await service.SaveGlobalConfigAsync(new SaveGlobalConfigParams(
            new GlobalConfigDto(
                [new VariableItemDto("globalKey", "globalVal")],
                RecentWorkspaces: []),
            ReplaceRecentWorkspaces: false));

        RecentWorkspaceDto recent = Assert.Single(preserved.RecentWorkspaces);
        Assert.Equal("Recent Preserve WS", recent.Name);

        GlobalConfigDto cleared = await service.SaveGlobalConfigAsync(new SaveGlobalConfigParams(
            new GlobalConfigDto(
                [new VariableItemDto("globalKey", "globalVal")],
                RecentWorkspaces: []),
            ReplaceRecentWorkspaces: true));

        Assert.Empty(cleared.RecentWorkspaces);
    }

    [Fact]
    public async Task AutoReopenLastActiveWorkspace_ShouldReopenOnRestartAndClearOnExplicitClose()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        using (var repo1 = new WorkspaceRepository())
        using (var global1 = new GlobalConfigStore(baseDirectory: appDir.FullPath))
        using (var tracker1 = new ExecutionTracker())
        using (var session1 = new WorkspaceSession(
            repo1,
            global1,
            new FakeWorkspaceWatcherFactory(),
            new InMemoryResponseStore(),
            tracker1))
        {
            var service1 = new WorkspaceService(session1, repo1, new FakeNativeDialogService());
            await service1.InitializeWorkspaceAsync(new InitializeWorkspaceParams(wsDir.FullPath, "Persistent WS"));
        }

        // Fresh session simulates reopening the app without calling CloseWorkspaceAsync.
        using (var repo2 = new WorkspaceRepository())
        using (var global2 = new GlobalConfigStore(baseDirectory: appDir.FullPath))
        using (var tracker2 = new ExecutionTracker())
        using (var session2 = new WorkspaceSession(
            repo2,
            global2,
            new FakeWorkspaceWatcherFactory(),
            new InMemoryResponseStore(),
            tracker2))
        {
            var service2 = new WorkspaceService(session2, repo2, new FakeNativeDialogService());
            BootstrapDto boot = await service2.GetBootstrapAsync();

            Assert.NotNull(boot.ActiveWorkspace);
            Assert.Equal("Persistent WS", boot.ActiveWorkspace.Config.Name);
            Assert.Null(boot.StartupWarning);

            await service2.CloseWorkspaceAsync();
        }

        // Next restart after explicit Close must stay on the empty workspace screen.
        using (var repo3 = new WorkspaceRepository())
        using (var global3 = new GlobalConfigStore(baseDirectory: appDir.FullPath))
        using (var tracker3 = new ExecutionTracker())
        using (var session3 = new WorkspaceSession(
            repo3,
            global3,
            new FakeWorkspaceWatcherFactory(),
            new InMemoryResponseStore(),
            tracker3))
        {
            var service3 = new WorkspaceService(session3, repo3, new FakeNativeDialogService());
            BootstrapDto boot = await service3.GetBootstrapAsync();

            Assert.Null(boot.ActiveWorkspace);
            Assert.Null(boot.GlobalConfig.LastActiveWorkspacePath);
            Assert.Null(boot.StartupWarning);
        }
    }

    [Fact]
    public async Task GetBootstrapAsync_WhenLastActiveWorkspaceMissing_ShouldClearAndReturnWarning()
    {
        using var appDir = new TempDirectory();
        using var globalStore = new GlobalConfigStore(baseDirectory: appDir.FullPath);
        string missingPath = Path.Combine(appDir.FullPath, "does-not-exist-ws");

        await globalStore.SaveAsync(new Senda.Core.Domain.GlobalConfig
        {
            LastActiveWorkspacePath = missingPath
        });

        using var repo = new WorkspaceRepository();
        using var tracker = new ExecutionTracker();
        using var session = new WorkspaceSession(
            repo,
            globalStore,
            new FakeWorkspaceWatcherFactory(),
            new InMemoryResponseStore(),
            tracker);
        var service = new WorkspaceService(session, repo, new FakeNativeDialogService());

        BootstrapDto boot = await service.GetBootstrapAsync();

        Assert.Null(boot.ActiveWorkspace);
        Assert.Null(boot.GlobalConfig.LastActiveWorkspacePath);
        Assert.False(string.IsNullOrWhiteSpace(boot.StartupWarning));
    }
}

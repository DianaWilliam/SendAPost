using Senda.Application.Caching;
using Senda.Application.Contracts;
using Senda.Application.Execution;
using Senda.Application.Ipc;
using Senda.Application.Services;
using Senda.Application.State;
using Senda.Core.Domain;
using Senda.Persistence.Repositories;

namespace Senda.Application.Tests;

public sealed class WorkspaceSettingsAndCleanupTests
{
    private sealed class FakeShellExplorerService : IShellExplorerService
    {
        public string? LastOpenedPath { get; private set; }

        public Task OpenDirectoryAsync(string directoryPath, CancellationToken cancellationToken = default)
        {
            LastOpenedPath = directoryPath;
            return Task.CompletedTask;
        }
    }

    [Fact]
    public async Task GetBootstrapAsync_PrunesMissingRecentWorkspaces_AndRespectsReopenSetting()
    {
        string tempRoot = Path.Combine(Path.GetTempPath(), $"senda-ws-clean-{Guid.NewGuid():N}");
        string configDir = Path.Combine(tempRoot, "config");
        string validWsDir = Path.Combine(tempRoot, "valid-ws");
        string deletedWsDir = Path.Combine(tempRoot, "deleted-ws");
        Directory.CreateDirectory(configDir);
        Directory.CreateDirectory(validWsDir);

        try
        {
            using var repo = new WorkspaceRepository();
            await repo.InitializeAsync(validWsDir, "Valid Workspace");

            using var configStore = new GlobalConfigStore(baseDirectory: configDir);
            await configStore.SaveAsync(new GlobalConfig
            {
                LastActiveWorkspacePath = validWsDir,
                RecentWorkspaces =
                [
                    new RecentWorkspaceEntry("Valid Workspace", validWsDir, DateTimeOffset.UtcNow),
                    new RecentWorkspaceEntry("Deleted Workspace", deletedWsDir, DateTimeOffset.UtcNow.AddDays(-1))
                ],
                Settings = new AppSettings
                {
                    General = new GeneralSettings { ReopenLastWorkspace = false }
                }
            });

            var responses = new InMemoryResponseStore();
            using var tracker = new ExecutionTracker();
            using var session = new WorkspaceSession(repo, configStore, new FakeWorkspaceWatcherFactory(), responses, tracker);
            var explorer = new FakeShellExplorerService();
            var service = new WorkspaceService(session, repo, new FakeNativeDialogService(), explorer);

            BootstrapDto boot = await service.GetBootstrapAsync();

            Assert.Null(boot.ActiveWorkspace);
            Assert.Single(boot.GlobalConfig.RecentWorkspaces);
            Assert.Equal(validWsDir, boot.GlobalConfig.RecentWorkspaces[0].RootPath);

            // Open valid workspace in explorer succeeds
            OpenInExplorerResultDto opened = await service.OpenWorkspaceInExplorerAsync(new OpenInExplorerParams(validWsDir));
            Assert.True(opened.Opened);
            Assert.Equal(Path.GetFullPath(validWsDir), explorer.LastOpenedPath);

            // Arbitrary path not in recents/active is rejected
            await Assert.ThrowsAsync<ApplicationErrorException>(() =>
                service.OpenWorkspaceInExplorerAsync(new OpenInExplorerParams(Path.GetTempPath())));

            // Remove recent manually
            GlobalConfigDto afterRemove = await service.RemoveRecentWorkspaceAsync(new RemoveRecentWorkspaceParams(validWsDir));
            Assert.Empty(afterRemove.RecentWorkspaces);
        }
        finally
        {
            Directory.Delete(tempRoot, recursive: true);
        }
    }

    [Fact]
    public async Task SaveAppSettingsAsync_ValidatesAndPersists()
    {
        string tempRoot = Path.Combine(Path.GetTempPath(), $"senda-ws-set-{Guid.NewGuid():N}");
        Directory.CreateDirectory(tempRoot);
        try
        {
            using var repo = new WorkspaceRepository();
            using var configStore = new GlobalConfigStore(baseDirectory: tempRoot);
            var responses = new InMemoryResponseStore();
            using var tracker = new ExecutionTracker();
            using var session = new WorkspaceSession(repo, configStore, new FakeWorkspaceWatcherFactory(), responses, tracker);
            var service = new WorkspaceService(session, repo, new FakeNativeDialogService(), new FakeShellExplorerService());

            AppSettingsDto validSettings = ContractMapper.ToDto(AppSettings.Default);
            validSettings = validSettings with
            {
                Appearance = validSettings.Appearance with
                {
                    ActiveThemeId = "nord",
                    UiFontFamily = "system",
                    UiFontSize = 16,
                    EditorFontFamily = "fira-code",
                    EditorFontSize = 15
                }
            };

            GlobalConfigDto saved = await service.SaveAppSettingsAsync(new SaveAppSettingsParams(validSettings));
            Assert.NotNull(saved.Settings);
            Assert.Equal("nord", saved.Settings.Appearance.ActiveThemeId);
            Assert.Equal("system", saved.Settings.Appearance.UiFontFamily);
            Assert.Equal(16, saved.Settings.Appearance.UiFontSize);
            Assert.Equal("fira-code", saved.Settings.Appearance.EditorFontFamily);
            Assert.Equal(15, saved.Settings.Appearance.EditorFontSize);

            AppSettingsDto invalidEditorFontSize = validSettings with
            {
                Appearance = validSettings.Appearance with { EditorFontSize = 42 }
            };

            ApplicationErrorException ex = await Assert.ThrowsAsync<ApplicationErrorException>(() =>
                service.SaveAppSettingsAsync(new SaveAppSettingsParams(invalidEditorFontSize)));
            Assert.Equal(IpcErrorCodes.InvalidParams, ex.Code);

            AppSettingsDto invalidUiFontSize = validSettings with
            {
                Appearance = validSettings.Appearance with { UiFontSize = 20 }
            };

            ex = await Assert.ThrowsAsync<ApplicationErrorException>(() =>
                service.SaveAppSettingsAsync(new SaveAppSettingsParams(invalidUiFontSize)));
            Assert.Equal(IpcErrorCodes.InvalidParams, ex.Code);

            AppSettingsDto invalidUiFontFamily = validSettings with
            {
                Appearance = validSettings.Appearance with { UiFontFamily = "comic-sans" }
            };

            ex = await Assert.ThrowsAsync<ApplicationErrorException>(() =>
                service.SaveAppSettingsAsync(new SaveAppSettingsParams(invalidUiFontFamily)));
            Assert.Equal(IpcErrorCodes.InvalidParams, ex.Code);

            AppSettingsDto invalidEditorFontFamily = validSettings with
            {
                Appearance = validSettings.Appearance with { EditorFontFamily = "comic-mono" }
            };

            ex = await Assert.ThrowsAsync<ApplicationErrorException>(() =>
                service.SaveAppSettingsAsync(new SaveAppSettingsParams(invalidEditorFontFamily)));
            Assert.Equal(IpcErrorCodes.InvalidParams, ex.Code);
        }
        finally
        {
            Directory.Delete(tempRoot, recursive: true);
        }
    }

    [Fact]
    public async Task SaveAppSettingsAsync_PersistsPtBrAndNormalizesInvalidLanguage()
    {
        string tempRoot = Path.Combine(Path.GetTempPath(), $"senda-ws-lang-{Guid.NewGuid():N}");
        Directory.CreateDirectory(tempRoot);
        try
        {
            using var repo = new WorkspaceRepository();
            using var configStore = new GlobalConfigStore(baseDirectory: tempRoot);
            var responses = new InMemoryResponseStore();
            using var tracker = new ExecutionTracker();
            using var session = new WorkspaceSession(repo, configStore, new FakeWorkspaceWatcherFactory(), responses, tracker);
            var service = new WorkspaceService(session, repo, new FakeNativeDialogService(), new FakeShellExplorerService());

            AppSettingsDto ptBrSettings = ContractMapper.ToDto(AppSettings.Default) with
            {
                Language = "pt-BR"
            };

            GlobalConfigDto savedPtBr = await service.SaveAppSettingsAsync(new SaveAppSettingsParams(ptBrSettings));
            Assert.NotNull(savedPtBr.Settings);
            Assert.Equal("pt-BR", savedPtBr.Settings.Language);

            GlobalConfig reloadedPtBr = await configStore.LoadAsync();
            Assert.Equal("pt-BR", reloadedPtBr.Settings.Language);

            AppSettingsDto invalidLangSettings = ContractMapper.ToDto(AppSettings.Default) with
            {
                Language = "fr-FR"
            };

            GlobalConfigDto savedInvalid = await service.SaveAppSettingsAsync(new SaveAppSettingsParams(invalidLangSettings));
            Assert.NotNull(savedInvalid.Settings);
            Assert.Equal("en", savedInvalid.Settings.Language);

            GlobalConfig reloadedInvalid = await configStore.LoadAsync();
            Assert.Equal("en", reloadedInvalid.Settings.Language);
        }
        finally
        {
            Directory.Delete(tempRoot, recursive: true);
        }
    }
}

using System.Collections.Concurrent;
using System.Diagnostics;
using Senda.Application.Caching;
using Senda.Application.Contracts;
using Senda.Application.Execution;
using Senda.Application.Ipc;
using Senda.Application.Services;
using Senda.Application.State;
using Senda.Persistence.Repositories;

namespace Senda.Application.Tests.Services;

public sealed class TerminalServiceTests
{
    [Fact]
    public async Task ExecuteAsync_ShouldStreamStdoutAndCompleteWithZeroExitCode()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();
        using var host = await CreateHostAsync(appDir.FullPath, wsDir.FullPath);

        var outputLines = new ConcurrentQueue<TerminalOutputLineDto>();
        var completedTcs = new TaskCompletionSource<TerminalCompletedEventDto>(TaskCreationOptions.RunContinuationsAsynchronously);

        host.Terminal.NotificationProduced += (_, args) =>
        {
            if (args.Payload is TerminalOutputEventDto output)
            {
                foreach (TerminalOutputLineDto line in output.Lines)
                {
                    outputLines.Enqueue(line);
                }
            }
            else if (args.Payload is TerminalCompletedEventDto completed)
            {
                completedTcs.TrySetResult(completed);
            }
        };

        ExecuteTerminalCommandResultDto started = await host.Terminal.ExecuteAsync(
            new ExecuteTerminalCommandParams("echo \"hello senda terminal\""));

        TerminalCompletedEventDto done = await completedTcs.Task.WaitAsync(TimeSpan.FromSeconds(10));

        Assert.Equal(started.CommandId, done.CommandId);
        Assert.False(done.Canceled);
        Assert.False(done.TimedOut);
        Assert.Equal(0, done.ExitCode);
        Assert.Contains(outputLines, l => l.Text.Contains("hello senda terminal", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ExecuteAsync_WhenCommandAlreadyRunning_ShouldThrowConflictAndAllowCancel()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();
        using var host = await CreateHostAsync(appDir.FullPath, wsDir.FullPath);

        var completedTcs = new TaskCompletionSource<TerminalCompletedEventDto>(TaskCreationOptions.RunContinuationsAsynchronously);
        host.Terminal.NotificationProduced += (_, args) =>
        {
            if (args.Payload is TerminalCompletedEventDto completed)
            {
                completedTcs.TrySetResult(completed);
            }
        };

        string sleepCommand = OperatingSystem.IsWindows()
            ? "Start-Sleep -Seconds 30"
            : "sleep 30";

        ExecuteTerminalCommandResultDto started = await host.Terminal.ExecuteAsync(
            new ExecuteTerminalCommandParams(sleepCommand));

        ApplicationErrorException conflict = await Assert.ThrowsAsync<ApplicationErrorException>(() =>
            host.Terminal.ExecuteAsync(new ExecuteTerminalCommandParams("echo second")));
        Assert.Equal(IpcErrorCodes.Conflict, conflict.Code);

        CancelTerminalCommandResultDto cancelResult = host.Terminal.Cancel(
            new CancelTerminalCommandParams(started.CommandId));
        Assert.True(cancelResult.Canceled);

        TerminalCompletedEventDto done = await completedTcs.Task.WaitAsync(TimeSpan.FromSeconds(10));
        Assert.True(done.Canceled);
    }

    [Fact]
    public async Task GetGitStatusAsync_ShouldReportNonGitFolderGracefully()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();
        using var host = await CreateHostAsync(appDir.FullPath, wsDir.FullPath);

        GitStatusResultDto status = await host.Terminal.GetGitStatusAsync();

        Assert.False(status.IsGitRepository);
        Assert.Null(status.Branch);
    }

    [Fact]
    public async Task GetGitStatusAsync_InGitRepository_ShouldDetectBranchAndUntrackedFile()
    {
        if (!await IsGitAvailableAsync())
        {
            return;
        }

        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();
        await RunGitInitAsync(wsDir.FullPath);
        await File.WriteAllTextAsync(Path.Combine(wsDir.FullPath, "notes.txt"), "hello");

        using var host = await CreateHostAsync(appDir.FullPath, wsDir.FullPath);
        GitStatusResultDto status = await host.Terminal.GetGitStatusAsync();

        Assert.True(status.IsGitRepository);
        Assert.False(string.IsNullOrWhiteSpace(status.Branch));
        Assert.True(status.UntrackedCount >= 1);
    }

    [Fact]
    public void ParseGitPorcelainV2_ShouldParseBranchAheadBehindAndCounts()
    {
        string sample = """
        # branch.oid 0123456789abcdef
        # branch.head feature/terminal
        # branch.ab +2 -1
        1 M. N... 100644 100644 100644 aaa bbb staged.json
        1 .M N... 100644 100644 100644 aaa bbb unstaged.json
        1 MM N... 100644 100644 100644 aaa bbb both.json
        ? untracked.json
        """;

        GitStatusResultDto parsed = TerminalService.ParseGitPorcelainV2(sample);

        Assert.True(parsed.IsGitRepository);
        Assert.Equal("feature/terminal", parsed.Branch);
        Assert.False(parsed.IsDetached);
        Assert.Equal(2, parsed.Ahead);
        Assert.Equal(1, parsed.Behind);
        Assert.Equal(2, parsed.StagedCount);
        Assert.Equal(2, parsed.UnstagedCount);
        Assert.Equal(1, parsed.UntrackedCount);
    }

    private static async Task<TerminalTestHost> CreateHostAsync(string appDir, string wsDir)
    {
        var repository = new WorkspaceRepository();
        var globalStore = new GlobalConfigStore(baseDirectory: appDir);
        var tracker = new ExecutionTracker();
        var session = new WorkspaceSession(
            repository,
            globalStore,
            new FakeWorkspaceWatcherFactory(),
            new InMemoryResponseStore(),
            tracker);
        await session.InitializeWorkspaceAsync(wsDir, "Terminal WS");
        var terminal = new TerminalService(session, tracker, batchFlushInterval: TimeSpan.FromMilliseconds(20));

        return new TerminalTestHost(repository, globalStore, tracker, session, terminal);
    }

    private static async Task<bool> IsGitAvailableAsync()
    {
        try
        {
            using var process = Process.Start(new ProcessStartInfo
            {
                FileName = "git",
                Arguments = "--version",
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true
            });
            if (process is null)
            {
                return false;
            }
            await process.WaitForExitAsync();
            return process.ExitCode == 0;
        }
        catch (Exception)
        {
            return false;
        }
    }

    private static async Task RunGitInitAsync(string directory)
    {
        using var process = Process.Start(new ProcessStartInfo
        {
            FileName = "git",
            Arguments = "init",
            WorkingDirectory = directory,
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true
        });
        Assert.NotNull(process);
        await process.WaitForExitAsync();
        Assert.Equal(0, process.ExitCode);
    }

    private sealed class TerminalTestHost(
        WorkspaceRepository repository,
        GlobalConfigStore globalStore,
        ExecutionTracker tracker,
        WorkspaceSession session,
        TerminalService terminal) : IDisposable
    {
        public TerminalService Terminal => terminal;

        public void Dispose()
        {
            terminal.Dispose();
            session.Dispose();
            tracker.Dispose();
            globalStore.Dispose();
            repository.Dispose();
        }
    }
}

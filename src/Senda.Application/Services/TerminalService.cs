using System.ComponentModel;
using System.Diagnostics;
using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Text;
using System.Threading.Channels;
using Senda.Application.Contracts;
using Senda.Application.Execution;
using Senda.Application.Ipc;
using Senda.Application.State;
using Senda.Core.Domain;
using Senda.Persistence.Repositories;

namespace Senda.Application.Services;

public sealed class TerminalNotificationEventArgs(string eventName, object payload) : EventArgs
{
    public string EventName { get; } = eventName;
    public object Payload { get; } = payload;
}

public interface ITerminalService : IDisposable
{
    event EventHandler<TerminalNotificationEventArgs>? NotificationProduced;

    Task<ExecuteTerminalCommandResultDto> ExecuteAsync(
        ExecuteTerminalCommandParams request,
        CancellationToken cancellationToken = default);

    CancelTerminalCommandResultDto Cancel(CancelTerminalCommandParams request);

    void CancelActiveCommand();

    Task<GitStatusResultDto> GetGitStatusAsync(CancellationToken cancellationToken = default);
}

public sealed class TerminalService : ITerminalService
{
    private const int DefaultTimeoutMs = 300_000;
    private const int MinTimeoutMs = 1_000;
    private const int MaxTimeoutMs = 600_000;
    private const int DefaultMaxBatchLines = 64;
    private const int DefaultMaxOutputBytes = 2 * 1024 * 1024;
    private const int ChannelCapacity = 256;
    private const string TrackerPrefix = "terminal:";
    private static readonly TimeSpan DefaultBatchFlushInterval = TimeSpan.FromMilliseconds(50);
    private static readonly TimeSpan GitStatusTimeout = TimeSpan.FromSeconds(3);
    private static readonly string? CachedWindowsPowerShellPath = ResolveWindowsShellPath();

    private readonly IWorkspaceSession _session;
    private readonly IExecutionTracker _executionTracker;
    private readonly TimeSpan _batchFlushInterval;
    private readonly int _maxBatchLines;
    private readonly int _maxOutputBytes;
    private readonly Action<string>? _errorLogger;
    private readonly Lock _sync = new();
    private readonly CancellationTokenSource _disposeCts = new();

    private ActiveCommandRecord? _activeCommand;
    private int _disposed;

    public TerminalService(
        IWorkspaceSession session,
        IExecutionTracker executionTracker,
        TimeSpan? batchFlushInterval = null,
        int maxBatchLines = DefaultMaxBatchLines,
        int maxOutputBytes = DefaultMaxOutputBytes,
        Action<string>? errorLogger = null)
    {
        ArgumentNullException.ThrowIfNull(session);
        ArgumentNullException.ThrowIfNull(executionTracker);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxBatchLines, 1);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxOutputBytes, 1024);

        TimeSpan effectiveInterval = batchFlushInterval ?? DefaultBatchFlushInterval;
        if (effectiveInterval <= TimeSpan.Zero)
        {
            throw new ArgumentOutOfRangeException(nameof(batchFlushInterval), "Batch flush interval must be positive.");
        }

        _session = session;
        _executionTracker = executionTracker;
        _batchFlushInterval = effectiveInterval;
        _maxBatchLines = maxBatchLines;
        _maxOutputBytes = maxOutputBytes;
        _errorLogger = errorLogger;
    }

    public event EventHandler<TerminalNotificationEventArgs>? NotificationProduced;

    public Task<ExecuteTerminalCommandResultDto> ExecuteAsync(
        ExecuteTerminalCommandParams request,
        CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        ArgumentNullException.ThrowIfNull(request);

        if (string.IsNullOrWhiteSpace(request.Command))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'command' is required.");
        }

        WorkspaceSnapshot workspace = EnsureOpenWorkspace();
        string workingDirectory = workspace.RootPath;
        int timeoutMs = Math.Clamp(request.TimeoutMs ?? DefaultTimeoutMs, MinTimeoutMs, MaxTimeoutMs);

        string commandId = Guid.NewGuid().ToString("N");
        string trackerId = TrackerPrefix + commandId;
        (string shellName, ProcessStartInfo startInfo) = BuildShellStartInfo(workingDirectory, request.Command);

        CancellationTokenSource trackerCts = _executionTracker.Register(trackerId, _disposeCts.Token);
        var timeoutCts = new CancellationTokenSource(timeoutMs);
        var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(trackerCts.Token, timeoutCts.Token);
        var process = new Process
        {
            StartInfo = startInfo,
            EnableRaisingEvents = true
        };

        var record = new ActiveCommandRecord(commandId, trackerId, trackerCts, timeoutCts, linkedCts, process);

        lock (_sync)
        {
            if (Volatile.Read(ref _disposed) != 0)
            {
                CleanupFailedStart(record);
                throw new ObjectDisposedException(nameof(TerminalService));
            }

            if (_activeCommand is not null)
            {
                CleanupFailedStart(record);
                throw new ApplicationErrorException(
                    IpcErrorCodes.Conflict,
                    "A terminal command is already running.");
            }

            _activeCommand = record;
        }

        try
        {
            if (!process.Start())
            {
                throw new InvalidOperationException($"Failed to start shell '{shellName}'.");
            }

            try
            {
                process.StandardInput.Close();
            }
            catch (IOException)
            {
                // Process may have exited immediately.
            }
            catch (InvalidOperationException)
            {
            }
        }
        catch (Exception ex) when (ex is Win32Exception or InvalidOperationException or IOException)
        {
            lock (_sync)
            {
                if (ReferenceEquals(_activeCommand, record))
                {
                    _activeCommand = null;
                }
            }

            CleanupFailedStart(record);
            throw new ApplicationErrorException(
                IpcErrorCodes.InternalError,
                $"Could not start shell '{shellName}': {ex.Message}",
                innerException: ex);
        }

        _ = Task.Run(() => RunCommandLoopAsync(record), CancellationToken.None);

        return Task.FromResult(new ExecuteTerminalCommandResultDto(commandId, workingDirectory, shellName));
    }

    public CancelTerminalCommandResultDto Cancel(CancelTerminalCommandParams request)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (string.IsNullOrWhiteSpace(request.CommandId))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'commandId' is required.");
        }

        ActiveCommandRecord? target;
        lock (_sync)
        {
            target = _activeCommand is not null &&
                string.Equals(_activeCommand.CommandId, request.CommandId, StringComparison.Ordinal)
                ? _activeCommand
                : null;
        }

        if (target is null)
        {
            return new CancelTerminalCommandResultDto(false);
        }

        CancelRecord(target);
        return new CancelTerminalCommandResultDto(true);
    }

    public void CancelActiveCommand()
    {
        ActiveCommandRecord? target;
        lock (_sync)
        {
            target = _activeCommand;
        }

        if (target is not null)
        {
            CancelRecord(target);
        }
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Git detection is best-effort and must gracefully report non-repository when git fails.")]
    public async Task<GitStatusResultDto> GetGitStatusAsync(CancellationToken cancellationToken = default)
    {
        ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) != 0, this);
        WorkspaceSnapshot workspace = EnsureOpenWorkspace();

        var startInfo = new ProcessStartInfo
        {
            FileName = "git",
            WorkingDirectory = workspace.RootPath,
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            RedirectStandardInput = true,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };
        startInfo.ArgumentList.Add("status");
        startInfo.ArgumentList.Add("--porcelain=v2");
        startInfo.ArgumentList.Add("--branch");
        startInfo.Environment["GIT_TERMINAL_PROMPT"] = "0";
        startInfo.Environment["GIT_PAGER"] = "cat";

        using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, _disposeCts.Token);
        timeoutCts.CancelAfter(GitStatusTimeout);

        try
        {
            using var process = new Process { StartInfo = startInfo };
            if (!process.Start())
            {
                return NotAGitRepository();
            }

            try
            {
                process.StandardInput.Close();
            }
            catch (Exception)
            {
                // Best-effort close.
            }

            Task<string> stdoutTask = process.StandardOutput.ReadToEndAsync(timeoutCts.Token);
            Task<string> stderrTask = process.StandardError.ReadToEndAsync(timeoutCts.Token);

            await process.WaitForExitAsync(timeoutCts.Token).ConfigureAwait(false);
            string stdout = await stdoutTask.ConfigureAwait(false);
            _ = await stderrTask.ConfigureAwait(false);

            if (process.ExitCode != 0)
            {
                return NotAGitRepository();
            }

            return ParseGitPorcelainV2(stdout);
        }
        catch (Exception ex)
        {
            _errorLogger?.Invoke($"TerminalService git status check failed ({ex.GetType().Name}): {ex.Message}");
            return NotAGitRepository();
        }
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0)
        {
            return;
        }

        CancelActiveCommand();

        try
        {
            _disposeCts.Cancel();
        }
        catch (ObjectDisposedException)
        {
        }

        _disposeCts.Dispose();
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Background process runner must always release state and emit terminal completed event.")]
    private async Task RunCommandLoopAsync(ActiveCommandRecord record)
    {
        var stopwatch = Stopwatch.StartNew();
        var channel = Channel.CreateBounded<TerminalOutputLineDto>(
            new BoundedChannelOptions(ChannelCapacity)
            {
                FullMode = BoundedChannelFullMode.Wait,
                SingleReader = true,
                SingleWriter = false
            });

        var outputBudget = new OutputBudget(_maxOutputBytes);
        int? exitCode = null;
        string? errorMessage = null;

        using CancellationTokenRegistration killRegistration = record.LinkedCts.Token.Register(() =>
        {
            TryKillProcessTree(record.Process);
        });

        Task consumerTask = ConsumeOutputAsync(record.CommandId, channel.Reader, () => outputBudget.IsTruncated);

        try
        {
            Task stdoutTask = PumpStreamAsync(
                record.Process.StandardOutput,
                "stdout",
                channel.Writer,
                outputBudget,
                CancellationToken.None);

            Task stderrTask = PumpStreamAsync(
                record.Process.StandardError,
                "stderr",
                channel.Writer,
                outputBudget,
                CancellationToken.None);

            await record.Process.WaitForExitAsync(CancellationToken.None).ConfigureAwait(false);
            await Task.WhenAll(stdoutTask, stderrTask).ConfigureAwait(false);
            exitCode = record.Process.ExitCode;
        }
        catch (Exception ex)
        {
            errorMessage = ex.Message;
        }
        finally
        {
            channel.Writer.TryComplete();
            try
            {
                await consumerTask.ConfigureAwait(false);
            }
            catch (Exception)
            {
                // Keep shutdown resilient.
            }

            stopwatch.Stop();

            bool timedOut = record.TimeoutCts.IsCancellationRequested && !record.CanceledByUser;
            bool canceled = record.CanceledByUser || (record.TrackerCts.IsCancellationRequested && !timedOut);

            lock (_sync)
            {
                if (ReferenceEquals(_activeCommand, record))
                {
                    _activeCommand = null;
                }
            }

            _executionTracker.Complete(record.TrackerId, record.TrackerCts);
            record.LinkedCts.Dispose();
            record.TimeoutCts.Dispose();
            record.Process.Dispose();

            PublishNotification(
                IpcEventNames.TerminalCompleted,
                new TerminalCompletedEventDto(
                    record.CommandId,
                    canceled || timedOut ? null : exitCode,
                    canceled,
                    timedOut,
                    stopwatch.ElapsedMilliseconds,
                    errorMessage));
        }
    }

    private static async Task PumpStreamAsync(
        StreamReader reader,
        string streamName,
        ChannelWriter<TerminalOutputLineDto> writer,
        OutputBudget outputBudget,
        CancellationToken cancellationToken)
    {
        try
        {
            while (true)
            {
                string? line = await reader.ReadLineAsync(cancellationToken).ConfigureAwait(false);
                if (line is null)
                {
                    break;
                }

                int lineBytes = Encoding.UTF8.GetByteCount(line) + 1;
                if (!outputBudget.TryConsume(lineBytes, out bool justTruncated))
                {
                    if (justTruncated)
                    {
                        await writer.WriteAsync(
                            new TerminalOutputLineDto("stderr", "[Output truncated: limit of 2 MB reached]", DateTimeOffset.UtcNow),
                            cancellationToken).ConfigureAwait(false);
                    }

                    continue;
                }

                await writer.WriteAsync(
                    new TerminalOutputLineDto(streamName, line, DateTimeOffset.UtcNow),
                    cancellationToken).ConfigureAwait(false);
            }
        }
        catch (IOException)
        {
            // Stream closed during process shutdown.
        }
        catch (ObjectDisposedException)
        {
        }
        catch (ChannelClosedException)
        {
        }
    }

    private async Task ConsumeOutputAsync(
        string commandId,
        ChannelReader<TerminalOutputLineDto> reader,
        Func<bool> isTruncated)
    {
        var batch = new List<TerminalOutputLineDto>(_maxBatchLines);
        using var timer = new PeriodicTimer(_batchFlushInterval);
        Task<bool> waitToReadTask = reader.WaitToReadAsync().AsTask();
        Task<bool> tickTask = timer.WaitForNextTickAsync().AsTask();

        while (true)
        {
            Task completed = await Task.WhenAny(waitToReadTask, tickTask).ConfigureAwait(false);

            if (completed == waitToReadTask)
            {
                bool hasMore = await waitToReadTask.ConfigureAwait(false);
                if (!hasMore)
                {
                    FlushBatch(commandId, batch, isTruncated());
                    break;
                }

                while (batch.Count < _maxBatchLines && reader.TryRead(out TerminalOutputLineDto? item))
                {
                    batch.Add(item);
                }

                if (batch.Count >= _maxBatchLines)
                {
                    FlushBatch(commandId, batch, isTruncated());
                }

                waitToReadTask = reader.WaitToReadAsync().AsTask();
            }
            else
            {
                _ = await tickTask.ConfigureAwait(false);
                FlushBatch(commandId, batch, isTruncated());
                tickTask = timer.WaitForNextTickAsync().AsTask();
            }
        }
    }

    private void FlushBatch(string commandId, List<TerminalOutputLineDto> batch, bool truncated)
    {
        if (batch.Count == 0)
        {
            return;
        }

        TerminalOutputLineDto[] snapshot = [.. batch];
        batch.Clear();
        PublishNotification(
            IpcEventNames.TerminalOutput,
            new TerminalOutputEventDto(commandId, snapshot, truncated));
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Push notification listeners must not destabilize the terminal runner.")]
    private void PublishNotification(string eventName, object payload)
    {
        try
        {
            NotificationProduced?.Invoke(this, new TerminalNotificationEventArgs(eventName, payload));
        }
        catch (Exception ex)
        {
            _errorLogger?.Invoke($"TerminalService notification '{eventName}' failed ({ex.GetType().Name}): {ex.Message}");
        }
    }

    private void CancelRecord(ActiveCommandRecord record)
    {
        record.MarkCanceledByUser();
        _executionTracker.TryCancel(record.TrackerId);
        TryKillProcessTree(record.Process);
    }

    private void CleanupFailedStart(ActiveCommandRecord record)
    {
        _executionTracker.Complete(record.TrackerId, record.TrackerCts);
        record.LinkedCts.Dispose();
        record.TimeoutCts.Dispose();
        record.Process.Dispose();
    }

    private WorkspaceSnapshot EnsureOpenWorkspace()
    {
        WorkspaceSnapshot? current = _session.CurrentWorkspace;
        if (current is null)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.WorkspaceNotOpen,
                "No workspace is currently open.");
        }

        return current;
    }

    private static (string ShellName, ProcessStartInfo StartInfo) BuildShellStartInfo(string workingDirectory, string command)
    {
        var startInfo = new ProcessStartInfo
        {
            WorkingDirectory = workingDirectory,
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            RedirectStandardInput = true,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };

        startInfo.Environment["GIT_PAGER"] = "cat";
        startInfo.Environment["PAGER"] = "cat";
        startInfo.Environment["GIT_TERMINAL_PROMPT"] = "0";
        startInfo.Environment["TERM"] = "dumb";
        startInfo.Environment["NO_COLOR"] = "1";

        string shellName;
        if (OperatingSystem.IsWindows())
        {
            string executable = CachedWindowsPowerShellPath ?? "powershell.exe";
            shellName = Path.GetFileNameWithoutExtension(executable);
            string wrappedCommand =
                "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); " +
                "$OutputEncoding = [System.Text.UTF8Encoding]::new($false); " +
                command;
            string encoded = Convert.ToBase64String(Encoding.Unicode.GetBytes(wrappedCommand));

            startInfo.FileName = executable;
            startInfo.ArgumentList.Add("-NoLogo");
            startInfo.ArgumentList.Add("-NoProfile");
            startInfo.ArgumentList.Add("-NonInteractive");
            startInfo.ArgumentList.Add("-ExecutionPolicy");
            startInfo.ArgumentList.Add("Bypass");
            startInfo.ArgumentList.Add("-EncodedCommand");
            startInfo.ArgumentList.Add(encoded);
        }
        else
        {
            string executable = File.Exists("/bin/bash") ? "/bin/bash" : "/bin/sh";
            shellName = Path.GetFileName(executable);
            startInfo.FileName = executable;
            startInfo.ArgumentList.Add("-c");
            startInfo.ArgumentList.Add(command);
        }

        return (shellName, startInfo);
    }

    private static string? ResolveWindowsShellPath()
    {
        if (!OperatingSystem.IsWindows())
        {
            return null;
        }

        string? pathEnv = Environment.GetEnvironmentVariable("PATH");
        if (!string.IsNullOrWhiteSpace(pathEnv))
        {
            foreach (string entry in pathEnv.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                try
                {
                    string candidate = Path.Combine(entry, "pwsh.exe");
                    if (File.Exists(candidate))
                    {
                        return candidate;
                    }
                }
                catch (ArgumentException)
                {
                }
            }
        }

        return "powershell.exe";
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Killing an already-exited or inaccessible process tree must be best-effort.")]
    private void TryKillProcessTree(Process process)
    {
        try
        {
            if (!process.HasExited)
            {
                process.Kill(entireProcessTree: true);
            }
        }
        catch (Exception ex)
        {
            _errorLogger?.Invoke($"TerminalService failed to kill process tree ({ex.GetType().Name}): {ex.Message}");
        }
    }

    private static GitStatusResultDto NotAGitRepository()
    {
        return new GitStatusResultDto(false, null, 0, 0, 0, 0, 0, false);
    }

    public static GitStatusResultDto ParseGitPorcelainV2(string stdout)
    {
        ArgumentNullException.ThrowIfNull(stdout);

        string? branch = null;
        string? shortOid = null;
        bool isDetached = false;
        int ahead = 0;
        int behind = 0;
        int stagedCount = 0;
        int unstagedCount = 0;
        int untrackedCount = 0;

        using var reader = new StringReader(stdout);
        string? line;
        while ((line = reader.ReadLine()) is not null)
        {
            if (line.StartsWith("# branch.head ", StringComparison.Ordinal))
            {
                string head = line["# branch.head ".Length..].Trim();
                if (string.Equals(head, "(detached)", StringComparison.Ordinal))
                {
                    isDetached = true;
                }
                else
                {
                    branch = head;
                }
            }
            else if (line.StartsWith("# branch.oid ", StringComparison.Ordinal))
            {
                string oid = line["# branch.oid ".Length..].Trim();
                if (!string.Equals(oid, "(initial)", StringComparison.Ordinal) && oid.Length > 0)
                {
                    shortOid = oid.Length > 7 ? oid[..7] : oid;
                }
            }
            else if (line.StartsWith("# branch.ab ", StringComparison.Ordinal))
            {
                string ab = line["# branch.ab ".Length..].Trim();
                string[] parts = ab.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                foreach (string part in parts)
                {
                    if (part.StartsWith('+') &&
                        int.TryParse(part.AsSpan(1), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedAhead))
                    {
                        ahead = parsedAhead;
                    }
                    else if (part.StartsWith('-') &&
                        int.TryParse(part.AsSpan(1), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedBehind))
                    {
                        behind = parsedBehind;
                    }
                }
            }
            else if ((line.StartsWith("1 ", StringComparison.Ordinal) ||
                      line.StartsWith("2 ", StringComparison.Ordinal) ||
                      line.StartsWith("u ", StringComparison.Ordinal)) &&
                     line.Length >= 4)
            {
                if (line[2] != '.')
                {
                    stagedCount++;
                }

                if (line[3] != '.')
                {
                    unstagedCount++;
                }
            }
            else if (line.StartsWith("? ", StringComparison.Ordinal))
            {
                untrackedCount++;
            }
        }

        if (isDetached)
        {
            branch = shortOid ?? "HEAD";
        }

        return new GitStatusResultDto(
            true,
            branch,
            ahead,
            behind,
            stagedCount,
            unstagedCount,
            untrackedCount,
            isDetached);
    }

    private sealed class ActiveCommandRecord(
        string commandId,
        string trackerId,
        CancellationTokenSource trackerCts,
        CancellationTokenSource timeoutCts,
        CancellationTokenSource linkedCts,
        Process process)
    {
        private int _canceledByUser;

        public string CommandId { get; } = commandId;
        public string TrackerId { get; } = trackerId;
        public CancellationTokenSource TrackerCts { get; } = trackerCts;
        public CancellationTokenSource TimeoutCts { get; } = timeoutCts;
        public CancellationTokenSource LinkedCts { get; } = linkedCts;
        public Process Process { get; } = process;
        public bool CanceledByUser => Volatile.Read(ref _canceledByUser) != 0;

        public void MarkCanceledByUser()
        {
            Interlocked.Exchange(ref _canceledByUser, 1);
        }
    }

    private sealed class OutputBudget(int maxBytes)
    {
        private long _totalBytes;
        private int _truncated;

        public bool IsTruncated => Volatile.Read(ref _truncated) != 0;

        public bool TryConsume(int byteCount, out bool justTruncated)
        {
            long next = Interlocked.Add(ref _totalBytes, byteCount);
            if (next <= maxBytes)
            {
                justTruncated = false;
                return true;
            }

            justTruncated = Interlocked.Exchange(ref _truncated, 1) == 0;
            return false;
        }
    }
}

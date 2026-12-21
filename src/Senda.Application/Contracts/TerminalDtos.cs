namespace Senda.Application.Contracts;

public sealed record ExecuteTerminalCommandParams(
    string Command,
    int? TimeoutMs = null);

public sealed record ExecuteTerminalCommandResultDto(
    string CommandId,
    string WorkingDirectory,
    string Shell);

public sealed record CancelTerminalCommandParams(
    string CommandId);

public sealed record CancelTerminalCommandResultDto(
    bool Canceled);

public sealed record TerminalOutputLineDto(
    string Stream,
    string Text,
    DateTimeOffset TimestampUtc);

public sealed record TerminalOutputEventDto(
    string CommandId,
    IReadOnlyList<TerminalOutputLineDto> Lines,
    bool Truncated = false);

public sealed record TerminalCompletedEventDto(
    string CommandId,
    int? ExitCode,
    bool Canceled,
    bool TimedOut,
    long DurationMs,
    string? ErrorMessage = null);

public sealed record GitStatusResultDto(
    bool IsGitRepository,
    string? Branch,
    int Ahead,
    int Behind,
    int StagedCount,
    int UnstagedCount,
    int UntrackedCount,
    bool IsDetached);

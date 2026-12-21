using System.Text.Json;
using System.Text.Json.Serialization;

namespace Senda.Application.Ipc;

public sealed record IpcRequest(
    string? Id,
    string Method,
    JsonElement? Params = null);

public sealed record IpcError(
    string Code,
    string Message,
    object? Details = null);

public sealed record IpcResponse(
    string? Id,
    object? Result = null,
    IpcError? Error = null);

public sealed record IpcNotification(
    string Event,
    object? Payload = null);

public static class IpcEventNames
{
    public const string WorkspaceChanged = "workspace.changed";
    public const string RunnerBatch = "runner.batch";
    public const string RunnerCompleted = "runner.completed";
    public const string LoadTestTick = "loadTest.tick";
    public const string LoadTestCompleted = "loadTest.completed";
    public const string TerminalOutput = "terminal.output";
    public const string TerminalCompleted = "terminal.completed";
}

public static class IpcJsonSerialization
{
    public static JsonSerializerOptions Options { get; } = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };
}

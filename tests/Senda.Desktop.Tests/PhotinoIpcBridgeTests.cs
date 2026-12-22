using System.Collections.Concurrent;
using System.Text.Json;
using Senda.Application.Contracts;
using Senda.Application.Ipc;
using Senda.Application.Services;
using Senda.Application.State;
using Senda.Core.Domain;
using Senda.Core.Variables;
using Senda.Desktop.Bridge;
using Senda.Persistence.Repositories;
using Senda.Persistence.Watching;

namespace Senda.Desktop.Tests;

public sealed class PhotinoIpcBridgeTests
{
    [Fact]
    public async Task MessageReceived_DispatchesConcurrentlyWithoutBlockingAndSendsResponse()
    {
        var transport = new FakeWebViewTransport();
        var dispatcher = new FakeIpcDispatcher();
        var session = new FakeWorkspaceSession();

        var firstStarted = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var releaseFirst = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var bothSent = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

        dispatcher.Handler = async (raw, ct) =>
        {
            if (raw.Contains("req-1", StringComparison.Ordinal))
            {
                firstStarted.TrySetResult();
                await releaseFirst.Task.WaitAsync(ct).ConfigureAwait(false);
                return "{\"id\":\"req-1\",\"result\":{\"ok\":1}}";
            }

            return "{\"id\":\"req-2\",\"result\":{\"ok\":2}}";
        };

        transport.OnSend = () =>
        {
            if (transport.SentMessages.Count >= 2)
            {
                bothSent.TrySetResult();
            }
        };

        using var bridge = new PhotinoIpcBridge(transport, dispatcher, session);

        transport.RaiseMessageReceived("{\"id\":\"req-1\",\"method\":\"slow\"}");
        await firstStarted.Task.WaitAsync(TimeSpan.FromSeconds(5));

        transport.RaiseMessageReceived("{\"id\":\"req-2\",\"method\":\"fast\"}");

        // Second request must finish before first is released, proving non-blocking concurrent dispatch.
        await WaitUntilAsync(() => transport.SentMessages.Contains("{\"id\":\"req-2\",\"result\":{\"ok\":2}}"));

        releaseFirst.TrySetResult();
        await bothSent.Task.WaitAsync(TimeSpan.FromSeconds(5));

        Assert.Contains("{\"id\":\"req-1\",\"result\":{\"ok\":1}}", transport.SentMessages);
        Assert.Contains("{\"id\":\"req-2\",\"result\":{\"ok\":2}}", transport.SentMessages);
    }

    [Fact]
    public async Task Closing_CancelsInFlightDispatchesAndSuppressesSubsequentSends()
    {
        var transport = new FakeWebViewTransport();
        var dispatcher = new FakeIpcDispatcher();
        var session = new FakeWorkspaceSession();

        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var canceled = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

        dispatcher.Handler = async (_, ct) =>
        {
            started.TrySetResult();
            try
            {
                await Task.Delay(TimeSpan.FromSeconds(30), ct).ConfigureAwait(false);
                return "{\"id\":\"req-1\",\"result\":true}";
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                canceled.TrySetResult();
                throw;
            }
        };

        using var bridge = new PhotinoIpcBridge(transport, dispatcher, session);

        transport.RaiseMessageReceived("{\"id\":\"req-1\",\"method\":\"wait\"}");
        await started.Task.WaitAsync(TimeSpan.FromSeconds(5));

        transport.RaiseClosing();
        await canceled.Task.WaitAsync(TimeSpan.FromSeconds(5));

        transport.RaiseMessageReceived("{\"id\":\"req-2\",\"method\":\"afterClose\"}");
        await Task.Delay(50);

        Assert.Empty(transport.SentMessages);
        Assert.Single(dispatcher.ReceivedPayloads);
    }

    [Fact]
    public void WorkspaceReloaded_PublishesWorkspaceChangedNotification()
    {
        var transport = new FakeWebViewTransport();
        var dispatcher = new FakeIpcDispatcher();
        var session = new FakeWorkspaceSession { ActiveEnvironmentId = "env-dev" };

        using var bridge = new PhotinoIpcBridge(transport, dispatcher, session);

        var snapshot = new WorkspaceSnapshot
        {
            RootPath = "C:\\workspaces\\demo",
            Config = new WorkspaceConfig
            {
                Id = "ws-1",
                Name = "Demo Workspace"
            }
        };

        var batch = new WorkspaceChangeBatch(
            [
                new WorkspaceFileChange("collections/users.request.json", WorkspaceFileChangeKind.Modified),
                new WorkspaceFileChange("collections/new.request.json", WorkspaceFileChangeKind.Renamed, "collections/old.request.json"),
                new WorkspaceFileChange("collections/users.request.json", WorkspaceFileChangeKind.Modified)
            ],
            RequiresFullReload: false);

        session.RaiseWorkspaceReloaded(new WorkspaceSessionReloadedEventArgs(snapshot, [], batch));

        string sent = Assert.Single(transport.SentMessages);
        using JsonDocument doc = JsonDocument.Parse(sent);
        JsonElement root = doc.RootElement;

        Assert.Equal("workspace.changed", root.GetProperty("event").GetString());
        JsonElement payload = root.GetProperty("payload");
        Assert.Equal("C:\\workspaces\\demo", payload.GetProperty("rootPath").GetString());
        Assert.False(payload.GetProperty("requiresFullReload").GetBoolean());
        Assert.Equal("env-dev", payload.GetProperty("snapshot").GetProperty("activeEnvironmentId").GetString());

        string[] changedPaths = payload
            .GetProperty("changedPaths")
            .EnumerateArray()
            .Select(item => item.GetString()!)
            .ToArray();

        Assert.Equal(
            [
                "collections/users.request.json",
                "collections/new.request.json",
                "collections/old.request.json"
            ],
            changedPaths);
    }

    [Fact]
    public void SendMessageFailure_LogsErrorAndDoesNotThrow()
    {
        var transport = new FakeWebViewTransport
        {
            SendException = new InvalidOperationException("WebView already disposed")
        };
        var dispatcher = new FakeIpcDispatcher();
        var session = new FakeWorkspaceSession();
        var loggedErrors = new ConcurrentQueue<string>();

        using var bridge = new PhotinoIpcBridge(transport, dispatcher, session, loggedErrors.Enqueue);

        var snapshot = new WorkspaceSnapshot
        {
            RootPath = "C:\\workspaces\\demo",
            Config = new WorkspaceConfig { Id = "ws-1", Name = "Demo" }
        };

        session.RaiseWorkspaceReloaded(new WorkspaceSessionReloadedEventArgs(snapshot, [], null));

        string error = Assert.Single(loggedErrors);
        Assert.Contains("WebView already disposed", error, StringComparison.Ordinal);
    }

    [Fact]
    public async Task TransientSendFailure_LogsError_AndAllowsSubsequentMessages()
    {
        var transport = new FakeWebViewTransport
        {
            SendException = new InvalidOperationException("Transient WebView reload")
        };
        var dispatcher = new FakeIpcDispatcher();
        var session = new FakeWorkspaceSession();
        var loggedErrors = new ConcurrentQueue<string>();

        dispatcher.Handler = (raw, _) =>
        {
            if (raw.Contains("req-1", StringComparison.Ordinal))
            {
                return Task.FromResult("{\"id\":\"req-1\",\"result\":1}");
            }

            return Task.FromResult("{\"id\":\"req-2\",\"result\":2}");
        };

        using var bridge = new PhotinoIpcBridge(transport, dispatcher, session, loggedErrors.Enqueue);

        transport.RaiseMessageReceived("{\"id\":\"req-1\",\"method\":\"first\"}");
        await WaitUntilAsync(() => !loggedErrors.IsEmpty);

        transport.SendException = null;
        transport.RaiseMessageReceived("{\"id\":\"req-2\",\"method\":\"second\"}");

        await WaitUntilAsync(() => transport.SentMessages.Contains("{\"id\":\"req-2\",\"result\":2}"));

        string error = Assert.Single(loggedErrors);
        Assert.Contains("Transient WebView reload", error, StringComparison.Ordinal);
        Assert.Contains("{\"id\":\"req-2\",\"result\":2}", transport.SentMessages);
    }

    [Fact]
    public void RunnerService_ForwardsNotifications_AndClosingCancelsActiveRun()
    {
        var transport = new FakeWebViewTransport();
        var dispatcher = new FakeIpcDispatcher();
        var session = new FakeWorkspaceSession();
        var runnerService = new FakeRunnerService();

        using var bridge = new PhotinoIpcBridge(transport, dispatcher, session, runnerService: runnerService);

        runnerService.RaiseNotification(
            IpcEventNames.RunnerBatch,
            new { runId = "run-1", events = Array.Empty<object>() });

        string sent = Assert.Single(transport.SentMessages);
        using JsonDocument doc = JsonDocument.Parse(sent);
        Assert.Equal("runner.batch", doc.RootElement.GetProperty("event").GetString());
        Assert.Equal("run-1", doc.RootElement.GetProperty("payload").GetProperty("runId").GetString());

        transport.RaiseClosing();
        Assert.Equal(1, runnerService.CancelActiveRunCalls);
    }

    private static async Task WaitUntilAsync(Func<bool> predicate)
    {
        DateTime deadline = DateTime.UtcNow.AddSeconds(5);
        while (!predicate())
        {
            if (DateTime.UtcNow > deadline)
            {
                throw new TimeoutException("Timed out waiting for condition.");
            }

            await Task.Delay(10).ConfigureAwait(false);
        }
    }

    private sealed class FakeWebViewTransport : IWebViewTransport
    {
        public event Action<string>? MessageReceived;
        public event Action? Closing;

        public ConcurrentQueue<string> SentMessages { get; } = new();
        public Exception? SendException { get; set; }
        public Action? OnSend { get; set; }

        public void SendMessage(string message)
        {
            if (SendException is not null)
            {
                throw SendException;
            }

            SentMessages.Enqueue(message);
            OnSend?.Invoke();
        }

        public string[]? ShowOpenFolder(string? title = null, string? defaultPath = null, bool multiSelect = false) => null;
        public string[]? ShowOpenFile(string? title = null, string? defaultPath = null, bool multiSelect = false, (string Name, string[] Extensions)[]? filters = null) => null;
        public string? ShowSaveFile(string? title = null, string? defaultPath = null, (string Name, string[] Extensions)[]? filters = null) => null;

        public void RaiseMessageReceived(string message) => MessageReceived?.Invoke(message);
        public void RaiseClosing() => Closing?.Invoke();
    }

    private sealed class FakeRunnerService : IRunnerService
    {
        public int CancelActiveRunCalls { get; private set; }
        public event EventHandler<RunnerNotificationEventArgs>? NotificationProduced;

        public void RaiseNotification(string eventName, object payload) =>
            NotificationProduced?.Invoke(this, new RunnerNotificationEventArgs(eventName, payload));

        public Task<PickDataFileResultDto> PickDataFileAsync(PickDataFileParams query, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
        public Task<PreviewDataFileResultDto> PreviewDataFileAsync(PreviewDataFileParams query, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
        public Task<StartRunResultDto> StartRunAsync(StartRunParams command, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
        public CancelRunResultDto CancelRun(CancelRunParams command) => new(false);
        public void CancelActiveRun() => CancelActiveRunCalls++;
        public GetRunSnapshotResultDto GetRunSnapshot(GetRunSnapshotParams query) =>
            throw new NotSupportedException();
        public Task<ExportRunReportResultDto> ExportReportAsync(ExportRunReportParams command, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
        public void Dispose() { }
    }

    private sealed class FakeIpcDispatcher : IIpcDispatcher
    {
        public ConcurrentQueue<string> ReceivedPayloads { get; } = new();
        public Func<string, CancellationToken, Task<string>>? Handler { get; set; }

        public Task<string> DispatchJsonAsync(string rawRequestJson, CancellationToken cancellationToken = default)
        {
            ReceivedPayloads.Enqueue(rawRequestJson);
            if (Handler is not null)
            {
                return Handler(rawRequestJson, cancellationToken);
            }

            return Task.FromResult("{\"id\":\"1\",\"result\":true}");
        }

        public Task<IpcResponse> DispatchAsync(IpcRequest request, CancellationToken cancellationToken = default)
        {
            return Task.FromResult(new IpcResponse(request.Id, true));
        }

        public string SerializeNotification(string eventName, object? payload = null)
        {
            return JsonSerializer.Serialize(new IpcNotification(eventName, payload), IpcJsonSerialization.Options);
        }
    }

    private sealed class FakeWorkspaceSession : IWorkspaceSession
    {
        public WorkspaceSnapshot? CurrentWorkspace => null;
        public IReadOnlyList<PersistenceDiagnostic> CurrentDiagnostics => [];
        public GlobalConfig GlobalConfig => GlobalConfig.Empty;
        public string? ActiveEnvironmentId { get; set; }
        public IReadOnlyDictionary<string, VariableValue> RuntimeVariables => new Dictionary<string, VariableValue>();

        public event EventHandler<WorkspaceSessionReloadedEventArgs>? WorkspaceReloaded;

        public void RaiseWorkspaceReloaded(WorkspaceSessionReloadedEventArgs args)
        {
            WorkspaceReloaded?.Invoke(this, args);
        }

        public Task<GlobalConfig> LoadGlobalConfigAsync(CancellationToken cancellationToken = default) => Task.FromResult(GlobalConfig.Empty);
        public Task<GlobalConfig> EnsureGlobalConfigLoadedAsync(CancellationToken cancellationToken = default) => Task.FromResult(GlobalConfig.Empty);
        public Task SaveGlobalConfigAsync(GlobalConfig config, CancellationToken cancellationToken = default) => Task.CompletedTask;
        public Task<WorkspaceSnapshot> InitializeWorkspaceAsync(string rootPath, string workspaceName, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<WorkspaceLoadResult> OpenWorkspaceAsync(string rootPath, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<WorkspaceLoadResult> ReloadCurrentWorkspaceAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task CloseWorkspaceAsync(CancellationToken cancellationToken = default) => Task.CompletedTask;
        public void SetActiveEnvironment(string? environmentId) => ActiveEnvironmentId = environmentId;
        public Task SetActiveEnvironmentAsync(string? environmentId, CancellationToken cancellationToken = default)
        {
            ActiveEnvironmentId = environmentId;
            return Task.CompletedTask;
        }
        public void SetRuntimeVariable(string key, string value, bool isSecret = false) { }
        public bool RemoveRuntimeVariable(string key) => false;
        public void ClearRuntimeVariables() { }
        public WorkspaceScopeSnapshot CaptureScopeSnapshot(string? environmentIdOverride = null) => throw new NotSupportedException();
        public VariableScopeChain BuildScopeChain(string? environmentIdOverride = null) => VariableScopeChain.Empty;
        public EnvironmentDefinition? ResolveEnvironment(string? environmentId = null) => null;
        public void Dispose() { }
    }
}

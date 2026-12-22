using System.Diagnostics.CodeAnalysis;
using Senda.Application.Contracts;
using Senda.Application.Ipc;
using Senda.Application.Services;
using Senda.Application.State;

namespace Senda.Desktop.Bridge;

public sealed class PhotinoIpcBridge : IDisposable
{
    private readonly IWebViewTransport _transport;
    private readonly IIpcDispatcher _dispatcher;
    private readonly IWorkspaceSession _session;
    private readonly IRunnerService? _runnerService;
    private readonly ITerminalService? _terminalService;
    private readonly ILoadTestService? _loadTestService;
    private readonly Action<string>? _errorLogger;
    private readonly Lock _sendLock = new();
    private readonly CancellationTokenSource _shutdownCts = new();
    private readonly CancellationToken _shutdownToken;

    private int _isClosing;
    private int _disposed;

    public PhotinoIpcBridge(
        IWebViewTransport transport,
        IIpcDispatcher dispatcher,
        IWorkspaceSession session,
        Action<string>? errorLogger = null,
        IRunnerService? runnerService = null,
        ITerminalService? terminalService = null,
        ILoadTestService? loadTestService = null)
    {
        ArgumentNullException.ThrowIfNull(transport);
        ArgumentNullException.ThrowIfNull(dispatcher);
        ArgumentNullException.ThrowIfNull(session);

        _transport = transport;
        _dispatcher = dispatcher;
        _session = session;
        _runnerService = runnerService;
        _terminalService = terminalService;
        _loadTestService = loadTestService;
        _errorLogger = errorLogger;
        _shutdownToken = _shutdownCts.Token;

        _transport.MessageReceived += OnMessageReceived;
        _transport.Closing += OnWindowClosing;
        _session.WorkspaceReloaded += OnWorkspaceReloaded;
        if (_runnerService is not null)
        {
            _runnerService.NotificationProduced += OnRunnerNotificationProduced;
        }

        if (_terminalService is not null)
        {
            _terminalService.NotificationProduced += OnTerminalNotificationProduced;
        }

        if (_loadTestService is not null)
        {
            _loadTestService.NotificationProduced += OnLoadTestNotificationProduced;
        }
    }

    private void OnMessageReceived(string rawMessage)
    {
        if (Volatile.Read(ref _isClosing) != 0 || Volatile.Read(ref _disposed) != 0)
        {
            return;
        }

        _ = Task.Run(() => ProcessIncomingMessageAsync(rawMessage, _shutdownToken), CancellationToken.None);
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Background WebView message dispatch must not leak unobserved exceptions.")]
    private async Task ProcessIncomingMessageAsync(string rawMessage, CancellationToken cancellationToken)
    {
        try
        {
            string responseJson = await _dispatcher.DispatchJsonAsync(rawMessage, cancellationToken).ConfigureAwait(false);
            TrySend(responseJson);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
        }
        catch (Exception ex)
        {
            _errorLogger?.Invoke($"Failed to process IPC message ({ex.GetType().Name}): {ex.Message}");
        }
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Push notification boundary must isolate event publisher from WebView failures.")]
    private void OnWorkspaceReloaded(object? sender, WorkspaceSessionReloadedEventArgs e)
    {
        if (Volatile.Read(ref _isClosing) != 0 || Volatile.Read(ref _disposed) != 0)
        {
            return;
        }

        try
        {
            WorkspaceChangedEventDto payload = ContractMapper.ToChangedEventDto(
                e.Snapshot,
                e.Diagnostics,
                _session.ActiveEnvironmentId,
                e.ChangeBatch);

            string notificationJson = _dispatcher.SerializeNotification(IpcEventNames.WorkspaceChanged, payload);
            TrySend(notificationJson);
        }
        catch (Exception ex)
        {
            _errorLogger?.Invoke($"Failed to publish workspace.changed notification ({ex.GetType().Name}): {ex.Message}");
        }
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Push notification boundary must isolate event publisher from WebView failures.")]
    private void OnRunnerNotificationProduced(object? sender, RunnerNotificationEventArgs e)
    {
        if (Volatile.Read(ref _isClosing) != 0 || Volatile.Read(ref _disposed) != 0)
        {
            return;
        }

        try
        {
            string notificationJson = _dispatcher.SerializeNotification(e.EventName, e.Payload);
            TrySend(notificationJson);
        }
        catch (Exception ex)
        {
            _errorLogger?.Invoke($"Failed to publish {e.EventName} notification ({ex.GetType().Name}): {ex.Message}");
        }
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Push notification boundary must isolate event publisher from WebView failures.")]
    private void OnTerminalNotificationProduced(object? sender, TerminalNotificationEventArgs e)
    {
        if (Volatile.Read(ref _isClosing) != 0 || Volatile.Read(ref _disposed) != 0)
        {
            return;
        }

        try
        {
            string notificationJson = _dispatcher.SerializeNotification(e.EventName, e.Payload);
            TrySend(notificationJson);
        }
        catch (Exception ex)
        {
            _errorLogger?.Invoke($"Failed to publish {e.EventName} notification ({ex.GetType().Name}): {ex.Message}");
        }
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Push notification boundary must isolate event publisher from WebView failures.")]
    private void OnLoadTestNotificationProduced(object? sender, LoadTestNotificationEventArgs e)
    {
        if (Volatile.Read(ref _isClosing) != 0 || Volatile.Read(ref _disposed) != 0)
        {
            return;
        }

        try
        {
            string notificationJson = _dispatcher.SerializeNotification(e.EventName, e.Payload);
            TrySend(notificationJson);
        }
        catch (Exception ex)
        {
            _errorLogger?.Invoke($"Failed to publish {e.EventName} notification ({ex.GetType().Name}): {ex.Message}");
        }
    }

    private void OnWindowClosing()
    {
        if (Interlocked.Exchange(ref _isClosing, 1) != 0)
        {
            return;
        }

        _runnerService?.CancelActiveRun();
        _loadTestService?.CancelActiveTest();
        _terminalService?.CancelActiveCommand();

        if (Volatile.Read(ref _disposed) == 0)
        {
            try
            {
                _shutdownCts.Cancel();
            }
            catch (ObjectDisposedException)
            {
            }
        }
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "WebView send during teardown or cross-thread shutdown must fail safely.")]
    private bool TrySend(string json)
    {
        if (Volatile.Read(ref _isClosing) != 0 || Volatile.Read(ref _disposed) != 0)
        {
            return false;
        }

        lock (_sendLock)
        {
            if (Volatile.Read(ref _isClosing) != 0 || Volatile.Read(ref _disposed) != 0)
            {
                return false;
            }

            try
            {
                _transport.SendMessage(json);
                return true;
            }
            catch (Exception ex)
            {
                _errorLogger?.Invoke($"Failed to send IPC message to WebView ({ex.GetType().Name}): {ex.Message}");
                return false;
            }
        }
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0)
        {
            return;
        }

        Interlocked.Exchange(ref _isClosing, 1);

        _transport.MessageReceived -= OnMessageReceived;
        _transport.Closing -= OnWindowClosing;
        _session.WorkspaceReloaded -= OnWorkspaceReloaded;
        if (_runnerService is not null)
        {
            _runnerService.NotificationProduced -= OnRunnerNotificationProduced;
            _runnerService.CancelActiveRun();
        }

        if (_terminalService is not null)
        {
            _terminalService.NotificationProduced -= OnTerminalNotificationProduced;
            _terminalService.CancelActiveCommand();
        }

        if (_loadTestService is not null)
        {
            _loadTestService.NotificationProduced -= OnLoadTestNotificationProduced;
            _loadTestService.CancelActiveTest();
        }

        try
        {
            _shutdownCts.Cancel();
        }
        catch (ObjectDisposedException)
        {
        }

        _shutdownCts.Dispose();
    }
}

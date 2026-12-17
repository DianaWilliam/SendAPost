using System.Collections.Concurrent;
using Senda.Application.Ipc;

namespace Senda.Application.Execution;

public interface IExecutionTracker : IDisposable
{
    CancellationTokenSource Register(string executionId, CancellationToken externalToken = default);
    bool TryCancel(string executionId);
    void Complete(string executionId, CancellationTokenSource cts);
    void CancelAll();
}

public sealed class ExecutionTracker : IExecutionTracker
{
    private readonly ConcurrentDictionary<string, CancellationTokenSource> _active = new(StringComparer.Ordinal);
    private bool _disposed;

    public CancellationTokenSource Register(string executionId, CancellationToken externalToken = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentException.ThrowIfNullOrWhiteSpace(executionId);

        CancellationTokenSource cts = CancellationTokenSource.CreateLinkedTokenSource(externalToken);
        if (!_active.TryAdd(executionId, cts))
        {
            cts.Dispose();
            throw new ApplicationErrorException(
                IpcErrorCodes.Conflict,
                $"Execution '{executionId}' is already in progress.");
        }

        return cts;
    }

    public bool TryCancel(string executionId)
    {
        if (string.IsNullOrWhiteSpace(executionId))
        {
            return false;
        }

        if (!_active.TryGetValue(executionId, out CancellationTokenSource? cts))
        {
            return false;
        }

        try
        {
            cts.Cancel();
            return true;
        }
        catch (ObjectDisposedException)
        {
            return false;
        }
    }

    public void Complete(string executionId, CancellationTokenSource cts)
    {
        ArgumentNullException.ThrowIfNull(cts);

        if (!string.IsNullOrWhiteSpace(executionId))
        {
            _active.TryRemove(new KeyValuePair<string, CancellationTokenSource>(executionId, cts));
        }

        cts.Dispose();
    }

    public void CancelAll()
    {
        foreach (string executionId in _active.Keys)
        {
            if (_active.TryRemove(executionId, out CancellationTokenSource? cts))
            {
                try
                {
                    cts.Cancel();
                }
                catch (ObjectDisposedException)
                {
                    // Already completed concurrently.
                }
            }
        }
    }

    public void Dispose()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        CancelAll();
    }
}

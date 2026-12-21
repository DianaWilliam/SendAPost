namespace Senda.Application.Execution;

public interface IExecutionGate
{
    bool TryAcquire(string ownerKind, string runId, out string? activeOwnerKind);
    void Release(string runId);
}

public sealed class ExecutionGate : IExecutionGate
{
    private readonly Lock _sync = new();
    private string? _activeOwnerKind;
    private string? _activeRunId;

    public bool TryAcquire(string ownerKind, string runId, out string? activeOwnerKind)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(ownerKind);
        ArgumentException.ThrowIfNullOrWhiteSpace(runId);

        lock (_sync)
        {
            if (_activeRunId is not null)
            {
                activeOwnerKind = _activeOwnerKind;
                return false;
            }

            _activeOwnerKind = ownerKind;
            _activeRunId = runId;
            activeOwnerKind = null;
            return true;
        }
    }

    public void Release(string runId)
    {
        if (string.IsNullOrWhiteSpace(runId))
        {
            return;
        }

        lock (_sync)
        {
            if (string.Equals(_activeRunId, runId, StringComparison.Ordinal))
            {
                _activeRunId = null;
                _activeOwnerKind = null;
            }
        }
    }
}

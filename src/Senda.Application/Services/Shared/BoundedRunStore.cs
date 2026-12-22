namespace Senda.Application.Services;

public sealed class BoundedRunStore<TRecord>
    where TRecord : class
{
    private readonly int _maxRetainedRuns;
    private readonly Lock _sync = new();
    private readonly Dictionary<string, TRecord> _runs = new(StringComparer.Ordinal);
    private readonly LinkedList<string> _order = [];

    public BoundedRunStore(int maxRetainedRuns)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(maxRetainedRuns, 1);
        _maxRetainedRuns = maxRetainedRuns;
    }

    public int Count
    {
        get
        {
            lock (_sync)
            {
                return _runs.Count;
            }
        }
    }

    public void Add(string runId, TRecord record, string? activeRunId = null)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(runId);
        ArgumentNullException.ThrowIfNull(record);

        lock (_sync)
        {
            if (_runs.ContainsKey(runId))
            {
                _order.Remove(runId);
            }

            _runs[runId] = record;
            _order.AddLast(runId);
            EvictOldRunsUnlocked(activeRunId);
        }
    }

    public bool TryGet(string runId, out TRecord? record)
    {
        if (string.IsNullOrWhiteSpace(runId))
        {
            record = null;
            return false;
        }

        lock (_sync)
        {
            return _runs.TryGetValue(runId, out record);
        }
    }

    private void EvictOldRunsUnlocked(string? activeRunId)
    {
        LinkedListNode<string>? node = _order.First;
        while (_order.Count > _maxRetainedRuns && node is not null)
        {
            LinkedListNode<string>? next = node.Next;
            if (activeRunId is not null &&
                string.Equals(node.Value, activeRunId, StringComparison.Ordinal))
            {
                node = next;
                continue;
            }

            _order.Remove(node);
            _runs.Remove(node.Value);
            node = next;
        }
    }
}

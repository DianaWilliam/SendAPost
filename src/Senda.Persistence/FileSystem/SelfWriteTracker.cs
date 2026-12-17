using System.Collections.Concurrent;
using System.Diagnostics;

namespace Senda.Persistence.FileSystem;

public interface ISelfWriteTracker
{
    void RecordWrite(string fullPath);
    bool IsRecentSelfWrite(string fullPath);
}

public sealed class SelfWriteTracker : ISelfWriteTracker
{
    private const int PruneThreshold = 128;

    private readonly ConcurrentDictionary<string, long> _recentWrites;
    private readonly TimeSpan _retentionWindow;

    public SelfWriteTracker(TimeSpan? retentionWindow = null)
    {
        _retentionWindow = retentionWindow ?? TimeSpan.FromSeconds(1);
        _recentWrites = new ConcurrentDictionary<string, long>(PathGuard.PathComparer);
    }

    public void RecordWrite(string fullPath)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(fullPath);

        string normalized = Path.GetFullPath(fullPath);
        _recentWrites[normalized] = Stopwatch.GetTimestamp();

        if (_recentWrites.Count > PruneThreshold)
        {
            PruneExpired();
        }
    }

    public bool IsRecentSelfWrite(string fullPath)
    {
        if (string.IsNullOrWhiteSpace(fullPath))
        {
            return false;
        }

        string normalized = Path.GetFullPath(fullPath);
        if (!_recentWrites.TryGetValue(normalized, out long timestamp))
        {
            return false;
        }

        if (Stopwatch.GetElapsedTime(timestamp) <= _retentionWindow)
        {
            return true;
        }

        _recentWrites.TryRemove(new KeyValuePair<string, long>(normalized, timestamp));
        return false;
    }

    private void PruneExpired()
    {
        foreach (KeyValuePair<string, long> entry in _recentWrites)
        {
            if (Stopwatch.GetElapsedTime(entry.Value) > _retentionWindow)
            {
                _recentWrites.TryRemove(entry);
            }
        }
    }
}

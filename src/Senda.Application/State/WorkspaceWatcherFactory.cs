using Senda.Persistence.FileSystem;
using Senda.Persistence.Watching;

namespace Senda.Application.State;

public interface IWorkspaceWatcherFactory
{
    IWorkspaceWatcher Create(string rootPath);
}

public sealed class WorkspaceWatcherFactory : IWorkspaceWatcherFactory
{
    private readonly ISelfWriteTracker? _selfWriteTracker;

    public WorkspaceWatcherFactory(ISelfWriteTracker? selfWriteTracker = null)
    {
        _selfWriteTracker = selfWriteTracker;
    }

    public IWorkspaceWatcher Create(string rootPath)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(rootPath);
        return new WorkspaceWatcher(rootPath, _selfWriteTracker);
    }
}

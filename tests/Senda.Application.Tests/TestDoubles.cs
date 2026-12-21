using Senda.Application.State;
using Senda.Core.Domain;
using Senda.Core.Http;
using Senda.Persistence.Watching;

namespace Senda.Application.Tests;

internal sealed class StubHttpMessageHandler(
    Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> sendAsync) : HttpMessageHandler
{
    protected override Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request,
        CancellationToken cancellationToken) => sendAsync(request, cancellationToken);
}

internal sealed class StubTransportPool(HttpMessageHandler handler) : IHttpTransportPool
{
    private readonly HttpMessageInvoker _invoker = new(handler, disposeHandler: true);

    public HttpInvokerLease RentInvoker(TransportProfile profile) => new(_invoker);
    public void Clear() { }
    public void Dispose() => _invoker.Dispose();
}

internal sealed class FakeWorkspaceWatcher(string rootPath) : IWorkspaceWatcher
{
    public string RootPath { get; } = rootPath;
    public bool IsStarted { get; private set; }
    public bool IsDisposed { get; private set; }

    public event EventHandler<WorkspaceChangeBatch>? ChangesDetected;

    public void Start() => IsStarted = true;

    public void Stop() => IsStarted = false;

    public void EmitChanges(WorkspaceChangeBatch batch)
    {
        ChangesDetected?.Invoke(this, batch);
    }

    public void Dispose()
    {
        IsDisposed = true;
        Stop();
    }
}

internal sealed class FakeWorkspaceWatcherFactory : IWorkspaceWatcherFactory
{
    public List<FakeWorkspaceWatcher> CreatedWatchers { get; } = [];

    public IWorkspaceWatcher Create(string rootPath)
    {
        var watcher = new FakeWorkspaceWatcher(rootPath);
        CreatedWatchers.Add(watcher);
        return watcher;
    }
}

internal sealed class FakeNativeDialogService(
    string? selectedPath = null,
    string? selectedFile = null,
    string? saveFilePath = null) : INativeDialogService
{
    public string? LastTitle { get; private set; }
    public string? LastDefaultPath { get; private set; }
    public IReadOnlyList<FileDialogFilter>? LastFilters { get; private set; }

    public Task<string?> PickDirectoryAsync(
        string? title = null,
        string? defaultPath = null,
        CancellationToken cancellationToken = default)
    {
        LastTitle = title;
        LastDefaultPath = defaultPath;
        return Task.FromResult(selectedPath);
    }

    public Task<string?> PickFileAsync(
        string? title = null,
        string? defaultPath = null,
        IReadOnlyList<FileDialogFilter>? filters = null,
        CancellationToken cancellationToken = default)
    {
        LastTitle = title;
        LastDefaultPath = defaultPath;
        LastFilters = filters;
        return Task.FromResult(selectedFile);
    }

    public Task<string?> SaveFileAsync(
        string? title = null,
        string? defaultPath = null,
        IReadOnlyList<FileDialogFilter>? filters = null,
        CancellationToken cancellationToken = default)
    {
        LastTitle = title;
        LastDefaultPath = defaultPath;
        LastFilters = filters;
        return Task.FromResult(saveFilePath);
    }
}

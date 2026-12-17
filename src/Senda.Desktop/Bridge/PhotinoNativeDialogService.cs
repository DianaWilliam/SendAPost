using Senda.Application.Ipc;
using Senda.Application.State;

namespace Senda.Desktop.Bridge;

public sealed class PhotinoNativeDialogService : INativeDialogService
{
    private readonly IWebViewTransport _transport;
    private int _isDialogOpen;

    public PhotinoNativeDialogService(IWebViewTransport transport)
    {
        ArgumentNullException.ThrowIfNull(transport);
        _transport = transport;
    }

    public Task<string?> PickDirectoryAsync(
        string? title = null,
        string? defaultPath = null,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        if (Interlocked.CompareExchange(ref _isDialogOpen, 1, 0) != 0)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.Conflict,
                "A native folder picker dialog is already open.");
        }

        try
        {
            string effectiveTitle = string.IsNullOrWhiteSpace(title)
                ? "Select Workspace Folder"
                : title.Trim();

            string? effectiveDefaultPath = !string.IsNullOrWhiteSpace(defaultPath) && Directory.Exists(defaultPath)
                ? Path.GetFullPath(defaultPath)
                : null;

            string[]? folders = _transport.ShowOpenFolder(effectiveTitle, effectiveDefaultPath, multiSelect: false);
            string? selected = folders?.FirstOrDefault(path => !string.IsNullOrWhiteSpace(path));

            return Task.FromResult(string.IsNullOrWhiteSpace(selected) ? null : selected.Trim());
        }
        finally
        {
            Interlocked.Exchange(ref _isDialogOpen, 0);
        }
    }
}

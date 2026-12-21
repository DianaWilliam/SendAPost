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

    public Task<string?> PickFileAsync(
        string? title = null,
        string? defaultPath = null,
        IReadOnlyList<FileDialogFilter>? filters = null,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        if (Interlocked.CompareExchange(ref _isDialogOpen, 1, 0) != 0)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.Conflict,
                "A native file dialog is already open.");
        }

        try
        {
            string effectiveTitle = string.IsNullOrWhiteSpace(title)
                ? "Select File"
                : title.Trim();

            string? effectiveDefaultPath = NormalizeExistingDirectoryOrFile(defaultPath);
            (string Name, string[] Extensions)[]? photinoFilters = ConvertFilters(filters);

            string[]? files = _transport.ShowOpenFile(
                effectiveTitle,
                effectiveDefaultPath,
                multiSelect: false,
                filters: photinoFilters);

            string? selected = files?.FirstOrDefault(path => !string.IsNullOrWhiteSpace(path));
            return Task.FromResult(string.IsNullOrWhiteSpace(selected) ? null : selected.Trim());
        }
        finally
        {
            Interlocked.Exchange(ref _isDialogOpen, 0);
        }
    }

    public Task<string?> SaveFileAsync(
        string? title = null,
        string? defaultPath = null,
        IReadOnlyList<FileDialogFilter>? filters = null,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        if (Interlocked.CompareExchange(ref _isDialogOpen, 1, 0) != 0)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.Conflict,
                "A native file dialog is already open.");
        }

        try
        {
            string effectiveTitle = string.IsNullOrWhiteSpace(title)
                ? "Save File"
                : title.Trim();

            string? effectiveDefaultPath = NormalizeSaveDefaultPath(defaultPath);
            (string Name, string[] Extensions)[]? photinoFilters = ConvertFilters(filters);

            string? selected = _transport.ShowSaveFile(
                effectiveTitle,
                effectiveDefaultPath,
                filters: photinoFilters);

            return Task.FromResult(string.IsNullOrWhiteSpace(selected) ? null : selected.Trim());
        }
        finally
        {
            Interlocked.Exchange(ref _isDialogOpen, 0);
        }
    }

    private static string? NormalizeExistingDirectoryOrFile(string? path)
    {
        if (string.IsNullOrWhiteSpace(path))
        {
            return null;
        }

        string trimmed = path.Trim();
        if (Directory.Exists(trimmed) || File.Exists(trimmed))
        {
            return Path.GetFullPath(trimmed);
        }

        string? parent = Path.GetDirectoryName(trimmed);
        return !string.IsNullOrWhiteSpace(parent) && Directory.Exists(parent)
            ? Path.GetFullPath(parent)
            : null;
    }

    private static string? NormalizeSaveDefaultPath(string? path)
    {
        if (string.IsNullOrWhiteSpace(path))
        {
            return null;
        }

        string trimmed = path.Trim();
        if (Path.IsPathRooted(trimmed))
        {
            string? parent = Path.GetDirectoryName(trimmed);
            return !string.IsNullOrWhiteSpace(parent) && Directory.Exists(parent)
                ? Path.GetFullPath(trimmed)
                : Path.GetFileName(trimmed);
        }

        return trimmed;
    }

    private static (string Name, string[] Extensions)[]? ConvertFilters(IReadOnlyList<FileDialogFilter>? filters)
    {
        if (filters is null || filters.Count == 0)
        {
            return null;
        }

        return filters
            .Where(f => !string.IsNullOrWhiteSpace(f.Name) && f.Extensions.Count > 0)
            .Select(f => (f.Name.Trim(), f.Extensions.ToArray()))
            .ToArray();
    }
}

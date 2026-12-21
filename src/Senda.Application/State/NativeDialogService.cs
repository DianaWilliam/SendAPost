using Senda.Application.Ipc;

namespace Senda.Application.State;

public sealed record FileDialogFilter(
    string Name,
    IReadOnlyList<string> Extensions);

public interface INativeDialogService
{
    Task<string?> PickDirectoryAsync(
        string? title = null,
        string? defaultPath = null,
        CancellationToken cancellationToken = default);

    Task<string?> PickFileAsync(
        string? title = null,
        string? defaultPath = null,
        IReadOnlyList<FileDialogFilter>? filters = null,
        CancellationToken cancellationToken = default);

    Task<string?> SaveFileAsync(
        string? title = null,
        string? defaultPath = null,
        IReadOnlyList<FileDialogFilter>? filters = null,
        CancellationToken cancellationToken = default);
}

public sealed class UnsupportedNativeDialogService : INativeDialogService
{
    public Task<string?> PickDirectoryAsync(
        string? title = null,
        string? defaultPath = null,
        CancellationToken cancellationToken = default)
    {
        throw new ApplicationErrorException(
            IpcErrorCodes.NotSupported,
            "Directory picker is not available in the current host.");
    }

    public Task<string?> PickFileAsync(
        string? title = null,
        string? defaultPath = null,
        IReadOnlyList<FileDialogFilter>? filters = null,
        CancellationToken cancellationToken = default)
    {
        throw new ApplicationErrorException(
            IpcErrorCodes.NotSupported,
            "File picker is not available in the current host.");
    }

    public Task<string?> SaveFileAsync(
        string? title = null,
        string? defaultPath = null,
        IReadOnlyList<FileDialogFilter>? filters = null,
        CancellationToken cancellationToken = default)
    {
        throw new ApplicationErrorException(
            IpcErrorCodes.NotSupported,
            "Save file dialog is not available in the current host.");
    }
}

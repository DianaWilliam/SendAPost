using Senda.Application.Ipc;

namespace Senda.Application.State;

public interface INativeDialogService
{
    Task<string?> PickDirectoryAsync(
        string? title = null,
        string? defaultPath = null,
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
}

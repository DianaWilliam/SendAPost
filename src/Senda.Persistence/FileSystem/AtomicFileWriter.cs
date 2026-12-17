using Senda.Persistence.Serialization;

namespace Senda.Persistence.FileSystem;

public interface IAtomicFileWriter
{
    Task WriteAllTextAsync(
        string fullPath,
        string content,
        bool restrictPermissions = false,
        CancellationToken cancellationToken = default);
}

public sealed class AtomicFileWriter : IAtomicFileWriter
{
    private static readonly int[] RetryDelaysMs = [25, 50, 100];

    private readonly ISelfWriteTracker? _selfWriteTracker;

    public AtomicFileWriter(ISelfWriteTracker? selfWriteTracker = null)
    {
        _selfWriteTracker = selfWriteTracker;
    }

    public async Task WriteAllTextAsync(
        string fullPath,
        string content,
        bool restrictPermissions = false,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(fullPath);
        ArgumentNullException.ThrowIfNull(content);

        string normalizedPath = Path.GetFullPath(fullPath);
        string? directory = Path.GetDirectoryName(normalizedPath);
        if (!string.IsNullOrEmpty(directory))
        {
            Directory.CreateDirectory(directory);
        }

        string tempPath = Path.Combine(
            directory ?? ".",
            $".{Path.GetFileName(normalizedPath)}.{Guid.NewGuid():N}.tmp");

        try
        {
            byte[] bytes = DeterministicJsonSerializer.Utf8NoBom.GetBytes(content);

            await using (var stream = new FileStream(
                tempPath,
                FileMode.CreateNew,
                FileAccess.Write,
                FileShare.None,
                bufferSize: 4096,
                useAsync: true))
            {
                await stream.WriteAsync(bytes, cancellationToken).ConfigureAwait(false);
                await stream.FlushAsync(cancellationToken).ConfigureAwait(false);
                stream.Flush(flushToDisk: true);
            }

            if (restrictPermissions && !OperatingSystem.IsWindows())
            {
                File.SetUnixFileMode(tempPath, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            }

            _selfWriteTracker?.RecordWrite(normalizedPath);
            await MoveWithRetryAsync(tempPath, normalizedPath, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            TryDeleteTempFile(tempPath);
        }
    }

    private static async Task MoveWithRetryAsync(
        string tempPath,
        string destinationPath,
        CancellationToken cancellationToken)
    {
        for (int attempt = 0; ; attempt++)
        {
            try
            {
                File.Move(tempPath, destinationPath, overwrite: true);
                return;
            }
            catch (Exception ex) when (
                (ex is IOException || ex is UnauthorizedAccessException) &&
                attempt < RetryDelaysMs.Length)
            {
                await Task.Delay(RetryDelaysMs[attempt], cancellationToken).ConfigureAwait(false);
            }
        }
    }

    private static void TryDeleteTempFile(string tempPath)
    {
        try
        {
            if (File.Exists(tempPath))
            {
                File.Delete(tempPath);
            }
        }
        catch (IOException)
        {
            // Best-effort cleanup of residual temp file.
        }
        catch (UnauthorizedAccessException)
        {
            // Best-effort cleanup of residual temp file.
        }
    }
}

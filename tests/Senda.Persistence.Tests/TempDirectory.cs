namespace Senda.Persistence.Tests;

internal sealed class TempDirectory : IDisposable
{
    public string FullPath { get; }

    public TempDirectory()
    {
        FullPath = Path.Combine(
            Path.GetTempPath(),
            "senda-persistence-tests",
            Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(FullPath);
    }

    public void Dispose()
    {
        try
        {
            if (Directory.Exists(FullPath))
            {
                Directory.Delete(FullPath, recursive: true);
            }
        }
        catch (IOException)
        {
            // Best-effort cleanup for temp test directories.
        }
        catch (UnauthorizedAccessException)
        {
            // Best-effort cleanup for temp test directories.
        }
    }
}

namespace Senda.Desktop.Tests;

internal sealed class TempDirectory : IDisposable
{
    public string FullPath { get; }

    public TempDirectory()
    {
        FullPath = Path.Combine(
            Path.GetTempPath(),
            "senda-desktop-tests",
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
        }
        catch (UnauthorizedAccessException)
        {
        }
    }
}

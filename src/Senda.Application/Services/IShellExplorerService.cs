using System.Diagnostics;

namespace Senda.Application.Services;

public interface IShellExplorerService
{
    Task OpenDirectoryAsync(string directoryPath, CancellationToken cancellationToken = default);
}

public sealed class OsShellExplorerService : IShellExplorerService
{
    public Task OpenDirectoryAsync(string directoryPath, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(directoryPath);
        cancellationToken.ThrowIfCancellationRequested();

        string fullPath = Path.GetFullPath(directoryPath);
        if (!Directory.Exists(fullPath))
        {
            throw new DirectoryNotFoundException($"Directory not found: '{fullPath}'.");
        }

        ProcessStartInfo startInfo;
        if (OperatingSystem.IsWindows())
        {
            startInfo = new ProcessStartInfo("explorer.exe")
            {
                UseShellExecute = false
            };
            startInfo.ArgumentList.Add(fullPath);
        }
        else if (OperatingSystem.IsMacOS())
        {
            startInfo = new ProcessStartInfo("open")
            {
                UseShellExecute = false
            };
            startInfo.ArgumentList.Add(fullPath);
        }
        else
        {
            startInfo = new ProcessStartInfo("xdg-open")
            {
                UseShellExecute = false
            };
            startInfo.ArgumentList.Add(fullPath);
        }

        using Process? process = Process.Start(startInfo);
        return Task.CompletedTask;
    }
}

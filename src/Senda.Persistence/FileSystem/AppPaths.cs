namespace Senda.Persistence.FileSystem;

public static class AppPaths
{
    private const string AppFolderName = "Senda";
    private const string LinuxAppFolderName = "senda";

    public static string GetDefaultAppConfigDirectory()
    {
        if (OperatingSystem.IsLinux())
        {
            string? xdgConfigHome = Environment.GetEnvironmentVariable("XDG_CONFIG_HOME");
            if (!string.IsNullOrWhiteSpace(xdgConfigHome))
            {
                return Path.Combine(xdgConfigHome, LinuxAppFolderName);
            }

            string userHome = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            return Path.Combine(userHome, ".config", LinuxAppFolderName);
        }

        if (OperatingSystem.IsMacOS())
        {
            string userHome = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            return Path.Combine(userHome, "Library", "Application Support", AppFolderName);
        }

        string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        return Path.Combine(appData, AppFolderName);
    }
}

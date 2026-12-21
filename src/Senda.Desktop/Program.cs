using Photino.NET;
using Senda.Desktop.Bridge;
using Senda.Desktop.Host;

namespace Senda.Desktop;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        DesktopHostOptions options = DesktopHostOptions.FromEnvironmentAndArgs(args);

        using LoopbackStaticFileServer? staticServer = string.IsNullOrWhiteSpace(options.DevServerUrl)
            ? new LoopbackStaticFileServer(options.WwwRootPath, disableDevToolsShortcuts: !options.EnableDevTools)
            : null;

        Uri startUri = staticServer?.BaseUri ?? options.StartUri;

        var window = new PhotinoWindow()
            .SetTitle(options.InitialTitle)
            .SetUseOsDefaultSize(false)
            .SetSize(options.InitialWidth, options.InitialHeight)
            .SetMinSize(options.MinWidth, options.MinHeight)
            .Center()
            .SetDevToolsEnabled(options.EnableDevTools)
            .SetContextMenuEnabled(options.EnableDevTools)
            .SetGrantBrowserPermissions(false)
            .SetLogVerbosity(options.EnableDevTools ? 2 : 0);

        string iconFileName = OperatingSystem.IsWindows() ? "app.ico" : "app.png";
        string iconPath = Path.Combine(AppContext.BaseDirectory, "Assets", iconFileName);
        if (File.Exists(iconPath))
        {
            window.SetIconFile(iconPath);
        }

        var transport = new PhotinoWebViewTransport(window);
        using var runtime = new DesktopCompositionRoot(
            options,
            transport,
            message => Console.Error.WriteLine($"[Senda.Desktop] {message}"));

        window.Load(startUri);
        window.WaitForClose();
    }
}

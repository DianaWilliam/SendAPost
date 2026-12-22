using Photino.NET;
using Senda.Desktop.Bridge;
using Senda.Desktop.Host;
using Senda.Persistence.FileSystem;

namespace Senda.Desktop;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        DesktopHostOptions options = DesktopHostOptions.FromEnvironmentAndArgs(args);
        string logBaseDir = options.GlobalConfigDirectory ?? AppPaths.GetDefaultAppConfigDirectory();
        var logger = new FileDiagnosticLogger(logBaseDir);

        Action<string> errorLog = message =>
        {
            logger.LogError(message);
#if DEBUG
            Console.Error.WriteLine($"[Senda.Desktop] {message}");
#endif
        };

        AppDomain.CurrentDomain.UnhandledException += (_, eventArgs) =>
        {
            Exception? ex = eventArgs.ExceptionObject as Exception;
            string detail = eventArgs.IsTerminating ? "terminating" : "non-terminating";
            logger.LogError($"Unhandled AppDomain exception ({detail}): {eventArgs.ExceptionObject}", ex);
#if DEBUG
            Console.Error.WriteLine($"[Senda.Desktop] Unhandled AppDomain exception ({detail}): {eventArgs.ExceptionObject}");
#endif
        };

        TaskScheduler.UnobservedTaskException += (_, eventArgs) =>
        {
            logger.LogError("Unobserved Task exception", eventArgs.Exception);
#if DEBUG
            Console.Error.WriteLine($"[Senda.Desktop] Unobserved Task exception: {eventArgs.Exception}");
#endif
            eventArgs.SetObserved();
        };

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
            errorLog);

        window.Load(startUri);
        window.WaitForClose();
    }
}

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
        var schemeHandler = new StaticAssetSchemeHandler(options.WwwRootPath);

        var window = new PhotinoWindow()
            .SetTitle(options.InitialTitle)
            .SetUseOsDefaultSize(false)
            .SetSize(options.InitialWidth, options.InitialHeight)
            .SetMinSize(options.MinWidth, options.MinHeight)
            .Center()
            .SetDevToolsEnabled(options.EnableDevTools)
            .SetContextMenuEnabled(options.EnableDevTools)
            .SetGrantBrowserPermissions(false)
            .SetLogVerbosity(options.EnableDevTools ? 2 : 0)
            .RegisterCustomSchemeHandler(
                StaticAssetSchemeHandler.SchemeName,
                (object sender, string scheme, string url, out string contentType) =>
                    schemeHandler.HandleRequest(url, out contentType)!);

        var transport = new PhotinoWebViewTransport(window);
        using var runtime = new DesktopCompositionRoot(
            options,
            transport,
            message => Console.Error.WriteLine($"[Senda.Desktop] {message}"));

        window.Load(options.StartUri);
        window.WaitForClose();
    }
}

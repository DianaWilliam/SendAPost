using System.Diagnostics.CodeAnalysis;
using Senda.Desktop.Bridge;

namespace Senda.Desktop.Host;

public sealed record DesktopHostOptions
{
    public const string DevUrlEnvironmentVariable = "SENDA_DEV_URL";
    public const string DevToolsEnvironmentVariable = "SENDA_DEVTOOLS";
    public const string ConfigDirEnvironmentVariable = "SENDA_CONFIG_DIR";

    [SuppressMessage("Design", "CA1056:URI-like properties should not be strings", Justification = "Matches CLI/environment configuration representation; StartUri exposes the parsed Uri.")]
    public string? DevServerUrl { get; init; }

    public required string WwwRootPath { get; init; }
    public bool EnableDevTools { get; init; }
    public string? GlobalConfigDirectory { get; init; }
    public string InitialTitle { get; init; } = "SendAPost";
    public int InitialWidth { get; init; } = 1280;
    public int InitialHeight { get; init; } = 800;
    public int MinWidth { get; init; } = 960;
    public int MinHeight { get; init; } = 600;

    public Uri StartUri => !string.IsNullOrWhiteSpace(DevServerUrl)
        ? new Uri(DevServerUrl, UriKind.Absolute)
        : StaticAssetSchemeHandler.DefaultStartUri;

    public static DesktopHostOptions FromEnvironmentAndArgs(
        string[] args,
        string? baseDirectory = null,
        Func<string, string?>? getEnvironmentVariable = null)
    {
        ArgumentNullException.ThrowIfNull(args);

        Func<string, string?> envReader = getEnvironmentVariable ?? Environment.GetEnvironmentVariable;

        string? cliDevUrl = null;
        bool? cliDevTools = null;

        for (int i = 0; i < args.Length; i++)
        {
            string arg = args[i];
            if (string.IsNullOrWhiteSpace(arg))
            {
                continue;
            }

            if (arg.StartsWith("--dev-url=", StringComparison.OrdinalIgnoreCase))
            {
                cliDevUrl = arg["--dev-url=".Length..];
                continue;
            }

            if (string.Equals(arg, "--dev-url", StringComparison.OrdinalIgnoreCase))
            {
                if (i + 1 >= args.Length)
                {
                    throw new ArgumentException("Missing value for '--dev-url'.", nameof(args));
                }

                cliDevUrl = args[++i];
                continue;
            }

            if (string.Equals(arg, "--devtools", StringComparison.OrdinalIgnoreCase))
            {
                cliDevTools = true;
                continue;
            }

            if (arg.StartsWith("--devtools=", StringComparison.OrdinalIgnoreCase))
            {
                string rawFlag = arg["--devtools=".Length..];
                cliDevTools = ParseBooleanFlag(rawFlag, "--devtools");
            }
        }

        string? rawDevUrl = cliDevUrl ?? envReader(DevUrlEnvironmentVariable);
        string? validatedDevUrl = ValidateDevServerUrl(rawDevUrl);

        bool enableDevTools = cliDevTools ?? ResolveDevToolsFromEnvironment(envReader(DevToolsEnvironmentVariable));

        string? rawConfigDir = envReader(ConfigDirEnvironmentVariable);
        string? globalConfigDirectory = string.IsNullOrWhiteSpace(rawConfigDir)
            ? null
            : Path.GetFullPath(rawConfigDir.Trim());

        string resolvedBaseDir = string.IsNullOrWhiteSpace(baseDirectory)
            ? AppContext.BaseDirectory
            : baseDirectory;

        string wwwRootPath = Path.GetFullPath(Path.Combine(resolvedBaseDir, "wwwroot"));

        return new DesktopHostOptions
        {
            DevServerUrl = validatedDevUrl,
            WwwRootPath = wwwRootPath,
            EnableDevTools = enableDevTools,
            GlobalConfigDirectory = globalConfigDirectory
        };
    }

    private static string? ValidateDevServerUrl(string? rawDevUrl)
    {
        if (string.IsNullOrWhiteSpace(rawDevUrl))
        {
            return null;
        }

        string trimmed = rawDevUrl.Trim();
        if (!Uri.TryCreate(trimmed, UriKind.Absolute, out Uri? uri) ||
            (!string.Equals(uri.Scheme, Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase) &&
             !string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)))
        {
            throw new ArgumentException($"Dev server URL must be an absolute http or https URI: '{rawDevUrl}'.", nameof(rawDevUrl));
        }

        if (!uri.IsLoopback)
        {
            throw new ArgumentException($"Dev server URL must point to a loopback host (localhost, 127.0.0.1, or [::1]): '{rawDevUrl}'.", nameof(rawDevUrl));
        }

        return trimmed;
    }

    private static bool ResolveDevToolsFromEnvironment(string? rawValue)
    {
        if (string.IsNullOrWhiteSpace(rawValue))
        {
#if DEBUG
            return true;
#else
            return false;
#endif
        }

        return ParseBooleanFlag(rawValue, DevToolsEnvironmentVariable);
    }

    private static bool ParseBooleanFlag(string rawValue, string sourceName)
    {
        string normalized = rawValue.Trim();
        if (string.Equals(normalized, "1", StringComparison.Ordinal) ||
            string.Equals(normalized, "true", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(normalized, "yes", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        if (string.Equals(normalized, "0", StringComparison.Ordinal) ||
            string.Equals(normalized, "false", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(normalized, "no", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        throw new ArgumentException($"Invalid boolean value '{rawValue}' for '{sourceName}'.", nameof(rawValue));
    }
}

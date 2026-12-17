using System.Diagnostics.CodeAnalysis;
using Senda.Persistence.FileSystem;

namespace Senda.Desktop.Bridge;

public sealed class StaticAssetSchemeHandler
{
    public const string SchemeName = "app";
    public const string DefaultHost = "senda";
    public const string DefaultDocument = "index.html";

    public static Uri DefaultStartUri { get; } = new($"{SchemeName}://{DefaultHost}/{DefaultDocument}", UriKind.Absolute);

    private static readonly Dictionary<string, string> MimeTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".html"] = "text/html; charset=utf-8",
        [".htm"] = "text/html; charset=utf-8",
        [".js"] = "text/javascript; charset=utf-8",
        [".mjs"] = "text/javascript; charset=utf-8",
        [".css"] = "text/css; charset=utf-8",
        [".json"] = "application/json; charset=utf-8",
        [".map"] = "application/json; charset=utf-8",
        [".svg"] = "image/svg+xml",
        [".png"] = "image/png",
        [".jpg"] = "image/jpeg",
        [".jpeg"] = "image/jpeg",
        [".gif"] = "image/gif",
        [".webp"] = "image/webp",
        [".ico"] = "image/x-icon",
        [".woff"] = "font/woff",
        [".woff2"] = "font/woff2",
        [".ttf"] = "font/ttf",
        [".wasm"] = "application/wasm",
        [".txt"] = "text/plain; charset=utf-8"
    };

    private readonly string _wwwRootPath;

    public StaticAssetSchemeHandler(string wwwRootPath)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(wwwRootPath);
        _wwwRootPath = Path.GetFullPath(wwwRootPath);
    }

    [SuppressMessage("Design", "CA1054:URI-like parameters should not be strings", Justification = "Matches Photino.NET NetCustomSchemeDelegate signature.")]
    public Stream? HandleRequest(string url, out string contentType)
    {
        contentType = "application/octet-stream";

        if (string.IsNullOrWhiteSpace(url) ||
            !Uri.TryCreate(url, UriKind.Absolute, out Uri? uri) ||
            !string.Equals(uri.Scheme, SchemeName, StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(uri.Host, DefaultHost, StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        try
        {
            string unescapedPath = Uri.UnescapeDataString(uri.AbsolutePath);
            string trimmedPath = unescapedPath.TrimStart('/');

            if (string.IsNullOrEmpty(trimmedPath))
            {
                trimmedPath = DefaultDocument;
            }
            else if (trimmedPath.EndsWith('/'))
            {
                trimmedPath += DefaultDocument;
            }

            if (trimmedPath.Contains('\\', StringComparison.Ordinal))
            {
                return null;
            }

            string fullPath = PathGuard.ResolveSafePath(_wwwRootPath, trimmedPath);
            if (!File.Exists(fullPath))
            {
                return null;
            }

            contentType = GetContentType(fullPath);
            return new FileStream(fullPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or ArgumentException or UriFormatException or IOException)
        {
            return null;
        }
    }

    public static string GetContentType(string filePath)
    {
        string extension = Path.GetExtension(filePath);
        if (!string.IsNullOrEmpty(extension) && MimeTypes.TryGetValue(extension, out string? mimeType))
        {
            return mimeType;
        }

        return "application/octet-stream";
    }
}

using System.Text;
using Senda.Desktop.Bridge;

namespace Senda.Desktop.Tests;

public sealed class StaticAssetSchemeHandlerTests
{
    [Fact]
    public void HandleRequest_ReturnsIndexHtml_ForDefaultAndRootUrls()
    {
        using var tempDir = new TempDirectory();
        string wwwRoot = Path.Combine(tempDir.FullPath, "wwwroot");
        Directory.CreateDirectory(wwwRoot);
        File.WriteAllText(Path.Combine(wwwRoot, "index.html"), "<h1>Senda</h1>", Encoding.UTF8);

        var handler = new StaticAssetSchemeHandler(wwwRoot);

        using Stream? stream1 = handler.HandleRequest("app://senda/index.html", out string contentType1);
        using Stream? stream2 = handler.HandleRequest("app://senda/", out string contentType2);

        Assert.NotNull(stream1);
        Assert.NotNull(stream2);
        Assert.Equal("text/html; charset=utf-8", contentType1);
        Assert.Equal("text/html; charset=utf-8", contentType2);

        using var reader = new StreamReader(stream1, Encoding.UTF8);
        Assert.Equal("<h1>Senda</h1>", reader.ReadToEnd());
    }

    [Theory]
    [InlineData("assets/app.js", "text/javascript; charset=utf-8")]
    [InlineData("assets/styles.css", "text/css; charset=utf-8")]
    [InlineData("assets/logo.svg", "image/svg+xml")]
    [InlineData("assets/manifest.json", "application/json; charset=utf-8")]
    [InlineData("fonts/inter.woff2", "font/woff2")]
    public void HandleRequest_ReturnsNestedAssetWithExpectedMimeType_AndIgnoresQueryAndFragment(
        string relativePath,
        string expectedContentType)
    {
        using var tempDir = new TempDirectory();
        string wwwRoot = Path.Combine(tempDir.FullPath, "wwwroot");
        string fullAssetPath = Path.Combine(wwwRoot, relativePath.Replace('/', Path.DirectorySeparatorChar));
        Directory.CreateDirectory(Path.GetDirectoryName(fullAssetPath)!);
        File.WriteAllText(fullAssetPath, "asset-content", Encoding.UTF8);

        var handler = new StaticAssetSchemeHandler(wwwRoot);

        using Stream? stream = handler.HandleRequest(
            $"app://senda/{relativePath}?v=123#section",
            out string contentType);

        Assert.NotNull(stream);
        Assert.Equal(expectedContentType, contentType);
    }

    [Theory]
    [InlineData("app://senda/../secret.txt")]
    [InlineData("app://senda/%2e%2e/secret.txt")]
    [InlineData("app://senda/assets/../../secret.txt")]
    [InlineData("app://senda/assets/%2e%2e/%2e%2e/secret.txt")]
    public void HandleRequest_BlocksPathTraversalAttempts(string maliciousUrl)
    {
        using var tempDir = new TempDirectory();
        string wwwRoot = Path.Combine(tempDir.FullPath, "wwwroot");
        Directory.CreateDirectory(Path.Combine(wwwRoot, "assets"));
        File.WriteAllText(Path.Combine(tempDir.FullPath, "secret.txt"), "top-secret", Encoding.UTF8);

        var handler = new StaticAssetSchemeHandler(wwwRoot);

        using Stream? stream = handler.HandleRequest(maliciousUrl, out _);

        Assert.Null(stream);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("http://senda/index.html")]
    [InlineData("file:///index.html")]
    [InlineData("app://senda/does-not-exist.js")]
    public void HandleRequest_ReturnsNull_ForInvalidSchemeOrMissingFile(string url)
    {
        using var tempDir = new TempDirectory();
        string wwwRoot = Path.Combine(tempDir.FullPath, "wwwroot");
        Directory.CreateDirectory(wwwRoot);

        var handler = new StaticAssetSchemeHandler(wwwRoot);

        using Stream? stream = handler.HandleRequest(url, out _);

        Assert.Null(stream);
    }

    [Fact]
    public void HandleRequest_ReturnsNull_ForUnexpectedHost()
    {
        using var tempDir = new TempDirectory();
        string wwwRoot = Path.Combine(tempDir.FullPath, "wwwroot");
        Directory.CreateDirectory(wwwRoot);
        File.WriteAllText(Path.Combine(wwwRoot, "index.html"), "<h1>Senda</h1>", Encoding.UTF8);

        var handler = new StaticAssetSchemeHandler(wwwRoot);

        using Stream? stream = handler.HandleRequest("app://other-host/index.html", out _);

        Assert.Null(stream);
    }
}

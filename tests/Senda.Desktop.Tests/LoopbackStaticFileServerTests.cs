using System.Net;
using System.Text;
using Senda.Desktop.Bridge;

namespace Senda.Desktop.Tests;

public sealed class LoopbackStaticFileServerTests
{
    [Fact]
    public async Task ServesIndexHtmlAndAssets_WithExpectedContentTypes()
    {
        using var tempDir = new TempDirectory();
        string wwwRoot = Path.Combine(tempDir.FullPath, "wwwroot");
        string assetsDir = Path.Combine(wwwRoot, "assets");
        Directory.CreateDirectory(assetsDir);
        File.WriteAllText(Path.Combine(wwwRoot, "index.html"), "<html><head></head><body>ok</body></html>", Encoding.UTF8);
        File.WriteAllText(Path.Combine(assetsDir, "app.js"), "console.log('ok');", Encoding.UTF8);

        using var server = new LoopbackStaticFileServer(wwwRoot, disableDevToolsShortcuts: false);
        using var client = new HttpClient();

        using HttpResponseMessage indexResponse = await client.GetAsync(server.BaseUri);
        string indexBody = await indexResponse.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.OK, indexResponse.StatusCode);
        Assert.Equal("text/html", indexResponse.Content.Headers.ContentType?.MediaType);
        Assert.DoesNotContain("F12", indexBody, StringComparison.Ordinal);

        var rootUri = new Uri(server.BaseUri, "/");
        using HttpResponseMessage rootResponse = await client.GetAsync(rootUri);
        Assert.Equal(HttpStatusCode.OK, rootResponse.StatusCode);

        var assetUri = new Uri(server.BaseUri, "/assets/app.js?v=123");
        using HttpResponseMessage assetResponse = await client.GetAsync(assetUri);
        string assetBody = await assetResponse.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.OK, assetResponse.StatusCode);
        Assert.Equal("text/javascript", assetResponse.Content.Headers.ContentType?.MediaType);
        Assert.Equal("console.log('ok');", assetBody);
    }

    [Fact]
    public async Task InjectsDevToolsBlockerScript_WhenEnabled()
    {
        using var tempDir = new TempDirectory();
        string wwwRoot = Path.Combine(tempDir.FullPath, "wwwroot");
        Directory.CreateDirectory(wwwRoot);
        File.WriteAllText(Path.Combine(wwwRoot, "index.html"), "<html><head><title>Test</title></head><body></body></html>", Encoding.UTF8);

        using var server = new LoopbackStaticFileServer(wwwRoot, disableDevToolsShortcuts: true);
        using var client = new HttpClient();

        string html = await client.GetStringAsync(server.BaseUri);

        Assert.Contains("F12", html, StringComparison.Ordinal);
        Assert.Contains("contextmenu", html, StringComparison.Ordinal);
        Assert.Contains("<title>Test</title>", html, StringComparison.Ordinal);
    }

    [Fact]
    public async Task BlocksPathTraversal_AndReturnsExpectedErrors()
    {
        using var tempDir = new TempDirectory();
        string wwwRoot = Path.Combine(tempDir.FullPath, "wwwroot");
        Directory.CreateDirectory(wwwRoot);
        File.WriteAllText(Path.Combine(tempDir.FullPath, "secret.txt"), "top-secret", Encoding.UTF8);

        using var server = new LoopbackStaticFileServer(wwwRoot);
        using var client = new HttpClient();

        using HttpResponseMessage traversal = await client.GetAsync(new Uri(server.BaseUri, "/%2e%2e/secret.txt"));
        Assert.Equal(HttpStatusCode.NotFound, traversal.StatusCode);

        using HttpResponseMessage missing = await client.GetAsync(new Uri(server.BaseUri, "/does-not-exist.js"));
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);

        using HttpResponseMessage methodNotAllowed = await client.PostAsync(server.BaseUri, new StringContent("x"));
        Assert.Equal(HttpStatusCode.MethodNotAllowed, methodNotAllowed.StatusCode);
    }

    [Fact]
    public void ReusesPreferredPort_AndFallsBackToEphemeralWhenOccupied()
    {
        using var tempDir = new TempDirectory();
        string wwwRoot = Path.Combine(tempDir.FullPath, "wwwroot");
        Directory.CreateDirectory(wwwRoot);

        using var first = new LoopbackStaticFileServer(wwwRoot);
        Assert.Equal(LoopbackStaticFileServer.DefaultPreferredPort, first.BaseUri.Port);

        using var second = new LoopbackStaticFileServer(wwwRoot);
        Assert.NotEqual(first.BaseUri.Port, second.BaseUri.Port);
    }
}

using System.Net;
using System.Net.Sockets;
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

    [Fact]
    public async Task DevToolsBlockerScript_AllowsContextMenuOnEditableElements()
    {
        using var tempDir = new TempDirectory();
        string wwwRoot = Path.Combine(tempDir.FullPath, "wwwroot");
        Directory.CreateDirectory(wwwRoot);
        File.WriteAllText(Path.Combine(wwwRoot, "index.html"), "<html><head></head><body></body></html>", Encoding.UTF8);

        using var server = new LoopbackStaticFileServer(wwwRoot, disableDevToolsShortcuts: true, preferredPort: 0);
        using var client = new HttpClient();

        string html = await client.GetStringAsync(server.BaseUri);

        Assert.Contains("contextmenu", html, StringComparison.Ordinal);
        Assert.Contains("input, textarea, [contenteditable=\"true\"], .cm-content", html, StringComparison.Ordinal);
        Assert.Contains("closest(", html, StringComparison.Ordinal);
    }

    [Fact]
    public async Task IncompleteRequest_TimesOutAndClosesConnection()
    {
        using var tempDir = new TempDirectory();
        string wwwRoot = Path.Combine(tempDir.FullPath, "wwwroot");
        Directory.CreateDirectory(wwwRoot);
        File.WriteAllText(Path.Combine(wwwRoot, "index.html"), "<html><head></head><body>ok</body></html>", Encoding.UTF8);

        using var server = new LoopbackStaticFileServer(
            wwwRoot,
            preferredPort: 0,
            requestReadTimeout: TimeSpan.FromMilliseconds(200));

        using var tcp = new TcpClient();
        await tcp.ConnectAsync(IPAddress.Loopback, server.BaseUri.Port);
        using NetworkStream stream = tcp.GetStream();

        byte[] partialRequest = Encoding.ASCII.GetBytes("GET /index.html");
        await stream.WriteAsync(partialRequest);
        await stream.FlushAsync();

        byte[] buffer = new byte[128];
        using var readCts = new CancellationTokenSource(TimeSpan.FromSeconds(3));
        int bytesRead = await stream.ReadAsync(buffer, readCts.Token);

        Assert.Equal(0, bytesRead);
    }

    [Fact]
    public async Task HandlesConcurrentRequests_WithinConfiguredConcurrencyLimit()
    {
        using var tempDir = new TempDirectory();
        string wwwRoot = Path.Combine(tempDir.FullPath, "wwwroot");
        Directory.CreateDirectory(wwwRoot);
        File.WriteAllText(Path.Combine(wwwRoot, "index.html"), "<html><head></head><body>ok</body></html>", Encoding.UTF8);

        using var server = new LoopbackStaticFileServer(
            wwwRoot,
            preferredPort: 0,
            requestReadTimeout: TimeSpan.FromSeconds(2),
            maxConcurrentConnections: 4);

        using var client = new HttpClient();
        Task<HttpResponseMessage>[] tasks = Enumerable.Range(0, 16)
            .Select(_ => client.GetAsync(server.BaseUri))
            .ToArray();

        HttpResponseMessage[] responses = await Task.WhenAll(tasks);
        try
        {
            Assert.All(responses, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        }
        finally
        {
            foreach (HttpResponseMessage response in responses)
            {
                response.Dispose();
            }
        }
    }
}

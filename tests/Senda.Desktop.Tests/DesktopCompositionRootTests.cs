using System.Text.Json;
using Senda.Desktop.Bridge;
using Senda.Desktop.Host;

namespace Senda.Desktop.Tests;

public sealed class DesktopCompositionRootTests
{
    [Fact]
    public async Task Dispatcher_HandlesBootstrapAndDisposesCleanly()
    {
        using var tempDir = new TempDirectory();
        var options = new DesktopHostOptions
        {
            WwwRootPath = Path.Combine(tempDir.FullPath, "wwwroot"),
            GlobalConfigDirectory = Path.Combine(tempDir.FullPath, "config")
        };

        var transport = new NoOpWebViewTransport();

        using var root = new DesktopCompositionRoot(options, transport);

        string responseJson = await root.Dispatcher.DispatchJsonAsync(
            "{\"id\":\"boot-1\",\"method\":\"app.getBootstrap\"}");

        using JsonDocument doc = JsonDocument.Parse(responseJson);
        JsonElement json = doc.RootElement;

        Assert.Equal("boot-1", json.GetProperty("id").GetString());
        Assert.False(json.TryGetProperty("error", out _));
        Assert.True(json.TryGetProperty("result", out JsonElement result));
        Assert.False(string.IsNullOrWhiteSpace(result.GetProperty("platform").GetString()));

        string inspectJson = await root.Dispatcher.DispatchJsonAsync(
            """{"id":"insp-missing","method":"response.inspect","params":{"responseId":"missing"}}""");

        using JsonDocument inspectDoc = JsonDocument.Parse(inspectJson);
        Assert.Equal("insp-missing", inspectDoc.RootElement.GetProperty("id").GetString());
        Assert.Equal("NOT_FOUND", inspectDoc.RootElement.GetProperty("error").GetProperty("code").GetString());

        string runSnapJson = await root.Dispatcher.DispatchJsonAsync(
            """{"id":"run-missing","method":"runner.getRunSnapshot","params":{"runId":"missing"}}""");

        using JsonDocument runSnapDoc = JsonDocument.Parse(runSnapJson);
        Assert.Equal("run-missing", runSnapDoc.RootElement.GetProperty("id").GetString());
        Assert.Equal("NOT_FOUND", runSnapDoc.RootElement.GetProperty("error").GetProperty("code").GetString());
    }

    private sealed class NoOpWebViewTransport : IWebViewTransport
    {
        public event Action<string>? MessageReceived
        {
            add { }
            remove { }
        }

        public event Action? Closing
        {
            add { }
            remove { }
        }

        public void SendMessage(string message) { }
        public string[]? ShowOpenFolder(string? title = null, string? defaultPath = null, bool multiSelect = false) => null;
        public string[]? ShowOpenFile(string? title = null, string? defaultPath = null, bool multiSelect = false, (string Name, string[] Extensions)[]? filters = null) => null;
        public string? ShowSaveFile(string? title = null, string? defaultPath = null, (string Name, string[] Extensions)[]? filters = null) => null;
    }
}

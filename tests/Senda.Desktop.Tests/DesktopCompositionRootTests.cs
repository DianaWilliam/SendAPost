using System.Text.Json;
using Senda.Core.Domain;
using Senda.Desktop.Bridge;
using Senda.Desktop.Host;
using Senda.Persistence.Repositories;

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

    [Fact]
    public async Task Dispatcher_ListsHttpHistoryFromWorkspaceStore()
    {
        using var tempDir = new TempDirectory();
        string workspacePath = Path.Combine(tempDir.FullPath, "ws");
        var options = new DesktopHostOptions
        {
            WwwRootPath = Path.Combine(tempDir.FullPath, "wwwroot"),
            GlobalConfigDirectory = Path.Combine(tempDir.FullPath, "config")
        };

        using var root = new DesktopCompositionRoot(options, new NoOpWebViewTransport());

        string initPayload = JsonSerializer.Serialize(new
        {
            id = "init-1",
            method = "workspace.init",
            @params = new { rootPath = workspacePath, workspaceName = "History Test" }
        });
        string initResponse = await root.Dispatcher.DispatchJsonAsync(initPayload);
        using JsonDocument initDoc = JsonDocument.Parse(initResponse);
        Assert.False(initDoc.RootElement.TryGetProperty("error", out _));

        using var historyStore = new HttpHistoryStore();
        await historyStore.AppendAsync(
            workspacePath,
            new HttpHistoryEntry
            {
                Id = "hist-1",
                TimestampUtc = DateTimeOffset.UtcNow,
                RequestName = "Get Users",
                Method = "GET",
                ResolvedUrl = "https://example.com/users",
                StatusCode = 200,
                DurationMs = 42.5,
                ResponseBytes = 128
            });

        string listResponse = await root.Dispatcher.DispatchJsonAsync(
            """{"id":"hist-list-1","method":"history.list","params":{"limit":10}}""");
        using JsonDocument listDoc = JsonDocument.Parse(listResponse);
        Assert.False(listDoc.RootElement.TryGetProperty("error", out _));

        JsonElement entries = listDoc.RootElement.GetProperty("result").GetProperty("entries");
        Assert.Equal(1, entries.GetArrayLength());
        Assert.Equal("hist-1", entries[0].GetProperty("id").GetString());
        Assert.Equal("Get Users", entries[0].GetProperty("requestName").GetString());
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

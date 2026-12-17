using Senda.Application.Ipc;
using Senda.Desktop.Bridge;

namespace Senda.Desktop.Tests;

public sealed class PhotinoNativeDialogServiceTests
{
    [Fact]
    public async Task PickDirectoryAsync_ReturnsTrimmedFirstSelection_AndNormalizesEmptyResultToNull()
    {
        var transport = new FakeDialogTransport();
        var service = new PhotinoNativeDialogService(transport);

        transport.NextResult = ["  C:\\workspaces\\api  ", "C:\\other"];
        string? selected = await service.PickDirectoryAsync("  Choose Workspace  ");
        Assert.Equal("C:\\workspaces\\api", selected);
        Assert.Equal("Choose Workspace", transport.LastTitle);
        Assert.False(transport.LastMultiSelect);

        transport.NextResult = ["   ", ""];
        Assert.Null(await service.PickDirectoryAsync());

        transport.NextResult = null;
        Assert.Null(await service.PickDirectoryAsync());
    }

    [Fact]
    public async Task PickDirectoryAsync_PassesNullDefaultPath_WhenDirectoryDoesNotExist()
    {
        using var tempDir = new TempDirectory();
        var transport = new FakeDialogTransport();
        var service = new PhotinoNativeDialogService(transport);

        await service.PickDirectoryAsync(defaultPath: tempDir.FullPath);
        Assert.Equal(Path.GetFullPath(tempDir.FullPath), transport.LastDefaultPath);

        string missingPath = Path.Combine(tempDir.FullPath, "missing-folder");
        await service.PickDirectoryAsync(defaultPath: missingPath);
        Assert.Null(transport.LastDefaultPath);
    }

    [Fact]
    public async Task PickDirectoryAsync_ThrowsConflict_WhenDialogIsAlreadyOpen()
    {
        var entered = new ManualResetEventSlim(false);
        var release = new ManualResetEventSlim(false);
        var transport = new FakeDialogTransport
        {
            OnShow = () =>
            {
                entered.Set();
                release.Wait(TimeSpan.FromSeconds(5));
                return ["C:\\workspaces\\demo"];
            }
        };

        var service = new PhotinoNativeDialogService(transport);

        Task<string?> firstTask = Task.Run(() => service.PickDirectoryAsync());
        Assert.True(entered.Wait(TimeSpan.FromSeconds(5)));

        ApplicationErrorException error = await Assert.ThrowsAsync<ApplicationErrorException>(
            () => service.PickDirectoryAsync());
        Assert.Equal(IpcErrorCodes.Conflict, error.Code);

        release.Set();
        Assert.Equal("C:\\workspaces\\demo", await firstTask);
    }

    private sealed class FakeDialogTransport : IWebViewTransport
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

        public string[]? NextResult { get; set; }
        public Func<string[]?>? OnShow { get; set; }
        public string? LastTitle { get; private set; }
        public string? LastDefaultPath { get; private set; }
        public bool LastMultiSelect { get; private set; }

        public void SendMessage(string message) { }

        public string[]? ShowOpenFolder(string? title = null, string? defaultPath = null, bool multiSelect = false)
        {
            LastTitle = title;
            LastDefaultPath = defaultPath;
            LastMultiSelect = multiSelect;
            return OnShow is not null ? OnShow() : NextResult;
        }
    }
}

namespace Senda.Desktop.Bridge;

public interface IWebViewTransport
{
    event Action<string>? MessageReceived;
    event Action? Closing;

    void SendMessage(string message);
    string[]? ShowOpenFolder(string? title = null, string? defaultPath = null, bool multiSelect = false);
    string[]? ShowOpenFile(string? title = null, string? defaultPath = null, bool multiSelect = false, (string Name, string[] Extensions)[]? filters = null);
    string? ShowSaveFile(string? title = null, string? defaultPath = null, (string Name, string[] Extensions)[]? filters = null);
}

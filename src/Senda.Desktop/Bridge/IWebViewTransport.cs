namespace Senda.Desktop.Bridge;

public interface IWebViewTransport
{
    event Action<string>? MessageReceived;
    event Action? Closing;

    void SendMessage(string message);
    string[]? ShowOpenFolder(string? title = null, string? defaultPath = null, bool multiSelect = false);
}

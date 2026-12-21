using Photino.NET;

namespace Senda.Desktop.Bridge;

public sealed class PhotinoWebViewTransport : IWebViewTransport
{
    private readonly PhotinoWindow _window;

    public PhotinoWebViewTransport(PhotinoWindow window)
    {
        ArgumentNullException.ThrowIfNull(window);
        _window = window;

        _window.RegisterWebMessageReceivedHandler((_, message) => MessageReceived?.Invoke(message));
        _window.RegisterWindowClosingHandler((_, _) =>
        {
            Closing?.Invoke();
            return false;
        });
    }

    public event Action<string>? MessageReceived;
    public event Action? Closing;

    public void SendMessage(string message)
    {
        ArgumentNullException.ThrowIfNull(message);
        _window.SendWebMessage(message);
    }

    public string[]? ShowOpenFolder(string? title = null, string? defaultPath = null, bool multiSelect = false)
    {
        return _window.ShowOpenFolder(title: title, defaultPath: defaultPath, multiSelect: multiSelect);
    }

    public string[]? ShowOpenFile(
        string? title = null,
        string? defaultPath = null,
        bool multiSelect = false,
        (string Name, string[] Extensions)[]? filters = null)
    {
        return _window.ShowOpenFile(title: title, defaultPath: defaultPath, multiSelect: multiSelect, filters: filters);
    }

    public string? ShowSaveFile(
        string? title = null,
        string? defaultPath = null,
        (string Name, string[] Extensions)[]? filters = null)
    {
        return _window.ShowSaveFile(title: title, defaultPath: defaultPath, filters: filters);
    }
}

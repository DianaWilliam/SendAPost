using System.Net;
using System.Net.Sockets;
using System.Text;
using Senda.Persistence.FileSystem;

namespace Senda.Desktop.Bridge;

public sealed class LoopbackStaticFileServer : IDisposable
{
    public const int DefaultPreferredPort = 47831;
    private const int MaxRequestHeaderBytes = 16 * 1024;

    private const string DevToolsBlockerScript =
        """<script>(function(){var b=function(e){e.preventDefault();e.stopPropagation();return false;};window.addEventListener('keydown',function(e){var k=(e.key||'').toLowerCase();if(e.key==='F12'||e.keyCode===123)return b(e);if(e.ctrlKey&&e.shiftKey&&(k==='i'||k==='j'||k==='c'))return b(e);if(e.ctrlKey&&k==='u')return b(e);},true);window.addEventListener('contextmenu',b,true);})();</script>""";

    private readonly string _wwwRootPath;
    private readonly bool _disableDevToolsShortcuts;
    private readonly TcpListener _listener;
    private readonly CancellationTokenSource _cts = new();
    private readonly Task _acceptLoop;
    private int _disposed;

    public LoopbackStaticFileServer(
        string wwwRootPath,
        bool disableDevToolsShortcuts = false,
        int preferredPort = DefaultPreferredPort)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(wwwRootPath);

        _wwwRootPath = Path.GetFullPath(wwwRootPath);
        _disableDevToolsShortcuts = disableDevToolsShortcuts;

        _listener = StartListenerWithFallback(preferredPort);

        int port = ((IPEndPoint)_listener.LocalEndpoint).Port;
        BaseUri = new Uri($"http://127.0.0.1:{port}/{StaticAssetSchemeHandler.DefaultDocument}", UriKind.Absolute);

        _acceptLoop = Task.Run(() => AcceptLoopAsync(_cts.Token), CancellationToken.None);
    }

    private static TcpListener StartListenerWithFallback(int preferredPort)
    {
        if (preferredPort > 0)
        {
            var preferred = new TcpListener(IPAddress.Loopback, preferredPort);
            try
            {
                preferred.Start();
                return preferred;
            }
            catch (SocketException)
            {
                preferred.Stop();
            }
        }

        var ephemeral = new TcpListener(IPAddress.Loopback, 0);
        ephemeral.Start();
        return ephemeral;
    }

    public Uri BaseUri { get; }

    private async Task AcceptLoopAsync(CancellationToken cancellationToken)
    {
        while (!cancellationToken.IsCancellationRequested)
        {
            TcpClient client;
            try
            {
                client = await _listener.AcceptTcpClientAsync(cancellationToken).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch (ObjectDisposedException)
            {
                break;
            }
            catch (SocketException)
            {
                if (cancellationToken.IsCancellationRequested)
                {
                    break;
                }

                continue;
            }

            _ = Task.Run(() => HandleClientAsync(client, cancellationToken), CancellationToken.None);
        }
    }

    private async Task HandleClientAsync(TcpClient client, CancellationToken cancellationToken)
    {
        using (client)
        {
            try
            {
                client.NoDelay = true;
                using NetworkStream stream = client.GetStream();

                string? requestLine = await ReadRequestLineAsync(stream, cancellationToken).ConfigureAwait(false);
                if (string.IsNullOrEmpty(requestLine))
                {
                    await WriteResponseAsync(stream, 400, "Bad Request", "text/plain; charset=utf-8", ReadOnlyMemory<byte>.Empty, headOnly: false, cancellationToken).ConfigureAwait(false);
                    return;
                }

                string[] parts = requestLine.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                if (parts.Length < 2)
                {
                    await WriteResponseAsync(stream, 400, "Bad Request", "text/plain; charset=utf-8", ReadOnlyMemory<byte>.Empty, headOnly: false, cancellationToken).ConfigureAwait(false);
                    return;
                }

                string method = parts[0];
                string rawTarget = parts[1];

                bool isHead = string.Equals(method, "HEAD", StringComparison.OrdinalIgnoreCase);
                bool isGet = string.Equals(method, "GET", StringComparison.OrdinalIgnoreCase);
                if (!isGet && !isHead)
                {
                    await WriteResponseAsync(stream, 405, "Method Not Allowed", "text/plain; charset=utf-8", ReadOnlyMemory<byte>.Empty, isHead, cancellationToken).ConfigureAwait(false);
                    return;
                }

                string? fullPath = ResolveRequestPath(rawTarget);
                if (fullPath is null || !File.Exists(fullPath))
                {
                    await WriteResponseAsync(stream, 404, "Not Found", "text/plain; charset=utf-8", ReadOnlyMemory<byte>.Empty, isHead, cancellationToken).ConfigureAwait(false);
                    return;
                }

                string contentType = StaticAssetSchemeHandler.GetContentType(fullPath);
                byte[] body = await File.ReadAllBytesAsync(fullPath, cancellationToken).ConfigureAwait(false);

                if (_disableDevToolsShortcuts &&
                    string.Equals(Path.GetExtension(fullPath), ".html", StringComparison.OrdinalIgnoreCase))
                {
                    body = InjectDevToolsBlocker(body);
                }

                await WriteResponseAsync(stream, 200, "OK", contentType, body, isHead, cancellationToken).ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is IOException or SocketException or OperationCanceledException or ObjectDisposedException)
            {
            }
        }
    }

    private string? ResolveRequestPath(string rawTarget)
    {
        try
        {
            string pathOnly = rawTarget;

            int queryIndex = pathOnly.IndexOf('?', StringComparison.Ordinal);
            if (queryIndex >= 0)
            {
                pathOnly = pathOnly[..queryIndex];
            }

            int fragmentIndex = pathOnly.IndexOf('#', StringComparison.Ordinal);
            if (fragmentIndex >= 0)
            {
                pathOnly = pathOnly[..fragmentIndex];
            }

            string unescapedPath = Uri.UnescapeDataString(pathOnly);
            string trimmedPath = unescapedPath.TrimStart('/');

            if (string.IsNullOrEmpty(trimmedPath))
            {
                trimmedPath = StaticAssetSchemeHandler.DefaultDocument;
            }
            else if (trimmedPath.EndsWith('/'))
            {
                trimmedPath += StaticAssetSchemeHandler.DefaultDocument;
            }

            if (trimmedPath.Contains('\\', StringComparison.Ordinal))
            {
                return null;
            }

            return PathGuard.ResolveSafePath(_wwwRootPath, trimmedPath);
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or ArgumentException or UriFormatException)
        {
            return null;
        }
    }

    private static byte[] InjectDevToolsBlocker(byte[] htmlBytes)
    {
        string html = Encoding.UTF8.GetString(htmlBytes);
        int headOpenIndex = html.IndexOf("<head>", StringComparison.OrdinalIgnoreCase);
        if (headOpenIndex >= 0)
        {
            int insertAt = headOpenIndex + "<head>".Length;
            html = html.Insert(insertAt, DevToolsBlockerScript);
        }
        else
        {
            html = string.Concat(DevToolsBlockerScript, html);
        }

        return Encoding.UTF8.GetBytes(html);
    }

    private static async Task<string?> ReadRequestLineAsync(NetworkStream stream, CancellationToken cancellationToken)
    {
        byte[] buffer = new byte[MaxRequestHeaderBytes];
        int totalRead = 0;

        while (totalRead < buffer.Length)
        {
            int bytesRead = await stream.ReadAsync(buffer.AsMemory(totalRead, buffer.Length - totalRead), cancellationToken).ConfigureAwait(false);
            if (bytesRead == 0)
            {
                break;
            }

            totalRead += bytesRead;
            ReadOnlySpan<byte> slice = buffer.AsSpan(0, totalRead);
            int lineEnd = slice.IndexOf("\r\n"u8);
            if (lineEnd >= 0)
            {
                return Encoding.ASCII.GetString(slice[..lineEnd]);
            }

            // Wait until end of headers only if request line isn't complete yet.
        }

        return null;
    }

    private static async Task WriteResponseAsync(
        NetworkStream stream,
        int statusCode,
        string reasonPhrase,
        string contentType,
        ReadOnlyMemory<byte> body,
        bool headOnly,
        CancellationToken cancellationToken)
    {
        string header =
            $"HTTP/1.1 {statusCode} {reasonPhrase}\r\n" +
            $"Content-Type: {contentType}\r\n" +
            $"Content-Length: {body.Length}\r\n" +
            "Cache-Control: no-cache\r\n" +
            "X-Content-Type-Options: nosniff\r\n" +
            "Connection: close\r\n\r\n";

        byte[] headerBytes = Encoding.ASCII.GetBytes(header);
        await stream.WriteAsync(headerBytes, cancellationToken).ConfigureAwait(false);

        if (!headOnly && !body.IsEmpty)
        {
            await stream.WriteAsync(body, cancellationToken).ConfigureAwait(false);
        }

        await stream.FlushAsync(cancellationToken).ConfigureAwait(false);
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0)
        {
            return;
        }

        _cts.Cancel();
        try
        {
            _listener.Stop();
        }
        catch (SocketException)
        {
        }

        try
        {
            _acceptLoop.Wait(TimeSpan.FromSeconds(2));
        }
        catch (AggregateException)
        {
        }

        _cts.Dispose();
    }
}

using System.Net;
using System.Net.Sockets;
using System.Text;
using Senda.Core.Domain;
using Senda.Core.Http;

namespace Senda.Core.Tests.Http;

public sealed class HttpExecutorLoadTests
{
    [Fact]
    public async Task ExecuteAsync_WithDiscardResponseBody_ReturnsEmptyBodyAndExactSize()
    {
        string payload = new('a', 1500);
        await using var server = await LoopbackHttpServer.StartAsync(payload);

        using var pool = new LoadTransportPool(maxConnectionsPerServer: 8, useCookies: false);
        var executor = new HttpExecutor(pool);
        var request = new ResolvedHttpRequest
        {
            Method = "GET",
            Url = server.Uri
        };

        HttpExecutionResult result = await executor.ExecuteAsync(
            request,
            TransportProfile.Default,
            new HttpExecutionOptions(DiscardResponseBody: true));

        HttpExecutionSuccess success = Assert.IsType<HttpExecutionSuccess>(result);
        Assert.Equal(200, success.Response.StatusCode);
        Assert.True(success.Response.Body.IsEmpty);
        Assert.Equal(payload.Length, success.Response.Metrics.BodySizeBytes);
        Assert.False(success.Response.BodyTruncated);
    }

    [Fact]
    public void LoadTransportFactory_CreatesDistinctPoolsWithCookieIsolation()
    {
        var factory = new LoadTransportFactory();
        using IHttpTransportPool shared = factory.CreatePool(128, cookiesPerVu: false);
        using IHttpTransportPool vu1 = factory.CreateVuPool();
        using IHttpTransportPool vu2 = factory.CreateVuPool();

        using HttpInvokerLease lease1 = vu1.RentInvoker(TransportProfile.Default);
        using HttpInvokerLease lease2 = vu2.RentInvoker(TransportProfile.Default);
        using HttpInvokerLease sharedLease = shared.RentInvoker(TransportProfile.Default);

        Assert.NotSame(lease1.Invoker, lease2.Invoker);
        Assert.NotSame(lease1.Invoker, sharedLease.Invoker);
    }

    private sealed class LoopbackHttpServer : IAsyncDisposable
    {
        private readonly TcpListener _listener;
        private readonly CancellationTokenSource _cts = new();
        private readonly Task _loopTask;

        private LoopbackHttpServer(TcpListener listener, string body)
        {
            _listener = listener;
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            Uri = new Uri($"http://127.0.0.1:{port}/test");
            _loopTask = Task.Run(() => ServeAsync(body, _cts.Token));
        }

        public Uri Uri { get; }

        public static Task<LoopbackHttpServer> StartAsync(string body)
        {
            var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            return Task.FromResult(new LoopbackHttpServer(listener, body));
        }

        private async Task ServeAsync(string body, CancellationToken ct)
        {
            byte[] bodyBytes = Encoding.UTF8.GetBytes(body);
            string header =
                $"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: {bodyBytes.Length}\r\nConnection: close\r\n\r\n";
            byte[] headerBytes = Encoding.ASCII.GetBytes(header);

            try
            {
                while (!ct.IsCancellationRequested)
                {
                    using TcpClient client = await _listener.AcceptTcpClientAsync(ct).ConfigureAwait(false);
                    await using NetworkStream stream = client.GetStream();
                    byte[] reqBuf = new byte[1024];
                    _ = await stream.ReadAsync(reqBuf, ct).ConfigureAwait(false);
                    await stream.WriteAsync(headerBytes, ct).ConfigureAwait(false);
                    await stream.WriteAsync(bodyBytes, ct).ConfigureAwait(false);
                }
            }
            catch (OperationCanceledException)
            {
            }
            catch (ObjectDisposedException)
            {
            }
        }

        public async ValueTask DisposeAsync()
        {
            await _cts.CancelAsync().ConfigureAwait(false);
            _listener.Stop();
            try
            {
                await _loopTask.ConfigureAwait(false);
            }
            catch
            {
            }
            _cts.Dispose();
        }
    }
}

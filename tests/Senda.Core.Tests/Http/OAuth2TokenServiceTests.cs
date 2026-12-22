using System.Net;
using System.Net.Sockets;
using System.Text;
using Senda.Core.Domain;
using Senda.Core.Http;

namespace Senda.Core.Tests.Http;

public sealed class OAuth2TokenServiceTests
{
    private sealed class MutableTimeProvider(DateTimeOffset initialUtcNow) : TimeProvider
    {
        private DateTimeOffset _now = initialUtcNow;
        public override DateTimeOffset GetUtcNow() => _now;
        public void Advance(TimeSpan delta) => _now = _now.Add(delta);
    }

    [Fact]
    public async Task GetAccessTokenAsync_ShouldCacheAndRefreshWithin30SecondsOfExpiry()
    {
        int tokenHits = 0;
        string? lastAuthHeader = null;
        string? lastBody = null;

        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        int port = ((IPEndPoint)listener.LocalEndpoint).Port;

        using var serverCts = new CancellationTokenSource();
        Task serverTask = Task.Run(async () =>
        {
            while (!serverCts.Token.IsCancellationRequested)
            {
                TcpClient client;
                try
                {
                    client = await listener.AcceptTcpClientAsync(serverCts.Token);
                }
                catch (OperationCanceledException)
                {
                    break;
                }

                using (client)
                await using (NetworkStream stream = client.GetStream())
                {
                    byte[] buffer = new byte[4096];
                    int read = await stream.ReadAsync(buffer, serverCts.Token);
                    string requestText = Encoding.UTF8.GetString(buffer, 0, read);
                    int headerEnd = requestText.IndexOf("\r\n\r\n", StringComparison.Ordinal);
                    string headers = headerEnd >= 0 ? requestText[..headerEnd] : requestText;
                    lastBody = headerEnd >= 0 ? requestText[(headerEnd + 4)..] : string.Empty;
                    lastAuthHeader = headers.Split("\r\n")
                        .FirstOrDefault(h => h.StartsWith("Authorization:", StringComparison.OrdinalIgnoreCase));

                    int hit = Interlocked.Increment(ref tokenHits);
                    string json = $$"""{"access_token":"tok-{{hit}}","expires_in":120}""";
                    byte[] payload = Encoding.UTF8.GetBytes(json);
                    string response =
                        $"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {payload.Length}\r\nConnection: close\r\n\r\n";
                    byte[] headerBytes = Encoding.UTF8.GetBytes(response);
                    await stream.WriteAsync(headerBytes, serverCts.Token);
                    await stream.WriteAsync(payload, serverCts.Token);
                }
            }
        });

        try
        {
            var time = new MutableTimeProvider(new DateTimeOffset(2026, 12, 22, 12, 0, 0, TimeSpan.Zero));
            using var pool = new HttpTransportPool();
            using var service = new OAuth2TokenService(pool, time);

            var req = new OAuth2ClientCredentialsRequest(
                $"http://127.0.0.1:{port}/oauth/token",
                "my-client",
                "my-secret",
                "read",
                "https://api.test");

            string t1 = await service.GetAccessTokenAsync(req);
            string t2 = await service.GetAccessTokenAsync(req);
            Assert.Equal("tok-1", t1);
            Assert.Equal("tok-1", t2);
            Assert.Equal(1, tokenHits);
            Assert.Contains("client_id=my-client", lastBody, StringComparison.Ordinal);

            // Advance to 95s elapsed (25s left < 30s buffer) -> must refresh.
            time.Advance(TimeSpan.FromSeconds(95));
            string t3 = await service.GetAccessTokenAsync(req);
            Assert.Equal("tok-2", t3);
            Assert.Equal(2, tokenHits);

            // BasicHeader mode uses Authorization: Basic ...
            var basicReq = req with { ClientId = "basic-client", ClientAuthMode = OAuth2ClientAuthMode.BasicHeader };
            string t4 = await service.GetAccessTokenAsync(basicReq);
            Assert.Equal("tok-3", t4);
            Assert.NotNull(lastAuthHeader);
            Assert.Contains("Basic ", lastAuthHeader, StringComparison.OrdinalIgnoreCase);
        }
        finally
        {
            serverCts.Cancel();
            listener.Stop();
            await serverTask;
        }
    }
}

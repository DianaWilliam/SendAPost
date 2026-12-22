using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Xml.Linq;
using Senda.Core.Domain;
using Senda.Persistence.Repositories;

namespace Senda.Cli.Tests;

public sealed class CliEndToEndTests
{
    [Fact]
    public async Task RunAndLoad_ShouldReturnDeterministicExitCodesAndValidReports()
    {
        string tempDir = Path.Combine(Path.GetTempPath(), $"senda-cli-test-{Guid.NewGuid():N}");
        Directory.CreateDirectory(tempDir);

        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        int port = ((IPEndPoint)listener.LocalEndpoint).Port;

        using var cts = new CancellationTokenSource();
        Task serverTask = Task.Run(async () =>
        {
            while (!cts.Token.IsCancellationRequested)
            {
                TcpClient client;
                try
                {
                    client = await listener.AcceptTcpClientAsync(cts.Token);
                }
                catch (OperationCanceledException)
                {
                    break;
                }

                using (client)
                await using (NetworkStream stream = client.GetStream())
                {
                    byte[] buf = new byte[4096];
                    int read = await stream.ReadAsync(buf, cts.Token);
                    string req = Encoding.UTF8.GetString(buf, 0, read);
                    string statusLine = req.StartsWith("GET /fail", StringComparison.Ordinal)
                        ? "HTTP/1.1 500 Internal Server Error"
                        : "HTTP/1.1 200 OK";
                    byte[] body = Encoding.UTF8.GetBytes("""{"ok":true}""");
                    string header = $"{statusLine}\r\nContent-Type: application/json\r\nContent-Length: {body.Length}\r\nConnection: close\r\n\r\n";
                    await stream.WriteAsync(Encoding.UTF8.GetBytes(header), cts.Token);
                    await stream.WriteAsync(body, cts.Token);
                }
            }
        });

        try
        {
            using var secrets = new SecretStore();
            var repo = new WorkspaceRepository(secretStore: secrets);
            await repo.InitializeAsync(tempDir, "CLI Test WS");

            await repo.SaveRequestAsync(
                tempDir,
                new RequestDefinition
                {
                    Id = "req-ok",
                    Name = "Health OK",
                    Method = "GET",
                    UrlTemplate = "{{baseUrl}}/ok"
                });

            await repo.SaveRequestAsync(
                tempDir,
                new RequestDefinition
                {
                    Id = "req-fail",
                    Name = "Always Fail",
                    Method = "GET",
                    UrlTemplate = "{{baseUrl}}/fail"
                });

            string junitPath = Path.Combine(tempDir, "junit.xml");
            int okCode = await Senda.Cli.Program.Main([
                "run",
                tempDir,
                "--request", "req-ok",
                "--var", $"baseUrl=http://127.0.0.1:{port}",
                "--format", "junit",
                "--output", junitPath
            ]);
            Assert.Equal(0, okCode);
            XDocument doc = XDocument.Load(junitPath);
            Assert.Equal("testsuites", doc.Root?.Name.LocalName);

            string mdPath = Path.Combine(tempDir, "report.md");
            int failCode = await Senda.Cli.Program.Main([
                "run",
                tempDir,
                "--request", "req-fail",
                "--var", $"baseUrl=http://127.0.0.1:{port}",
                "--format", "markdown",
                "--output", mdPath
            ]);
            Assert.Equal(1, failCode);
            string md = await File.ReadAllTextAsync(mdPath);
            Assert.Contains("## Senda Run Report", md, StringComparison.Ordinal);

            int badArgsCode = await Senda.Cli.Program.Main(["run", Path.Combine(tempDir, "does-not-exist")]);
            Assert.Equal(2, badArgsCode);
        }
        finally
        {
            cts.Cancel();
            listener.Stop();
            await serverTask;
            if (Directory.Exists(tempDir))
            {
                Directory.Delete(tempDir, recursive: true);
            }
        }
    }
}

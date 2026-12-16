using System.Net;
using System.Text;
using Senda.Core.Domain;
using Senda.Core.Errors;
using Senda.Core.Http;

namespace Senda.Core.Tests.Http;

public sealed class HttpExecutorTests
{
    [Theory]
    [InlineData(HttpStatusCode.OK)]
    [InlineData(HttpStatusCode.NotFound)]
    [InlineData(HttpStatusCode.InternalServerError)]
    public async Task ExecuteAsync_ShouldTreatAnyHttpStatusAsExecutionSuccess(HttpStatusCode statusCode)
    {
        using var handler = new StubHttpMessageHandler((_, _) =>
            Task.FromResult(new HttpResponseMessage(statusCode)
            {
                Content = new StringContent("{\"ok\":true}", Encoding.UTF8, "application/json")
            }));

        using var pool = new StubTransportPool(handler);
        var executor = new HttpExecutor(pool);

        HttpExecutionResult result = await executor.ExecuteAsync(CreateRequest(), TransportProfile.Default);

        HttpExecutionSuccess success = Assert.IsType<HttpExecutionSuccess>(result);
        Assert.Equal((int)statusCode, success.Response.StatusCode);
        Assert.Equal("{\"ok\":true}", success.Response.DecodeBodyAsText());
        Assert.True(success.Response.Metrics.TotalDuration >= TimeSpan.Zero);
    }

    [Fact]
    public async Task ExecuteAsync_ShouldForwardCustomContentTypeWithoutFormatException()
    {
        string? capturedContentType = null;
        using var handler = new StubHttpMessageHandler((req, _) =>
        {
            capturedContentType = req.Content?.Headers.TryGetValues("Content-Type", out IEnumerable<string>? vals) == true
                ? string.Join(",", vals)
                : null;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.NoContent));
        });

        using var pool = new StubTransportPool(handler);
        var executor = new HttpExecutor(pool);

        var request = new ResolvedHttpRequest
        {
            Method = "POST",
            Url = new Uri("https://example.test/items"),
            Headers = [new KeyValuePair<string, string>("Content-Type", "application/vnd.senda+json")],
            Body = new JsonBody("{}")
        };

        HttpExecutionResult result = await executor.ExecuteAsync(request, TransportProfile.Default);

        Assert.IsType<HttpExecutionSuccess>(result);
        Assert.Equal("application/vnd.senda+json", capturedContentType);
    }

    [Fact]
    public async Task ExecuteAsync_ShouldForwardContentHeadersWhenBodyIsNone()
    {
        string? capturedContentType = null;
        using var handler = new StubHttpMessageHandler((req, _) =>
        {
            capturedContentType = req.Content?.Headers.TryGetValues("Content-Type", out IEnumerable<string>? vals) == true
                ? string.Join(",", vals)
                : null;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK));
        });

        using var pool = new StubTransportPool(handler);
        var executor = new HttpExecutor(pool);

        var request = new ResolvedHttpRequest
        {
            Method = "POST",
            Url = new Uri("https://example.test/empty"),
            Headers = [new KeyValuePair<string, string>("Content-Type", "application/json")],
            Body = HttpRequestBody.None
        };

        HttpExecutionResult result = await executor.ExecuteAsync(request, TransportProfile.Default);

        Assert.IsType<HttpExecutionSuccess>(result);
        Assert.Equal("application/json", capturedContentType);
    }

    [Fact]
    public async Task ExecuteAsync_ShouldDistinguishTimeoutFromUserCancellation()
    {
        using var handler = new StubHttpMessageHandler(async (_, ct) =>
        {
            await Task.Delay(TimeSpan.FromSeconds(5), ct);
            return new HttpResponseMessage(HttpStatusCode.OK);
        });

        using var pool = new StubTransportPool(handler);
        var executor = new HttpExecutor(pool);

        TransportProfile timeoutProfile = TransportProfile.Default with { Timeout = TimeSpan.FromMilliseconds(30) };
        HttpExecutionResult timeoutResult = await executor.ExecuteAsync(CreateRequest(), timeoutProfile);

        HttpExecutionFailure timeoutFailure = Assert.IsType<HttpExecutionFailure>(timeoutResult);
        Assert.Equal(TransportFailureKind.Timeout, timeoutFailure.Failure.Kind);

        using var userCts = new CancellationTokenSource(TimeSpan.FromMilliseconds(30));
        HttpExecutionResult cancelResult = await executor.ExecuteAsync(
            CreateRequest(),
            TransportProfile.Default with { Timeout = TimeSpan.FromSeconds(30) },
            userCts.Token);

        HttpExecutionFailure cancelFailure = Assert.IsType<HttpExecutionFailure>(cancelResult);
        Assert.Equal(TransportFailureKind.Canceled, cancelFailure.Failure.Kind);
    }

    [Theory]
    [InlineData(HttpRequestError.NameResolutionError, TransportFailureKind.DnsError)]
    [InlineData(HttpRequestError.ConnectionError, TransportFailureKind.ConnectionRefused)]
    [InlineData(HttpRequestError.SecureConnectionError, TransportFailureKind.TlsError)]
    public async Task ExecuteAsync_ShouldClassifyHttpRequestExceptions(
        HttpRequestError httpError,
        TransportFailureKind expectedKind)
    {
        using var handler = new StubHttpMessageHandler((_, _) =>
            throw new HttpRequestException(httpError, "Transport failed"));

        using var pool = new StubTransportPool(handler);
        var executor = new HttpExecutor(pool);

        HttpExecutionResult result = await executor.ExecuteAsync(CreateRequest(), TransportProfile.Default);

        HttpExecutionFailure failure = Assert.IsType<HttpExecutionFailure>(result);
        Assert.Equal(expectedKind, failure.Failure.Kind);
    }

    [Fact]
    public async Task ExecuteAsync_ShouldClassifyMidStreamIOExceptionAsNetworkError()
    {
        using var handler = new StubHttpMessageHandler((_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StreamContent(new FailingReadStream())
            }));

        using var pool = new StubTransportPool(handler);
        var executor = new HttpExecutor(pool);

        HttpExecutionResult result = await executor.ExecuteAsync(CreateRequest(), TransportProfile.Default);

        HttpExecutionFailure failure = Assert.IsType<HttpExecutionFailure>(result);
        Assert.Equal(TransportFailureKind.NetworkError, failure.Failure.Kind);
    }

    [Fact]
    public async Task ExecuteAsync_ShouldSendMultipartFileAndReleaseLockOnPartialFailure()
    {
        string tempFile = Path.Combine(Path.GetTempPath(), $"senda-test-{Guid.NewGuid():N}.txt");
        await File.WriteAllTextAsync(tempFile, "payload-content", Encoding.UTF8);

        try
        {
            string? capturedPayload = null;
            using var handler = new StubHttpMessageHandler(async (req, ct) =>
            {
                capturedPayload = await req.Content!.ReadAsStringAsync(ct);
                return new HttpResponseMessage(HttpStatusCode.Created);
            });

            using var pool = new StubTransportPool(handler);
            var executor = new HttpExecutor(pool);

            var validRequest = new ResolvedHttpRequest
            {
                Method = "POST",
                Url = new Uri("https://example.test/upload"),
                Body = new MultipartFormDataBody(
                [
                    new MultipartTextField("meta", "v1"),
                    new MultipartFileField("doc", tempFile, "doc.txt", ContentType: "text/plain")
                ])
            };

            HttpExecutionResult okResult = await executor.ExecuteAsync(validRequest, TransportProfile.Default);
            Assert.IsType<HttpExecutionSuccess>(okResult);
            Assert.Contains("payload-content", capturedPayload);

            string missingFile = Path.Combine(Path.GetTempPath(), $"senda-missing-{Guid.NewGuid():N}.txt");
            var failingRequest = new ResolvedHttpRequest
            {
                Method = "POST",
                Url = new Uri("https://example.test/upload"),
                Body = new MultipartFormDataBody(
                [
                    new MultipartFileField("doc1", tempFile),
                    new MultipartFileField("doc2", missingFile)
                ])
            };

            HttpExecutionResult failResult = await executor.ExecuteAsync(failingRequest, TransportProfile.Default);
            HttpExecutionFailure failure = Assert.IsType<HttpExecutionFailure>(failResult);
            Assert.Equal(TransportFailureKind.InvalidRequest, failure.Failure.Kind);
        }
        finally
        {
            // Garante que o primeiro FileStream nao ficou preso em caso de falha parcial no Windows
            File.Delete(tempFile);
        }
    }

    [Fact]
    public async Task ExecuteAsync_ShouldTruncateBodyWhenExceedingMaxResponseBytes()
    {
        using var handler = new StubHttpMessageHandler((_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new ByteArrayContent(new byte[100])
            }));

        using var pool = new StubTransportPool(handler);
        var executor = new HttpExecutor(pool, maxResponseBytes: 32);

        HttpExecutionResult result = await executor.ExecuteAsync(CreateRequest(), TransportProfile.Default);

        HttpExecutionSuccess success = Assert.IsType<HttpExecutionSuccess>(result);
        Assert.True(success.Response.BodyTruncated);
        Assert.Equal(32, success.Response.Body.Length);
    }

    [Fact]
    public async Task ExecuteAsync_ShouldDecodeLatin1BodyUsingResponseCharset()
    {
        Encoding latin1 = Encoding.Latin1;
        byte[] payload = latin1.GetBytes("ação");

        var response = new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new ByteArrayContent(payload)
        };
        response.Content.Headers.TryAddWithoutValidation("Content-Type", "text/plain; charset=iso-8859-1");

        using var handler = new StubHttpMessageHandler((_, _) => Task.FromResult(response));
        using var pool = new StubTransportPool(handler);
        var executor = new HttpExecutor(pool);

        HttpExecutionResult result = await executor.ExecuteAsync(CreateRequest(), TransportProfile.Default);

        HttpExecutionSuccess success = Assert.IsType<HttpExecutionSuccess>(result);
        Assert.Equal("ação", success.Response.DecodeBodyAsText());
    }

    private static ResolvedHttpRequest CreateRequest() => new()
    {
        Method = "GET",
        Url = new Uri("https://example.test/ping")
    };

    private sealed class FailingReadStream : Stream
    {
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count) => throw new IOException("Connection reset by peer.");
        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
            => ValueTask.FromException<int>(new IOException("Connection reset by peer."));
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }

    private sealed class StubHttpMessageHandler(
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> sendAsync) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken) => sendAsync(request, cancellationToken);
    }

    private sealed class StubTransportPool(HttpMessageHandler handler) : IHttpTransportPool
    {
        private readonly HttpMessageInvoker _invoker = new(handler, disposeHandler: false);

        public HttpInvokerLease RentInvoker(TransportProfile profile) => new(_invoker);
        public void Clear() { }
        public void Dispose() => _invoker.Dispose();
    }
}

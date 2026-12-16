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
        var handler = new StubHttpMessageHandler((_, _) =>
            Task.FromResult(new HttpResponseMessage(statusCode)
            {
                Content = new StringContent("{\"ok\":true}", Encoding.UTF8, "application/json")
            }));

        using var pool = new StubTransportPool(handler);
        var executor = new HttpExecutor(pool);

        HttpExecutionResult result = await executor.ExecuteAsync(CreateRequest(), TransportProfile.Default);

        var success = Assert.IsType<HttpExecutionSuccess>(result);
        Assert.Equal((int)statusCode, success.Response.StatusCode);
        Assert.Equal("{\"ok\":true}", success.Response.DecodeBodyAsText());
        Assert.True(success.Response.Metrics.TotalDuration >= TimeSpan.Zero);
    }

    [Fact]
    public async Task ExecuteAsync_ShouldForwardCustomContentTypeWithoutFormatException()
    {
        string? capturedContentType = null;
        var handler = new StubHttpMessageHandler((req, _) =>
        {
            capturedContentType = req.Content?.Headers.TryGetValues("Content-Type", out var vals) == true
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
    public async Task ExecuteAsync_ShouldDistinguishTimeoutFromUserCancellation()
    {
        var handler = new StubHttpMessageHandler(async (_, ct) =>
        {
            await Task.Delay(TimeSpan.FromSeconds(5), ct);
            return new HttpResponseMessage(HttpStatusCode.OK);
        });

        using var pool = new StubTransportPool(handler);
        var executor = new HttpExecutor(pool);

        var timeoutProfile = TransportProfile.Default with { Timeout = TimeSpan.FromMilliseconds(30) };
        HttpExecutionResult timeoutResult = await executor.ExecuteAsync(CreateRequest(), timeoutProfile);

        var timeoutFailure = Assert.IsType<HttpExecutionFailure>(timeoutResult);
        Assert.Equal(TransportFailureKind.Timeout, timeoutFailure.Failure.Kind);

        using var userCts = new CancellationTokenSource(TimeSpan.FromMilliseconds(30));
        HttpExecutionResult cancelResult = await executor.ExecuteAsync(
            CreateRequest(),
            TransportProfile.Default with { Timeout = TimeSpan.FromSeconds(30) },
            userCts.Token);

        var cancelFailure = Assert.IsType<HttpExecutionFailure>(cancelResult);
        Assert.Equal(TransportFailureKind.Canceled, cancelFailure.Failure.Kind);
    }

    [Fact]
    public async Task ExecuteAsync_ShouldTruncateBodyWhenExceedingMaxResponseBytes()
    {
        var handler = new StubHttpMessageHandler((_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new ByteArrayContent(new byte[100])
            }));

        using var pool = new StubTransportPool(handler);
        var executor = new HttpExecutor(pool, maxResponseBytes: 32);

        HttpExecutionResult result = await executor.ExecuteAsync(CreateRequest(), TransportProfile.Default);

        var success = Assert.IsType<HttpExecutionSuccess>(result);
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

        var handler = new StubHttpMessageHandler((_, _) => Task.FromResult(response));
        using var pool = new StubTransportPool(handler);
        var executor = new HttpExecutor(pool);

        HttpExecutionResult result = await executor.ExecuteAsync(CreateRequest(), TransportProfile.Default);

        var success = Assert.IsType<HttpExecutionSuccess>(result);
        Assert.Equal("ação", success.Response.DecodeBodyAsText());
    }

    private static ResolvedHttpRequest CreateRequest() => new()
    {
        Method = "GET",
        Url = new Uri("https://example.test/ping")
    };

    private sealed class StubHttpMessageHandler(
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> sendAsync) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken) => sendAsync(request, cancellationToken);
    }

    private sealed class StubTransportPool(HttpMessageHandler handler) : IHttpTransportPool
    {
        private readonly HttpMessageInvoker _invoker = new(handler, disposeHandler: true);

        public HttpMessageInvoker RentInvoker(TransportProfile profile) => _invoker;
        public void Clear() { }
        public void Dispose() => _invoker.Dispose();
    }
}
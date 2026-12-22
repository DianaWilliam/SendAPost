using System.Net;
using System.Text;
using Senda.Core.Domain;
using Senda.Core.Http;

namespace Senda.Core.Tests;

public sealed class HttpResponseAndExecutorPerformanceTests
{
    [Fact]
    public void DecodeBodyAsText_ShouldCacheDecodedStringReferenceAcrossCalls()
    {
        byte[] bytes = Encoding.UTF8.GetBytes("{\"message\":\"hello cache\"}");
        HttpResponseSnapshot snapshot = CreateSnapshot(bytes, charset: "utf-8");

        string first = snapshot.DecodeBodyAsText();
        string second = snapshot.DecodeBodyAsText();

        Assert.Equal("{\"message\":\"hello cache\"}", first);
        Assert.Same(first, second);
    }

    [Fact]
    public void DecodeBodyAsText_ShouldRecomputeWhenBodyOrCharsetChangesViaWith()
    {
        byte[] utf8Bytes = Encoding.UTF8.GetBytes("café");
        HttpResponseSnapshot original = CreateSnapshot(utf8Bytes, charset: "utf-8");
        string decodedOriginal = original.DecodeBodyAsText();

        HttpResponseSnapshot withNewBody = original with
        {
            Body = Encoding.UTF8.GetBytes("other payload")
        };
        string decodedNewBody = withNewBody.DecodeBodyAsText();

        Assert.Equal("café", decodedOriginal);
        Assert.Equal("other payload", decodedNewBody);
        Assert.NotSame(decodedOriginal, decodedNewBody);

        byte[] latin1Bytes = Encoding.Latin1.GetBytes("café");
        HttpResponseSnapshot latin1Snapshot = CreateSnapshot(latin1Bytes, charset: "iso-8859-1");
        string decodedLatin1 = latin1Snapshot.DecodeBodyAsText();

        HttpResponseSnapshot withUtf8Charset = latin1Snapshot with { Charset = "utf-8" };
        string decodedAsUtf8 = withUtf8Charset.DecodeBodyAsText();

        Assert.Equal("café", decodedLatin1);
        Assert.NotEqual(decodedLatin1, decodedAsUtf8);
    }

    [Fact]
    public void DecodeBodyAsText_ShouldPreserveRecordEqualityAndHashCode()
    {
        byte[] bytes = Encoding.UTF8.GetBytes("{\"id\":42}");
        var metrics = new ResponseMetrics(
            DateTimeOffset.UnixEpoch,
            TimeSpan.FromMilliseconds(10),
            TimeSpan.FromMilliseconds(20),
            bytes.LongLength,
            0);

        var a = new HttpResponseSnapshot
        {
            StatusCode = 200,
            ReasonPhrase = "OK",
            HttpVersion = HttpVersion.Version11,
            Body = bytes,
            Charset = "utf-8",
            Metrics = metrics
        };

        var b = new HttpResponseSnapshot
        {
            StatusCode = 200,
            ReasonPhrase = "OK",
            HttpVersion = HttpVersion.Version11,
            Body = bytes,
            Charset = "utf-8",
            Metrics = metrics
        };

        // Popula o cache apenas em 'a'
        _ = a.DecodeBodyAsText();

        Assert.Equal(a, b);
        Assert.Equal(a.GetHashCode(), b.GetHashCode());
    }

    [Fact]
    public async Task ExecuteAsync_ShouldReadExactBodyWithKnownContentLength()
    {
        byte[] payload = Encoding.UTF8.GetBytes(new string('A', 200_000));
        using var handler = new StubHandler((_, _) =>
        {
            var content = new ByteArrayContent(payload);
            content.Headers.ContentLength = payload.LongLength;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = content });
        });
        using var pool = new StubPool(handler);
        var executor = new HttpExecutor(pool, maxResponseBytes: 1_000_000);

        HttpExecutionResult result = await executor.ExecuteAsync(CreateRequest(), TransportProfile.Default);

        HttpExecutionSuccess success = Assert.IsType<HttpExecutionSuccess>(result);
        Assert.False(success.Response.BodyTruncated);
        Assert.Equal(payload.Length, success.Response.Body.Length);
        Assert.Equal(payload, success.Response.Body.ToArray());
    }

    [Fact]
    public async Task ExecuteAsync_ShouldReadChunkedBodyWithoutContentLength()
    {
        byte[] chunk1 = Encoding.UTF8.GetBytes("hello-");
        byte[] chunk2 = Encoding.UTF8.GetBytes(new string('B', 90_000));
        byte[] expected = [.. chunk1, .. chunk2];

        using var handler = new StubHandler((_, _) =>
        {
            var content = new StreamContent(new UnknownLengthStream(expected));
            content.Headers.ContentLength = null;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = content });
        });
        using var pool = new StubPool(handler);
        var executor = new HttpExecutor(pool, maxResponseBytes: 1_000_000);

        HttpExecutionResult result = await executor.ExecuteAsync(CreateRequest(), TransportProfile.Default);

        HttpExecutionSuccess success = Assert.IsType<HttpExecutionSuccess>(result);
        Assert.False(success.Response.BodyTruncated);
        Assert.Equal(expected.Length, success.Response.Body.Length);
        Assert.Equal(expected, success.Response.Body.ToArray());
    }

    [Fact]
    public async Task ExecuteAsync_ShouldTruncateBodyAtMaxResponseBytes()
    {
        const int maxBytes = 1024;
        byte[] payload = Encoding.UTF8.GetBytes(new string('X', maxBytes + 500));

        using var handler = new StubHandler((_, _) =>
        {
            var content = new ByteArrayContent(payload);
            content.Headers.ContentLength = payload.LongLength;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = content });
        });
        using var pool = new StubPool(handler);
        var executor = new HttpExecutor(pool, maxResponseBytes: maxBytes);

        HttpExecutionResult result = await executor.ExecuteAsync(CreateRequest(), TransportProfile.Default);

        HttpExecutionSuccess success = Assert.IsType<HttpExecutionSuccess>(result);
        Assert.True(success.Response.BodyTruncated);
        Assert.Equal(maxBytes, success.Response.Body.Length);
        Assert.Equal(payload.AsSpan(0, maxBytes).ToArray(), success.Response.Body.ToArray());
    }

    private static HttpResponseSnapshot CreateSnapshot(byte[] body, string? charset)
    {
        return new HttpResponseSnapshot
        {
            StatusCode = 200,
            ReasonPhrase = "OK",
            HttpVersion = HttpVersion.Version11,
            Body = body,
            Charset = charset,
            Metrics = new ResponseMetrics(
                DateTimeOffset.UnixEpoch,
                TimeSpan.FromMilliseconds(5),
                TimeSpan.FromMilliseconds(15),
                body.LongLength,
                0)
        };
    }

    private static ResolvedHttpRequest CreateRequest() => new()
    {
        Method = "GET",
        Url = new Uri("https://example.test/perf"),
        Headers = [],
        Body = new NoneBody()
    };

    private sealed class StubHandler(
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> handler) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
            => handler(request, cancellationToken);
    }

    private sealed class StubPool(HttpMessageHandler handler) : IHttpTransportPool
    {
        private readonly HttpMessageInvoker _invoker = new(handler, disposeHandler: false);

        public HttpInvokerLease RentInvoker(TransportProfile profile)
            => new(_invoker, () => { });

        public void Clear()
        {
        }

        public void Dispose() => _invoker.Dispose();
    }

    private sealed class UnknownLengthStream(byte[] data) : Stream
    {
        private int _position;

        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position
        {
            get => throw new NotSupportedException();
            set => throw new NotSupportedException();
        }

        public override int Read(byte[] buffer, int offset, int count)
        {
            int remaining = data.Length - _position;
            if (remaining <= 0)
            {
                return 0;
            }

            int toCopy = Math.Min(Math.Min(count, remaining), 4096);
            Array.Copy(data, _position, buffer, offset, toCopy);
            _position += toCopy;
            return toCopy;
        }

        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
        {
            int remaining = data.Length - _position;
            if (remaining <= 0)
            {
                return ValueTask.FromResult(0);
            }

            int toCopy = Math.Min(Math.Min(buffer.Length, remaining), 4096);
            data.AsMemory(_position, toCopy).CopyTo(buffer);
            _position += toCopy;
            return ValueTask.FromResult(toCopy);
        }

        public override void Flush()
        {
        }

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}

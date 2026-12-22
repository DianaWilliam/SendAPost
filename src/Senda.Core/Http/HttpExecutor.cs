using System.Diagnostics;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Text;
using Senda.Core.Domain;
using Senda.Core.Errors;

namespace Senda.Core.Http;

public sealed record HttpExecutionOptions(bool DiscardResponseBody = false)
{
    public static HttpExecutionOptions Default { get; } = new();
}

public interface IHttpExecutor
{
    Task<HttpExecutionResult> ExecuteAsync(
        ResolvedHttpRequest request,
        TransportProfile profile,
        CancellationToken cancellationToken = default);

    Task<HttpExecutionResult> ExecuteAsync(
        ResolvedHttpRequest request,
        TransportProfile profile,
        HttpExecutionOptions options,
        CancellationToken cancellationToken = default)
        => ExecuteAsync(request, profile, cancellationToken);
}

public sealed class HttpExecutor : IHttpExecutor
{
    private const long DefaultMaxResponseBytes = 50 * 1024 * 1024; // 50 MB
    private const int ReadBufferSize = 81_920;

    private readonly IHttpTransportPool _transportPool;
    private readonly long _maxResponseBytes;

    public HttpExecutor(
        IHttpTransportPool transportPool,
        long maxResponseBytes = DefaultMaxResponseBytes)
    {
        ArgumentNullException.ThrowIfNull(transportPool);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxResponseBytes, 1);

        _transportPool = transportPool;
        _maxResponseBytes = maxResponseBytes;
    }

    public Task<HttpExecutionResult> ExecuteAsync(
        ResolvedHttpRequest request,
        TransportProfile profile,
        CancellationToken cancellationToken = default)
        => ExecuteAsync(request, profile, HttpExecutionOptions.Default, cancellationToken);

    public async Task<HttpExecutionResult> ExecuteAsync(
        ResolvedHttpRequest request,
        TransportProfile profile,
        HttpExecutionOptions options,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(profile);
        ArgumentNullException.ThrowIfNull(options);

        DateTimeOffset startedAtUtc = DateTimeOffset.UtcNow;
        long startTimestamp = Stopwatch.GetTimestamp();

        HttpRequestMessage httpRequest;
        try
        {
            httpRequest = BuildHttpRequest(request);
        }
        catch (Exception ex) when (ex is ArgumentException or UriFormatException or IOException or UnauthorizedAccessException)
        {
            return Failure(TransportFailureKind.InvalidRequest, ex.Message, ex.InnerException?.Message, startedAtUtc, startTimestamp);
        }
        catch (Exception ex)
        {
            return Failure(TransportFailureKind.Unknown, ex.Message, ex.InnerException?.Message, startedAtUtc, startTimestamp);
        }

        using CancellationTokenSource timeoutCts = CreateTimeoutCts(profile.Timeout, cancellationToken);

        try
        {
            using (httpRequest)
            using (HttpInvokerLease lease = _transportPool.RentInvoker(profile))
            {
                using HttpResponseMessage response = await lease.Invoker
                    .SendAsync(httpRequest, timeoutCts.Token)
                    .ConfigureAwait(false);

                TimeSpan ttfb = Stopwatch.GetElapsedTime(startTimestamp);

                (List<KeyValuePair<string, string>> headers, long headersSizeBytes) = ExtractHeaders(response);
                ReadOnlyMemory<byte> body;
                long bodySizeBytes;
                bool bodyTruncated;

                if (options.DiscardResponseBody)
                {
                    (bodySizeBytes, bodyTruncated) = await DrainBodyWithoutRetainingAsync(response.Content, timeoutCts.Token)
                        .ConfigureAwait(false);
                    body = ReadOnlyMemory<byte>.Empty;
                }
                else
                {
                    (byte[] bodyBytes, bodyTruncated) = await ReadBodyWithLimitAsync(response.Content, timeoutCts.Token)
                        .ConfigureAwait(false);
                    body = bodyBytes;
                    bodySizeBytes = bodyBytes.LongLength;
                }

                TimeSpan totalDuration = Stopwatch.GetElapsedTime(startTimestamp);
                MediaTypeHeaderValue? contentTypeHeader = response.Content.Headers.ContentType;

                var snapshot = new HttpResponseSnapshot
                {
                    StatusCode = (int)response.StatusCode,
                    ReasonPhrase = response.ReasonPhrase ?? string.Empty,
                    HttpVersion = response.Version,
                    Headers = headers,
                    Body = body,
                    ContentType = contentTypeHeader?.ToString(),
                    MediaType = contentTypeHeader?.MediaType,
                    Charset = contentTypeHeader?.CharSet,
                    BodyTruncated = bodyTruncated,
                    Metrics = new ResponseMetrics(
                        startedAtUtc,
                        ttfb,
                        totalDuration,
                        bodySizeBytes,
                        headersSizeBytes)
                };

                return new HttpExecutionSuccess(snapshot);
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            return Failure(TransportFailureKind.Canceled, "Request canceled by user.", null, startedAtUtc, startTimestamp);
        }
        catch (OperationCanceledException)
        {
            return Failure(TransportFailureKind.Timeout, $"Timeout of {profile.Timeout.TotalSeconds:0.##}s exceeded.", null, startedAtUtc, startTimestamp);
        }
        catch (HttpRequestException ex)
        {
            TransportFailureKind kind = ClassifyHttpException(ex);
            return Failure(kind, ex.Message, ex.InnerException?.Message, startedAtUtc, startTimestamp);
        }
        catch (IOException ex)
        {
            return Failure(TransportFailureKind.NetworkError, ex.Message, ex.InnerException?.Message, startedAtUtc, startTimestamp);
        }
        catch (Exception ex)
        {
            return Failure(TransportFailureKind.Unknown, ex.Message, ex.InnerException?.Message, startedAtUtc, startTimestamp);
        }
    }

    private static CancellationTokenSource CreateTimeoutCts(TimeSpan timeout, CancellationToken externalToken)
    {
        var cts = CancellationTokenSource.CreateLinkedTokenSource(externalToken);
        if (timeout > TimeSpan.Zero && timeout != Timeout.InfiniteTimeSpan)
        {
            cts.CancelAfter(timeout);
        }

        return cts;
    }

    private static HttpRequestMessage BuildHttpRequest(ResolvedHttpRequest request)
    {
        var httpRequest = new HttpRequestMessage(new HttpMethod(request.Method), request.Url)
        {
            Content = BuildHttpContent(request.Body)
        };

        try
        {
            bool defaultContentTypeCleared = false;

            foreach (var (name, value) in request.Headers)
            {
                if (httpRequest.Headers.TryAddWithoutValidation(name, value))
                {
                    continue;
                }

                httpRequest.Content ??= new ByteArrayContent([]);

                if (name.Equals("Content-Type", StringComparison.OrdinalIgnoreCase) && !defaultContentTypeCleared)
                {
                    httpRequest.Content.Headers.Remove("Content-Type");
                    defaultContentTypeCleared = true;
                }

                httpRequest.Content.Headers.TryAddWithoutValidation(name, value);
            }

            return httpRequest;
        }
        catch
        {
            httpRequest.Dispose();
            throw;
        }
    }

    private static HttpContent? BuildHttpContent(HttpRequestBody body)
    {
        switch (body)
        {
            case NoneBody:
                return null;

            case RawTextBody raw:
                {
                    var content = new StringContent(raw.Content, Encoding.UTF8);
                    content.Headers.Remove("Content-Type");
                    content.Headers.TryAddWithoutValidation("Content-Type", raw.ContentType);
                    return content;
                }

            case JsonBody json:
                return new StringContent(json.Content, Encoding.UTF8, "application/json");

            case FormUrlEncodedBody form:
                return new FormUrlEncodedContent(
                    form.Fields.Select(f => new KeyValuePair<string, string>(f.Key, f.Value)));

            case MultipartFormDataBody multipart:
                {
                    var content = new MultipartFormDataContent();
                    try
                    {
                        foreach (MultipartField field in multipart.Fields)
                        {
                            switch (field)
                            {
                                case MultipartTextField text:
                                    {
                                        var part = new StringContent(text.Value, Encoding.UTF8);
                                        try
                                        {
                                            ApplyPartContentType(part, text.ContentType);
                                            content.Add(part, text.Name);
                                        }
                                        catch
                                        {
                                            part.Dispose();
                                            throw;
                                        }
                                        break;
                                    }
                                case MultipartFileField file:
                                    {
                                        Stream fileStream = File.OpenRead(file.FilePath);
                                        StreamContent? part = null;
                                        try
                                        {
                                            part = new StreamContent(fileStream);
                                            ApplyPartContentType(part, file.ContentType);
                                            string fileName = file.FileName ?? Path.GetFileName(file.FilePath);
                                            content.Add(part, file.Name, fileName);
                                        }
                                        catch
                                        {
                                            if (part is not null)
                                            {
                                                part.Dispose();
                                            }
                                            else
                                            {
                                                fileStream.Dispose();
                                            }

                                            throw;
                                        }
                                        break;
                                    }
                            }
                        }

                        return content;
                    }
                    catch
                    {
                        content.Dispose();
                        throw;
                    }
                }

            default:
                return null;
        }
    }

    private static void ApplyPartContentType(HttpContent part, string? contentType)
    {
        if (!string.IsNullOrWhiteSpace(contentType))
        {
            part.Headers.Remove("Content-Type");
            part.Headers.TryAddWithoutValidation("Content-Type", contentType);
        }
    }

    private static (List<KeyValuePair<string, string>> Headers, long SizeBytes) ExtractHeaders(HttpResponseMessage response)
    {
        var list = new List<KeyValuePair<string, string>>();
        long size = 0;

        foreach (var header in response.Headers)
        {
            foreach (string value in header.Value)
            {
                list.Add(new KeyValuePair<string, string>(header.Key, value));
                size += header.Key.Length + value.Length + 4; // ": " + "\r\n"
            }
        }

        foreach (var header in response.Content.Headers)
        {
            foreach (string value in header.Value)
            {
                list.Add(new KeyValuePair<string, string>(header.Key, value));
                size += header.Key.Length + value.Length + 4;
            }
        }

        return (list, size);
    }

    private async Task<(byte[] Bytes, bool Truncated)> ReadBodyWithLimitAsync(
        HttpContent content,
        CancellationToken cancellationToken)
    {
        await using Stream stream = await content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false);
        long? contentLength = content.Headers.ContentLength;
        int initialCapacity = contentLength is > 0
            ? (int)Math.Min(contentLength.Value, _maxResponseBytes)
            : 0;
        using var memory = initialCapacity > 0 ? new MemoryStream(initialCapacity) : new MemoryStream();
        byte[] buffer = System.Buffers.ArrayPool<byte>.Shared.Rent(ReadBufferSize);
        long totalRead = 0;
        bool truncated = false;

        try
        {
            while (true)
            {
                int maxToRead = (int)Math.Min(buffer.Length, _maxResponseBytes - totalRead);
                if (maxToRead <= 0)
                {
                    // Tenta ler 1 byte extra apenas para confirmar se a resposta excede o limite
                    int probe = await stream.ReadAsync(buffer.AsMemory(0, 1), cancellationToken).ConfigureAwait(false);
                    truncated = probe > 0;
                    break;
                }

                int bytesRead = await stream.ReadAsync(buffer.AsMemory(0, maxToRead), cancellationToken).ConfigureAwait(false);
                if (bytesRead == 0)
                {
                    break;
                }

                memory.Write(buffer, 0, bytesRead);
                totalRead += bytesRead;
            }

            byte[] result = memory.TryGetBuffer(out ArraySegment<byte> seg) &&
                            seg.Offset == 0 &&
                            seg.Array is not null &&
                            seg.Count == seg.Array.Length
                ? seg.Array
                : memory.ToArray();

            return (result, truncated);
        }
        finally
        {
            System.Buffers.ArrayPool<byte>.Shared.Return(buffer);
        }
    }

    private async Task<(long BytesRead, bool Truncated)> DrainBodyWithoutRetainingAsync(
        HttpContent content,
        CancellationToken cancellationToken)
    {
        await using Stream stream = await content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false);
        byte[] buffer = System.Buffers.ArrayPool<byte>.Shared.Rent(ReadBufferSize);
        long totalRead = 0;
        bool truncated = false;

        try
        {
            while (true)
            {
                int maxToRead = (int)Math.Min(buffer.Length, _maxResponseBytes - totalRead);
                if (maxToRead <= 0)
                {
                    int probe = await stream.ReadAsync(buffer.AsMemory(0, 1), cancellationToken).ConfigureAwait(false);
                    truncated = probe > 0;
                    break;
                }

                int bytesRead = await stream.ReadAsync(buffer.AsMemory(0, maxToRead), cancellationToken).ConfigureAwait(false);
                if (bytesRead == 0)
                {
                    break;
                }

                totalRead += bytesRead;
            }

            return (totalRead, truncated);
        }
        finally
        {
            System.Buffers.ArrayPool<byte>.Shared.Return(buffer);
        }
    }

    private static TransportFailureKind ClassifyHttpException(HttpRequestException ex)
    {
        return ex.HttpRequestError switch
        {
            HttpRequestError.NameResolutionError => TransportFailureKind.DnsError,
            HttpRequestError.ConnectionError => TransportFailureKind.ConnectionRefused,
            HttpRequestError.SecureConnectionError => TransportFailureKind.TlsError,
            _ when ex.InnerException is AuthenticationException => TransportFailureKind.TlsError,
            _ when ex.InnerException is SocketException { SocketErrorCode: SocketError.HostNotFound } => TransportFailureKind.DnsError,
            _ when ex.InnerException is SocketException { SocketErrorCode: SocketError.ConnectionRefused } => TransportFailureKind.ConnectionRefused,
            _ when ex.InnerException is IOException => TransportFailureKind.NetworkError,
            _ => TransportFailureKind.Unknown
        };
    }

    private static HttpExecutionFailure Failure(
        TransportFailureKind kind,
        string message,
        string? detail,
        DateTimeOffset startedAtUtc,
        long startTimestamp)
    {
        return new HttpExecutionFailure(
            new TransportFailure(kind, message, detail),
            startedAtUtc,
            Stopwatch.GetElapsedTime(startTimestamp));
    }
}

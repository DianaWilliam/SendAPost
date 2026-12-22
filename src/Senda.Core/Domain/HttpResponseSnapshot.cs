using System.Runtime.CompilerServices;
using System.Text;

namespace Senda.Core.Domain;

public sealed record ResponseMetrics(
    DateTimeOffset StartedAtUtc,
    TimeSpan TimeToFirstByte,
    TimeSpan TotalDuration,
    long BodySizeBytes,
    long HeadersSizeBytes);

public sealed record HttpResponseSnapshot
{
    private static readonly ConditionalWeakTable<HttpResponseSnapshot, Lazy<string>> DecodedTextCache = [];

    public required int StatusCode { get; init; }
    public required string ReasonPhrase { get; init; }
    public required Version HttpVersion { get; init; }
    public IReadOnlyList<KeyValuePair<string, string>> Headers { get; init; } = [];
    public ReadOnlyMemory<byte> Body { get; init; } = ReadOnlyMemory<byte>.Empty;
    public string? ContentType { get; init; }
    public string? MediaType { get; init; }
    public string? Charset { get; init; }
    public bool BodyTruncated { get; init; }
    public required ResponseMetrics Metrics { get; init; }

    public string DecodeBodyAsText()
    {
        if (Body.IsEmpty)
        {
            return string.Empty;
        }

        return DecodedTextCache
            .GetValue(
                this,
                static snapshot => new Lazy<string>(
                    snapshot.DecodeBodyCore,
                    LazyThreadSafetyMode.ExecutionAndPublication))
            .Value;
    }

    private string DecodeBodyCore()
    {
        Encoding encoding = ResolveEncoding(Charset);
        return encoding.GetString(Body.Span);
    }

    private static Encoding ResolveEncoding(string? charset)
    {
        if (string.IsNullOrWhiteSpace(charset))
        {
            return Encoding.UTF8;
        }

        try
        {
            return Encoding.GetEncoding(charset.Trim().Trim('"'));
        }
        catch (ArgumentException)
        {
            return Encoding.UTF8;
        }
    }
}

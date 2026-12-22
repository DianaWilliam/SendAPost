using Senda.Application.Execution;
using Senda.Core.Domain;

namespace Senda.Application.Tests.Execution;

public sealed class HttpHistoryRedactorTests
{
    [Fact]
    public void RedactHeaders_ShouldMaskSensitiveLiteralHeadersCaseInsensitively()
    {
        var headers = new List<KeyValuePair<string, string>>
        {
            new("Authorization", "Bearer real-jwt-token"),
            new("proxy-authorization", "Basic abc"),
            new("Cookie", "session=xyz"),
            new("Set-Cookie", "sid=123"),
            new("X-Api-Key", "raw-api-key"),
            new("Accept", "application/json")
        };

        IReadOnlyList<KeyValuePair<string, string>> redacted = HttpHistoryRedactor.RedactHeaders(headers);

        Assert.Equal("***", redacted[0].Value);
        Assert.Equal("***", redacted[1].Value);
        Assert.Equal("***", redacted[2].Value);
        Assert.Equal("***", redacted[3].Value);
        Assert.Equal("***", redacted[4].Value);
        Assert.Equal("application/json", redacted[5].Value);
    }

    [Fact]
    public void TruncatePreview_ShouldRespectMaxLength()
    {
        string huge = new('a', 10_000);
        string? truncated = HttpHistoryRedactor.TruncatePreview(huge, HttpHistoryRedactor.MaxRequestBodyPreviewChars);
        Assert.NotNull(truncated);
        Assert.Equal(HttpHistoryRedactor.MaxRequestBodyPreviewChars, truncated!.Length);
    }
}

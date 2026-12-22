using Senda.Core.Domain;

namespace Senda.Application.Execution;

public static class HttpHistoryRedactor
{
    public const int MaxRequestBodyPreviewChars = 4 * 1024;
    public const int MaxResponseBodyPreviewChars = 8 * 1024;
    public const string MaskValue = "***";

    private static readonly HashSet<string> SensitiveHeaderNames = new(StringComparer.OrdinalIgnoreCase)
    {
        "Authorization",
        "Proxy-Authorization",
        "Cookie",
        "Set-Cookie",
        "X-Api-Key"
    };

    public static IReadOnlyList<KeyValuePair<string, string>> RedactHeaders(
        IReadOnlyList<KeyValuePair<string, string>> headers)
    {
        if (headers.Count == 0)
        {
            return [];
        }

        var result = new List<KeyValuePair<string, string>>(headers.Count);
        foreach (var (key, value) in headers)
        {
            if (SensitiveHeaderNames.Contains(key))
            {
                result.Add(new KeyValuePair<string, string>(key, MaskValue));
            }
            else
            {
                result.Add(new KeyValuePair<string, string>(key, value));
            }
        }

        return result;
    }

    public static string? TruncatePreview(string? text, int maxChars)
    {
        if (string.IsNullOrEmpty(text))
        {
            return null;
        }

        return text.Length <= maxChars ? text : text[..maxChars];
    }

    public static string? FormatRequestBodyPreview(HttpRequestBody body)
    {
        return body switch
        {
            NoneBody => null,
            JsonBody json => TruncatePreview(json.Content, MaxRequestBodyPreviewChars),
            RawTextBody raw => TruncatePreview(raw.Content, MaxRequestBodyPreviewChars),
            FormUrlEncodedBody form => TruncatePreview(
                string.Join('&', form.Fields.Select(f => $"{f.Key}={f.Value}")),
                MaxRequestBodyPreviewChars),
            MultipartFormDataBody multipart => TruncatePreview(
                string.Join(", ", multipart.Fields.Select(f => f.Name)),
                MaxRequestBodyPreviewChars),
            _ => null
        };
    }
}

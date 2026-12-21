using System.Globalization;
using System.Text;
using System.Text.Json;
using Senda.Core.Domain;

namespace Senda.Core.Curl;

public interface ICurlImporter
{
    CurlImportResult Import(string curlCommand);
}

public sealed class CurlImporter : ICurlImporter
{
    private static readonly JsonSerializerOptions IndentedJsonOptions = new()
    {
        WriteIndented = true
    };

    public CurlImportResult Import(string curlCommand)
    {
        if (string.IsNullOrWhiteSpace(curlCommand))
        {
            return new CurlImportResult(false, null, [], "cURL command cannot be empty.");
        }

        List<string> tokens = Tokenize(curlCommand);
        if (tokens.Count == 0)
        {
            return new CurlImportResult(false, null, [], "cURL command cannot be empty.");
        }

        int startIndex = 0;
        if (string.Equals(tokens[0], "$", StringComparison.Ordinal) && tokens.Count > 1)
        {
            startIndex = 1;
        }

        if (IsCurlExecutable(tokens[startIndex]))
        {
            startIndex++;
        }

        if (startIndex >= tokens.Count)
        {
            return new CurlImportResult(false, null, [], "cURL command is missing a URL.");
        }

        string? explicitMethod = null;
        string? rawUrl = null;
        bool useGet = false;
        bool hasDataUrlEncode = false;
        bool hasTransportFlag = false;
        bool verifySsl = true;
        bool followRedirects = false;
        TimeSpan timeout = TransportProfile.Default.Timeout;

        var headers = new List<KeyValueEntry>();
        var dataEntries = new List<DataPayload>();
        var formFields = new List<MultipartField>();
        var warnings = new List<string>();

        for (int i = startIndex; i < tokens.Count; i++)
        {
            string token = tokens[i];

            if (token == "--")
            {
                if (i + 1 < tokens.Count && rawUrl is null)
                {
                    rawUrl = tokens[i + 1];
                }
                break;
            }

            if (TryMatchOptionValue(tokens, ref i, "-X", "--request", out string? methodVal))
            {
                if (!string.IsNullOrWhiteSpace(methodVal))
                {
                    explicitMethod = methodVal.Trim().ToUpperInvariant();
                }
                continue;
            }

            if (TryMatchOptionValue(tokens, ref i, null, "--url", out string? urlVal))
            {
                if (!string.IsNullOrWhiteSpace(urlVal))
                {
                    rawUrl = urlVal.Trim();
                }
                continue;
            }

            if (TryMatchOptionValue(tokens, ref i, "-H", "--header", out string? headerVal))
            {
                if (headerVal is not null)
                {
                    ParseHeader(headerVal, headers, warnings);
                }
                continue;
            }

            if (TryMatchOptionValue(tokens, ref i, "-d", "--data", out string? dataVal) ||
                TryMatchOptionValue(tokens, ref i, null, "--data-ascii", out dataVal) ||
                TryMatchOptionValue(tokens, ref i, null, "--data-raw", out dataVal) ||
                TryMatchOptionValue(tokens, ref i, null, "--data-binary", out dataVal))
            {
                if (dataVal is not null)
                {
                    bool isRaw = string.Equals(token, "--data-raw", StringComparison.Ordinal) ||
                                 token.StartsWith("--data-raw=", StringComparison.Ordinal);
                    if (!isRaw && dataVal.StartsWith('@') && dataVal.Length > 1)
                    {
                        warnings.Add($"Data file reference '{dataVal}' was imported as literal text.");
                    }

                    dataEntries.Add(new DataPayload(dataVal, IsUrlEncoded: false));
                }
                continue;
            }

            if (TryMatchOptionValue(tokens, ref i, null, "--data-urlencode", out string? encodedVal))
            {
                if (encodedVal is not null)
                {
                    hasDataUrlEncode = true;
                    dataEntries.Add(new DataPayload(encodedVal, IsUrlEncoded: true));
                }
                continue;
            }

            if (TryMatchOptionValue(tokens, ref i, "-F", "--form", out string? formVal))
            {
                if (formVal is not null)
                {
                    ParseFormField(formVal, allowFile: true, formFields, warnings);
                }
                continue;
            }

            if (TryMatchOptionValue(tokens, ref i, null, "--form-string", out string? formStringVal))
            {
                if (formStringVal is not null)
                {
                    ParseFormField(formStringVal, allowFile: false, formFields, warnings);
                }
                continue;
            }

            if (TryMatchOptionValue(tokens, ref i, "-u", "--user", out string? userVal))
            {
                if (!string.IsNullOrEmpty(userVal))
                {
                    string encoded = Convert.ToBase64String(Encoding.UTF8.GetBytes(userVal));
                    headers.Add(new KeyValueEntry("Authorization", $"Basic {encoded}"));
                }
                continue;
            }

            if (TryMatchOptionValue(tokens, ref i, "-b", "--cookie", out string? cookieVal))
            {
                if (!string.IsNullOrWhiteSpace(cookieVal))
                {
                    if (!cookieVal.Contains('=', StringComparison.Ordinal))
                    {
                        warnings.Add($"Cookie jar file reference '{cookieVal}' was ignored.");
                    }
                    else
                    {
                        headers.Add(new KeyValueEntry("Cookie", cookieVal.Trim()));
                    }
                }
                continue;
            }

            if (TryMatchOptionValue(tokens, ref i, "-A", "--user-agent", out string? userAgentVal))
            {
                if (userAgentVal is not null)
                {
                    headers.Add(new KeyValueEntry("User-Agent", userAgentVal));
                }
                continue;
            }

            if (TryMatchOptionValue(tokens, ref i, "-e", "--referer", out string? refererVal))
            {
                if (refererVal is not null)
                {
                    headers.Add(new KeyValueEntry("Referer", refererVal));
                }
                continue;
            }

            if (TryMatchOptionValue(tokens, ref i, "-m", "--max-time", out string? maxTimeVal))
            {
                if (double.TryParse(maxTimeVal, NumberStyles.Float, CultureInfo.InvariantCulture, out double seconds) &&
                    seconds > 0)
                {
                    hasTransportFlag = true;
                    double clampedMs = Math.Clamp(seconds * 1000.0, 100.0, 3_600_000.0);
                    timeout = TimeSpan.FromMilliseconds(clampedMs);
                }
                else
                {
                    warnings.Add($"Ignored invalid --max-time value '{maxTimeVal}'.");
                }
                continue;
            }

            if (token is "-G" or "--get")
            {
                useGet = true;
                continue;
            }

            if (token is "-L" or "--location")
            {
                hasTransportFlag = true;
                followRedirects = true;
                continue;
            }

            if (token is "-k" or "--insecure")
            {
                hasTransportFlag = true;
                verifySsl = false;
                continue;
            }

            if (token is "--compressed" or "-s" or "--silent" or "-S" or "--show-error"
                or "-i" or "--include" or "-v" or "--verbose" or "--http1.1" or "--http2"
                or "-g" or "--globoff" or "-f" or "--fail")
            {
                continue;
            }

            if (IsKnownIgnoredValueOption(token))
            {
                string ignoredVal = i + 1 < tokens.Count ? tokens[++i] : string.Empty;
                warnings.Add($"Option '{token}'{(string.IsNullOrEmpty(ignoredVal) ? string.Empty : $" {ignoredVal}")} was ignored.");
                continue;
            }

            if (token.StartsWith('-') && token.Length > 1 && !token.StartsWith("{{", StringComparison.Ordinal))
            {
                // Handle combined short flags like -sSL or -kL
                if (token[1] != '-' && HandleCombinedShortFlags(token[1..], ref useGet, ref hasTransportFlag, ref followRedirects, ref verifySsl))
                {
                    continue;
                }

                warnings.Add($"Unknown flag '{token}' was ignored.");
                continue;
            }

            rawUrl ??= token.Trim();
        }

        if (string.IsNullOrWhiteSpace(rawUrl))
        {
            return new CurlImportResult(false, null, warnings, "No URL found in cURL command.");
        }

        string normalizedUrl = NormalizeUrl(rawUrl);
        (string urlWithoutQuery, List<KeyValueEntry> queryParams) = ExtractQueryParams(normalizedUrl);

        HttpRequestBody body = HttpRequestBody.None;
        if (formFields.Count > 0)
        {
            body = new MultipartFormDataBody(formFields);
            if (useGet && dataEntries.Count > 0)
            {
                AppendDataEntriesAsQueryParams(dataEntries, queryParams);
            }
        }
        else if (useGet)
        {
            if (dataEntries.Count > 0)
            {
                AppendDataEntriesAsQueryParams(dataEntries, queryParams);
            }
        }
        else if (dataEntries.Count > 0)
        {
            body = BuildBodyFromDataEntries(dataEntries, headers, hasDataUrlEncode);
        }

        string method = explicitMethod ?? (useGet ? "GET" : body is not NoneBody ? "POST" : "GET");

        TransportProfile? transport = hasTransportFlag
            ? new TransportProfile
            {
                VerifySsl = verifySsl,
                FollowRedirects = followRedirects,
                Timeout = timeout
            }
            : null;

        var request = new RequestDefinition
        {
            Id = Guid.NewGuid().ToString(),
            Name = BuildFriendlyName(method, urlWithoutQuery),
            Method = method,
            UrlTemplate = urlWithoutQuery,
            QueryParams = queryParams,
            Headers = headers,
            Body = body,
            Transport = transport
        };

        return new CurlImportResult(true, request, warnings, null);
    }

    private static bool IsCurlExecutable(string token)
    {
        string normalized = token.Replace('\\', '/');
        int lastSlash = normalized.LastIndexOf('/');
        string fileName = lastSlash >= 0 ? normalized[(lastSlash + 1)..] : normalized;
        return string.Equals(fileName, "curl", StringComparison.OrdinalIgnoreCase) ||
               string.Equals(fileName, "curl.exe", StringComparison.OrdinalIgnoreCase);
    }

    private static bool HandleCombinedShortFlags(
        string flags,
        ref bool useGet,
        ref bool hasTransportFlag,
        ref bool followRedirects,
        ref bool verifySsl)
    {
        foreach (char ch in flags)
        {
            if (ch is not ('s' or 'S' or 'i' or 'v' or 'g' or 'f' or 'G' or 'L' or 'k'))
            {
                return false;
            }
        }

        foreach (char ch in flags)
        {
            switch (ch)
            {
                case 'G':
                    useGet = true;
                    break;
                case 'L':
                    hasTransportFlag = true;
                    followRedirects = true;
                    break;
                case 'k':
                    hasTransportFlag = true;
                    verifySsl = false;
                    break;
            }
        }

        return true;
    }

    private static bool IsKnownIgnoredValueOption(string token) =>
        token is "-x" or "--proxy" or "-o" or "--output" or "--connect-timeout"
            or "--retry" or "--cacert" or "--cert" or "--key" or "--resolve" or "-w" or "--write-out";

    private static bool TryMatchOptionValue(
        List<string> tokens,
        ref int index,
        string? shortName,
        string longName,
        out string? value)
    {
        string token = tokens[index];

        if ((shortName is not null && string.Equals(token, shortName, StringComparison.Ordinal)) ||
            string.Equals(token, longName, StringComparison.Ordinal))
        {
            if (index + 1 < tokens.Count)
            {
                value = tokens[++index];
                return true;
            }

            value = null;
            return true;
        }

        string longPrefix = longName + "=";
        if (token.StartsWith(longPrefix, StringComparison.Ordinal))
        {
            value = token[longPrefix.Length..];
            return true;
        }

        if (shortName is not null &&
            token.Length > shortName.Length &&
            token.StartsWith(shortName, StringComparison.Ordinal) &&
            !token.StartsWith("--", StringComparison.Ordinal) &&
            (shortName == "-X" || shortName == "-H" || shortName == "-d" || shortName == "-u" || shortName == "-A" || shortName == "-e" || shortName == "-b" || shortName == "-F"))
        {
            // Support compact forms like -XPOST or -H"Accept: application/json"
            value = token[shortName.Length..];
            return true;
        }

        value = null;
        return false;
    }

    private static void ParseHeader(string rawHeader, List<KeyValueEntry> headers, List<string> warnings)
    {
        int colonIndex = rawHeader.IndexOf(':');
        if (colonIndex <= 0)
        {
            // Semicolon-terminated header (e.g. "Accept;") unsets a header in curl
            if (rawHeader.EndsWith(';'))
            {
                return;
            }

            warnings.Add($"Ignored malformed header '{rawHeader}'.");
            return;
        }

        string key = rawHeader[..colonIndex].Trim();
        string val = rawHeader[(colonIndex + 1)..].Trim();
        if (string.IsNullOrEmpty(key))
        {
            warnings.Add($"Ignored header with empty name '{rawHeader}'.");
            return;
        }

        headers.Add(new KeyValueEntry(key, val));
    }

    private static void ParseFormField(
        string rawField,
        bool allowFile,
        List<MultipartField> fields,
        List<string> warnings)
    {
        int eqIndex = rawField.IndexOf('=');
        if (eqIndex <= 0)
        {
            warnings.Add($"Ignored malformed form field '{rawField}'.");
            return;
        }

        string name = rawField[..eqIndex].Trim();
        string rawVal = rawField[(eqIndex + 1)..];

        if (allowFile && rawVal.StartsWith('@') && rawVal.Length > 1)
        {
            string spec = rawVal[1..];
            string filePath = spec;
            string? contentType = null;
            string? fileName = null;

            string[] segments = spec.Split(';');
            filePath = segments[0];
            for (int i = 1; i < segments.Length; i++)
            {
                string part = segments[i].Trim();
                if (part.StartsWith("type=", StringComparison.OrdinalIgnoreCase))
                {
                    contentType = part[5..].Trim();
                }
                else if (part.StartsWith("filename=", StringComparison.OrdinalIgnoreCase))
                {
                    fileName = part[9..].Trim().Trim('"');
                }
            }

            fields.Add(new MultipartFileField(name, filePath, fileName, Enabled: true, contentType));
            return;
        }

        fields.Add(new MultipartTextField(name, rawVal, Enabled: true));
    }

    private static string NormalizeUrl(string rawUrl)
    {
        string trimmed = rawUrl.Trim();
        if (trimmed.Contains("://", StringComparison.Ordinal) ||
            trimmed.StartsWith("{{", StringComparison.Ordinal))
        {
            return trimmed;
        }

        return $"https://{trimmed}";
    }

    private static (string BaseUrl, List<KeyValueEntry> QueryParams) ExtractQueryParams(string url)
    {
        int fragmentIndex = url.IndexOf('#');
        string withoutFragment = fragmentIndex >= 0 ? url[..fragmentIndex] : url;
        string fragment = fragmentIndex >= 0 ? url[fragmentIndex..] : string.Empty;

        int queryIndex = withoutFragment.IndexOf('?');
        if (queryIndex < 0)
        {
            return (url, []);
        }

        string baseUrl = withoutFragment[..queryIndex] + fragment;
        string queryString = withoutFragment[(queryIndex + 1)..];
        var paramsList = ParseKeyValuePairs(queryString);
        return (baseUrl, paramsList);
    }

    private static void AppendDataEntriesAsQueryParams(
        List<DataPayload> dataEntries,
        List<KeyValueEntry> queryParams)
    {
        foreach (DataPayload payload in dataEntries)
        {
            queryParams.AddRange(ParseKeyValuePairs(payload.Content));
        }
    }

    private static List<KeyValueEntry> ParseKeyValuePairs(string queryString)
    {
        var result = new List<KeyValueEntry>();
        if (string.IsNullOrEmpty(queryString))
        {
            return result;
        }

        string[] pairs = queryString.Split('&', StringSplitOptions.RemoveEmptyEntries);
        foreach (string pair in pairs)
        {
            int eqIndex = pair.IndexOf('=');
            if (eqIndex < 0)
            {
                result.Add(new KeyValueEntry(SafeUnescape(pair), string.Empty));
                continue;
            }

            string key = SafeUnescape(pair[..eqIndex]);
            string value = SafeUnescape(pair[(eqIndex + 1)..]);
            result.Add(new KeyValueEntry(key, value));
        }

        return result;
    }

    private static string SafeUnescape(string value)
    {
        if (value.Contains("{{", StringComparison.Ordinal))
        {
            return value.Replace('+', ' ');
        }

        try
        {
            return Uri.UnescapeDataString(value.Replace('+', ' '));
        }
        catch (UriFormatException)
        {
            return value;
        }
    }

    private static HttpRequestBody BuildBodyFromDataEntries(
        List<DataPayload> dataEntries,
        List<KeyValueEntry> headers,
        bool hasDataUrlEncode)
    {
        string? contentTypeHeader = headers
            .FirstOrDefault(h => string.Equals(h.Key, "Content-Type", StringComparison.OrdinalIgnoreCase))
            ?.Value;

        string combined = dataEntries.Count == 1
            ? dataEntries[0].Content
            : string.Join("&", dataEntries.Select(d => d.Content));

        bool isFormUrlEncoded = hasDataUrlEncode ||
            (contentTypeHeader is not null &&
             contentTypeHeader.Contains("application/x-www-form-urlencoded", StringComparison.OrdinalIgnoreCase));

        if (isFormUrlEncoded)
        {
            return new FormUrlEncodedBody(ParseKeyValuePairs(combined));
        }

        bool declaredJson = contentTypeHeader is not null &&
            contentTypeHeader.Contains("json", StringComparison.OrdinalIgnoreCase);

        if (declaredJson)
        {
            return new JsonBody(TryPrettyPrintJson(combined) ?? combined);
        }

        string trimmed = combined.TrimStart();
        if (trimmed.StartsWith('{') || trimmed.StartsWith('['))
        {
            string? pretty = TryPrettyPrintJson(combined);
            if (pretty is not null)
            {
                return new JsonBody(pretty);
            }
        }

        string contentType = string.IsNullOrWhiteSpace(contentTypeHeader)
            ? "text/plain"
            : contentTypeHeader.Split(';')[0].Trim();
        return new RawTextBody(combined, contentType);
    }

    private static string? TryPrettyPrintJson(string text)
    {
        try
        {
            using JsonDocument doc = JsonDocument.Parse(text);
            return JsonSerializer.Serialize(doc.RootElement, IndentedJsonOptions);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static string BuildFriendlyName(string method, string url)
    {
        string withoutFragment = url.Split('#')[0];
        string trimmed = withoutFragment.TrimEnd('/');

        if (Uri.TryCreate(trimmed, UriKind.Absolute, out Uri? uri))
        {
            string[] segments = uri.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries);
            if (segments.Length > 0)
            {
                string last = segments[^1];
                return $"{method} {last}";
            }

            if (!string.IsNullOrWhiteSpace(uri.Host))
            {
                return $"{method} {uri.Host}";
            }
        }

        int lastSlash = trimmed.LastIndexOf('/');
        if (lastSlash >= 0 && lastSlash < trimmed.Length - 1)
        {
            string segment = trimmed[(lastSlash + 1)..];
            if (!string.IsNullOrWhiteSpace(segment))
            {
                return $"{method} {segment}";
            }
        }

        return string.IsNullOrWhiteSpace(method) ? "Imported Request" : $"{method} Request";
    }

    private static List<string> Tokenize(string input)
    {
        // Normalize shell line continuations: bash '\', powershell '`', cmd '^'
        var normalized = new StringBuilder(input.Length);
        for (int i = 0; i < input.Length; i++)
        {
            char c = input[i];
            if (c is '\\' or '`' or '^')
            {
                if (i + 1 < input.Length && input[i + 1] == '\n')
                {
                    i++;
                    normalized.Append(' ');
                    continue;
                }

                if (i + 2 < input.Length && input[i + 1] == '\r' && input[i + 2] == '\n')
                {
                    i += 2;
                    normalized.Append(' ');
                    continue;
                }
            }

            normalized.Append(c);
        }

        string text = normalized.ToString();
        var tokens = new List<string>();
        var current = new StringBuilder();
        bool hasToken = false;
        int pos = 0;

        while (pos < text.Length)
        {
            char c = text[pos];

            if (char.IsWhiteSpace(c))
            {
                if (hasToken)
                {
                    tokens.Add(current.ToString());
                    current.Clear();
                    hasToken = false;
                }
                pos++;
                continue;
            }

            // ANSI-C quoting: $'...'
            if (c == '$' && pos + 1 < text.Length && text[pos + 1] == '\'')
            {
                hasToken = true;
                pos += 2;
                while (pos < text.Length && text[pos] != '\'')
                {
                    if (text[pos] == '\\' && pos + 1 < text.Length)
                    {
                        pos++;
                        current.Append(text[pos] switch
                        {
                            'n' => '\n',
                            'r' => '\r',
                            't' => '\t',
                            '\\' => '\\',
                            '\'' => '\'',
                            '"' => '"',
                            _ => text[pos]
                        });
                    }
                    else
                    {
                        current.Append(text[pos]);
                    }
                    pos++;
                }
                if (pos < text.Length)
                {
                    pos++;
                }
                continue;
            }

            // Single-quoted string (supports POSIX '\'' and PowerShell '')
            if (c == '\'')
            {
                hasToken = true;
                pos++;
                while (pos < text.Length)
                {
                    if (text[pos] == '\'')
                    {
                        if (pos + 1 < text.Length && text[pos + 1] == '\'')
                        {
                            current.Append('\'');
                            pos += 2;
                            continue;
                        }
                        pos++;
                        break;
                    }
                    current.Append(text[pos]);
                    pos++;
                }
                continue;
            }

            // Double-quoted string (supports Bash \" \\ \n \t and PowerShell `" ``)
            if (c == '"')
            {
                hasToken = true;
                pos++;
                while (pos < text.Length && text[pos] != '"')
                {
                    if (text[pos] == '\\' && pos + 1 < text.Length)
                    {
                        char next = text[pos + 1];
                        if (next is '"' or '\\' or '$' or '`')
                        {
                            current.Append(next);
                            pos += 2;
                            continue;
                        }
                        if (next == 'n')
                        {
                            current.Append('\n');
                            pos += 2;
                            continue;
                        }
                        if (next == 'r')
                        {
                            current.Append('\r');
                            pos += 2;
                            continue;
                        }
                        if (next == 't')
                        {
                            current.Append('\t');
                            pos += 2;
                            continue;
                        }
                    }
                    else if (text[pos] == '`' && pos + 1 < text.Length)
                    {
                        char next = text[pos + 1];
                        if (next is '"' or '`')
                        {
                            current.Append(next);
                            pos += 2;
                            continue;
                        }
                        if (next == 'n')
                        {
                            current.Append('\n');
                            pos += 2;
                            continue;
                        }
                    }

                    current.Append(text[pos]);
                    pos++;
                }
                if (pos < text.Length)
                {
                    pos++;
                }
                continue;
            }

            // Unquoted escape: backslash or CMD caret (avoid breaking Windows paths like C:\dir\file.txt)
            if (c == '^' && pos + 1 < text.Length)
            {
                hasToken = true;
                current.Append(text[pos + 1]);
                pos += 2;
                continue;
            }

            if (c == '\\' && pos + 1 < text.Length && text[pos + 1] is ' ' or '"' or '\'' or '\\' or '&' or '?' or '=')
            {
                hasToken = true;
                current.Append(text[pos + 1]);
                pos += 2;
                continue;
            }

            hasToken = true;
            current.Append(c);
            pos++;
        }

        if (hasToken)
        {
            tokens.Add(current.ToString());
        }

        return tokens;
    }

    private sealed record DataPayload(string Content, bool IsUrlEncoded);
}

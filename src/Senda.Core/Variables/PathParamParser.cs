using System.Text;

namespace Senda.Core.Variables;

public readonly record struct PathParamToken(int Start, int Length, string Name);

public static class PathParamParser
{
    public static IReadOnlyList<string> ExtractNames(string? urlTemplate)
    {
        if (string.IsNullOrEmpty(urlTemplate))
        {
            return [];
        }

        IReadOnlyList<PathParamToken> tokens = FindTokens(urlTemplate);
        if (tokens.Count == 0)
        {
            return [];
        }

        var seen = new HashSet<string>(StringComparer.Ordinal);
        var names = new List<string>(tokens.Count);
        foreach (PathParamToken token in tokens)
        {
            if (seen.Add(token.Name))
            {
                names.Add(token.Name);
            }
        }

        return names;
    }

    public static IReadOnlyList<PathParamToken> FindTokens(string? url)
    {
        if (string.IsNullOrEmpty(url))
        {
            return [];
        }

        (int pathStart, int pathEnd) = GetPathRange(url);
        if (pathStart < 0 || pathStart >= pathEnd)
        {
            return [];
        }

        var tokens = new List<PathParamToken>();
        int i = pathStart;
        while (i < pathEnd)
        {
            if (url[i] == '/' && i + 1 < pathEnd && url[i + 1] == ':')
            {
                int nameStart = i + 2;
                if (nameStart < pathEnd && IsIdentifierStart(url[nameStart]))
                {
                    int nameEnd = nameStart + 1;
                    while (nameEnd < pathEnd && IsIdentifierPart(url[nameEnd]))
                    {
                        nameEnd++;
                    }

                    // Ensure the token fills the full segment (ends at '/', end of path).
                    if (nameEnd == pathEnd || url[nameEnd] == '/')
                    {
                        string name = url[nameStart..nameEnd];
                        tokens.Add(new PathParamToken(i + 1, nameEnd - (i + 1), name));
                        i = nameEnd;
                        continue;
                    }
                }
            }

            i++;
        }

        return tokens;
    }

    public static string Substitute(
        string resolvedUrl,
        IReadOnlyDictionary<string, string> resolvedPathParams,
        out IReadOnlyList<string> missingParams)
    {
        ArgumentNullException.ThrowIfNull(resolvedUrl);
        ArgumentNullException.ThrowIfNull(resolvedPathParams);

        IReadOnlyList<PathParamToken> tokens = FindTokens(resolvedUrl);
        if (tokens.Count == 0)
        {
            missingParams = [];
            return resolvedUrl;
        }

        List<string>? missing = null;
        var builder = new StringBuilder(resolvedUrl.Length + 16);
        int cursor = 0;

        foreach (PathParamToken token in tokens)
        {
            builder.Append(resolvedUrl, cursor, token.Start - cursor);

            if (resolvedPathParams.TryGetValue(token.Name, out string? replacement))
            {
                builder.Append(Uri.EscapeDataString(replacement));
            }
            else
            {
                builder.Append(resolvedUrl, token.Start, token.Length);
                missing ??= [];
                if (!missing.Contains(token.Name, StringComparer.Ordinal))
                {
                    missing.Add(token.Name);
                }
            }

            cursor = token.Start + token.Length;
        }

        builder.Append(resolvedUrl, cursor, resolvedUrl.Length - cursor);
        missingParams = missing is null ? [] : missing;
        return builder.ToString();
    }

    private static (int Start, int End) GetPathRange(string url)
    {
        int queryIndex = url.IndexOf('?');
        int fragmentIndex = url.IndexOf('#');

        int pathEnd = url.Length;
        if (queryIndex >= 0 && queryIndex < pathEnd)
        {
            pathEnd = queryIndex;
        }

        if (fragmentIndex >= 0 && fragmentIndex < pathEnd)
        {
            pathEnd = fragmentIndex;
        }

        int schemeSeparator = url.IndexOf("://", StringComparison.Ordinal);
        if (schemeSeparator >= 0 && schemeSeparator < pathEnd)
        {
            int authorityEnd = url.IndexOf('/', schemeSeparator + 3);
            if (authorityEnd < 0 || authorityEnd >= pathEnd)
            {
                return (-1, -1);
            }

            return (authorityEnd, pathEnd);
        }

        // Handle leading template host like "{{baseUrl}}/pokemon/:id" or relative paths "/pokemon/:id".
        int firstSlash = url.IndexOf('/');
        if (firstSlash < 0 || firstSlash >= pathEnd)
        {
            return (-1, -1);
        }

        return (firstSlash, pathEnd);
    }

    private static bool IsIdentifierStart(char c) =>
        (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '_';

    private static bool IsIdentifierPart(char c) =>
        IsIdentifierStart(c) || (c >= '0' && c <= '9') || c == '-';
}

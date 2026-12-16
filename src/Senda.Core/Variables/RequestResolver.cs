using System.Text;
using Senda.Core.Domain;

namespace Senda.Core.Variables;

public interface IRequestResolver
{
    ResolvedHttpRequest Resolve(RequestDefinition definition, VariableScopeChain scopes);
}

public sealed class RequestResolver : IRequestResolver
{
    private readonly VariableResolver _variableResolver;

    public RequestResolver(VariableResolver? variableResolver = null)
    {
        _variableResolver = variableResolver ?? new VariableResolver();
    }

    public ResolvedHttpRequest Resolve(RequestDefinition definition, VariableScopeChain scopes)
    {
        ArgumentNullException.ThrowIfNull(definition);
        ArgumentNullException.ThrowIfNull(scopes);

        var accumulator = new VariableResolver.ResolutionAccumulator();

        string resolvedBaseUrl = _variableResolver.ResolveWithAccumulator(definition.UrlTemplate, scopes, accumulator);
        List<KeyValuePair<string, string>> resolvedQueryParams = ResolveEntries(definition.QueryParams, scopes, accumulator);
        string finalUrl = AppendQueryParams(resolvedBaseUrl, resolvedQueryParams);

        if (!Uri.TryCreate(finalUrl, UriKind.Absolute, out Uri? uri))
        {
            throw new UriFormatException($"The resolved URL is not a valid absolute URI: '{finalUrl}'.");
        }

        List<KeyValuePair<string, string>> resolvedHeaders = ResolveEntries(definition.Headers, scopes, accumulator);
        HttpRequestBody resolvedBody = ResolveBody(definition.Body, scopes, accumulator);

        return new ResolvedHttpRequest
        {
            Method = definition.Method.Trim().ToUpperInvariant(),
            Url = uri,
            Headers = resolvedHeaders,
            Body = resolvedBody,
            ResolutionReport = accumulator.BuildReport()
        };
    }

    private List<KeyValuePair<string, string>> ResolveEntries(
        IReadOnlyList<KeyValueEntry> entries,
        VariableScopeChain scopes,
        VariableResolver.ResolutionAccumulator accumulator)
    {
        var result = new List<KeyValuePair<string, string>>(entries.Count);

        foreach (KeyValueEntry entry in entries)
        {
            if (!entry.Enabled)
            {
                continue;
            }

            string key = _variableResolver.ResolveWithAccumulator(entry.Key, scopes, accumulator);
            string value = _variableResolver.ResolveWithAccumulator(entry.Value, scopes, accumulator);
            result.Add(new KeyValuePair<string, string>(key, value));
        }

        return result;
    }

    private HttpRequestBody ResolveBody(
        HttpRequestBody body,
        VariableScopeChain scopes,
        VariableResolver.ResolutionAccumulator accumulator)
    {
        return body switch
        {
            NoneBody => body,
            RawTextBody raw => raw with
            {
                Content = _variableResolver.ResolveWithAccumulator(raw.Content, scopes, accumulator),
                ContentType = _variableResolver.ResolveWithAccumulator(raw.ContentType, scopes, accumulator)
            },
            JsonBody json => json with
            {
                Content = _variableResolver.ResolveWithAccumulator(json.Content, scopes, accumulator)
            },
            FormUrlEncodedBody form => new FormUrlEncodedBody(
                form.Fields
                    .Where(f => f.Enabled)
                    .Select(f => f with
                    {
                        Key = _variableResolver.ResolveWithAccumulator(f.Key, scopes, accumulator),
                        Value = _variableResolver.ResolveWithAccumulator(f.Value, scopes, accumulator)
                    })
                    .ToArray()),
            MultipartFormDataBody multipart => new MultipartFormDataBody(
                multipart.Fields
                    .Where(f => f.Enabled)
                    .Select<MultipartField, MultipartField>(field => field switch
                    {
                        MultipartTextField text => text with
                        {
                            Name = _variableResolver.ResolveWithAccumulator(text.Name, scopes, accumulator),
                            Value = _variableResolver.ResolveWithAccumulator(text.Value, scopes, accumulator)
                        },
                        MultipartFileField file => file with
                        {
                            Name = _variableResolver.ResolveWithAccumulator(file.Name, scopes, accumulator),
                            FilePath = _variableResolver.ResolveWithAccumulator(file.FilePath, scopes, accumulator),
                            FileName = file.FileName is null
                                ? null
                                : _variableResolver.ResolveWithAccumulator(file.FileName, scopes, accumulator)
                        },
                        _ => field
                    })
                    .ToArray()),
            _ => body
        };
    }

    private static string AppendQueryParams(
        string baseUrl,
        IReadOnlyList<KeyValuePair<string, string>> queryParams)
    {
        if (queryParams.Count == 0)
        {
            return baseUrl;
        }

        int fragmentIndex = baseUrl.IndexOf('#');
        string withoutFragment = fragmentIndex >= 0 ? baseUrl[..fragmentIndex] : baseUrl;
        string fragment = fragmentIndex >= 0 ? baseUrl[fragmentIndex..] : string.Empty;

        var builder = new StringBuilder(withoutFragment);
        bool hasQuery = withoutFragment.Contains('?');

        foreach (var (key, value) in queryParams)
        {
            builder.Append(hasQuery ? '&' : '?');
            hasQuery = true;
            builder.Append(Uri.EscapeDataString(key));
            builder.Append('=');
            builder.Append(Uri.EscapeDataString(value));
        }

        builder.Append(fragment);
        return builder.ToString();
    }
}
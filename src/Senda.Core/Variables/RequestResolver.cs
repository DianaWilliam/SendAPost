using System.Text;
using Senda.Core.Domain;

namespace Senda.Core.Variables;

public interface IRequestResolver
{
    RequestResolutionResult Resolve(RequestDefinition definition, VariableScopeChain scopes);
}

public sealed class RequestResolver : IRequestResolver
{
    private readonly IVariableResolver _variableResolver;

    public RequestResolver(IVariableResolver? variableResolver = null)
    {
        _variableResolver = variableResolver ?? new VariableResolver();
    }

    public RequestResolutionResult Resolve(RequestDefinition definition, VariableScopeChain scopes)
    {
        ArgumentNullException.ThrowIfNull(definition);
        ArgumentNullException.ThrowIfNull(scopes);

        var reports = new List<VariableResolutionReport>();

        VariableScopeChain effectiveScopes = definition.Variables.Count > 0
            ? scopes.WithLayer(VariableLayer.Request, definition.Variables)
            : scopes;

        string resolvedBaseUrl = ResolveText(definition.UrlTemplate, effectiveScopes, reports);
        if (definition.PathParams.Count > 0)
        {
            var resolvedPathParams = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (KeyValueEntry entry in definition.PathParams)
            {
                if (!entry.Enabled || string.IsNullOrWhiteSpace(entry.Key))
                {
                    continue;
                }

                resolvedPathParams[entry.Key.Trim()] = ResolveText(entry.Value, effectiveScopes, reports);
            }

            if (resolvedPathParams.Count > 0)
            {
                resolvedBaseUrl = PathParamParser.Substitute(resolvedBaseUrl, resolvedPathParams, out _);
            }
        }

        List<KeyValuePair<string, string>> resolvedQueryParams = ResolveEntries(definition.QueryParams, effectiveScopes, reports);
        string finalUrl = AppendQueryParams(resolvedBaseUrl, resolvedQueryParams);

        List<KeyValuePair<string, string>> resolvedHeaders = ResolveEntries(definition.Headers, effectiveScopes, reports);
        HttpRequestBody resolvedBody = ResolveBody(definition.Body, effectiveScopes, reports);

        VariableResolutionReport mergedReport = VariableResolutionReport.Merge(reports);

        if (string.IsNullOrWhiteSpace(definition.Method))
        {
            return new RequestResolutionFailure(
                "HTTP method cannot be empty.",
                finalUrl,
                mergedReport);
        }

        if (!Uri.TryCreate(finalUrl, UriKind.Absolute, out Uri? uri))
        {
            return new RequestResolutionFailure(
                $"The resolved URL is not a valid absolute URI: '{finalUrl}'.",
                finalUrl,
                mergedReport);
        }

        var resolvedRequest = new ResolvedHttpRequest
        {
            Method = definition.Method.Trim().ToUpperInvariant(),
            Url = uri,
            Headers = resolvedHeaders,
            Body = resolvedBody,
            ResolutionReport = mergedReport
        };

        return new RequestResolutionSuccess(resolvedRequest);
    }

    private string ResolveText(
        string template,
        VariableScopeChain scopes,
        List<VariableResolutionReport> reports)
    {
        VariableResolutionResult result = _variableResolver.Resolve(template, scopes);
        if (result.Report.ResolvedVariables.Count > 0 || result.Report.HasWarnings)
        {
            reports.Add(result.Report);
        }

        return result.Value;
    }

    private List<KeyValuePair<string, string>> ResolveEntries(
        IReadOnlyList<KeyValueEntry> entries,
        VariableScopeChain scopes,
        List<VariableResolutionReport> reports)
    {
        var result = new List<KeyValuePair<string, string>>(entries.Count);

        foreach (KeyValueEntry entry in entries)
        {
            if (!entry.Enabled)
            {
                continue;
            }

            string key = ResolveText(entry.Key, scopes, reports);
            string value = ResolveText(entry.Value, scopes, reports);
            result.Add(new KeyValuePair<string, string>(key, value));
        }

        return result;
    }

    private HttpRequestBody ResolveBody(
        HttpRequestBody body,
        VariableScopeChain scopes,
        List<VariableResolutionReport> reports)
    {
        return body switch
        {
            NoneBody => body,
            RawTextBody raw => raw with
            {
                Content = ResolveText(raw.Content, scopes, reports),
                ContentType = ResolveText(raw.ContentType, scopes, reports)
            },
            JsonBody json => json with
            {
                Content = ResolveText(json.Content, scopes, reports)
            },
            FormUrlEncodedBody form => new FormUrlEncodedBody(
                form.Fields
                    .Where(f => f.Enabled)
                    .Select(f => f with
                    {
                        Key = ResolveText(f.Key, scopes, reports),
                        Value = ResolveText(f.Value, scopes, reports)
                    })
                    .ToArray()),
            MultipartFormDataBody multipart => new MultipartFormDataBody(
                multipart.Fields
                    .Where(f => f.Enabled)
                    .Select<MultipartField, MultipartField>(field => field switch
                    {
                        MultipartTextField text => text with
                        {
                            Name = ResolveText(text.Name, scopes, reports),
                            Value = ResolveText(text.Value, scopes, reports),
                            ContentType = text.ContentType is null
                                ? null
                                : ResolveText(text.ContentType, scopes, reports)
                        },
                        MultipartFileField file => file with
                        {
                            Name = ResolveText(file.Name, scopes, reports),
                            FilePath = ResolveText(file.FilePath, scopes, reports),
                            FileName = file.FileName is null
                                ? null
                                : ResolveText(file.FileName, scopes, reports),
                            ContentType = file.ContentType is null
                                ? null
                                : ResolveText(file.ContentType, scopes, reports)
                        },
                        _ => field
                    })
                    .ToArray()),
            _ => body
        };
    }

    private static string AppendQueryParams(
        string baseUrl,
        List<KeyValuePair<string, string>> queryParams)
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
        bool endsWithSeparator = withoutFragment.EndsWith('?') || withoutFragment.EndsWith('&');

        foreach (var (key, value) in queryParams)
        {
            if (!hasQuery)
            {
                builder.Append('?');
                hasQuery = true;
                endsWithSeparator = false;
            }
            else if (!endsWithSeparator)
            {
                builder.Append('&');
            }
            else
            {
                endsWithSeparator = false;
            }

            builder.Append(Uri.EscapeDataString(key));
            builder.Append('=');
            builder.Append(Uri.EscapeDataString(value));
        }

        builder.Append(fragment);
        return builder.ToString();
    }
}

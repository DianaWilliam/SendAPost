using System.Text;
using Senda.Core.Domain;
using Senda.Core.Variables;

namespace Senda.Core.Curl;

public interface ICurlExporter
{
    CurlExportResult Export(
        RequestDefinition definition,
        VariableScopeChain scopes,
        CurlExportOptions? options = null);
}

public sealed class CurlExporter : ICurlExporter
{
    private readonly IVariableResolver _variableResolver;

    public CurlExporter(IVariableResolver? variableResolver = null)
    {
        _variableResolver = variableResolver ?? new VariableResolver();
    }

    public CurlExportResult Export(
        RequestDefinition definition,
        VariableScopeChain scopes,
        CurlExportOptions? options = null)
    {
        ArgumentNullException.ThrowIfNull(definition);
        ArgumentNullException.ThrowIfNull(scopes);

        CurlExportOptions effectiveOptions = options ?? new CurlExportOptions();
        bool resolveVars = effectiveOptions.Mode == CurlExportMode.Resolved;
        VariableScopeChain requestScoped = definition.Variables.Count > 0
            ? scopes.WithLayer(VariableLayer.Request, definition.Variables)
            : scopes;
        VariableScopeChain effectiveScopes = resolveVars && !effectiveOptions.RevealSecrets
            ? requestScoped.WithMaskedSecrets("***")
            : requestScoped;

        var reports = new List<VariableResolutionReport>();
        var warnings = new List<string>();

        string Resolve(string template)
        {
            if (!resolveVars)
            {
                return template;
            }

            VariableResolutionResult res = _variableResolver.Resolve(template, effectiveScopes);
            if (res.Report.ResolvedVariables.Count > 0 || res.Report.HasWarnings)
            {
                reports.Add(res.Report);
            }
            return res.Value;
        }

        string method = string.IsNullOrWhiteSpace(definition.Method)
            ? "GET"
            : definition.Method.Trim().ToUpperInvariant();

        string baseUrl = Resolve(definition.UrlTemplate ?? string.Empty);
        if (resolveVars && definition.PathParams.Count > 0)
        {
            var resolvedPathParams = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (KeyValueEntry entry in definition.PathParams)
            {
                if (!entry.Enabled || string.IsNullOrWhiteSpace(entry.Key))
                {
                    continue;
                }

                resolvedPathParams[entry.Key.Trim()] = Resolve(entry.Value);
            }

            if (resolvedPathParams.Count > 0)
            {
                baseUrl = PathParamParser.Substitute(baseUrl, resolvedPathParams, out _);
            }
        }
        var queryParams = new List<KeyValuePair<string, string>>();
        foreach (KeyValueEntry entry in definition.QueryParams)
        {
            if (!entry.Enabled)
            {
                continue;
            }

            queryParams.Add(new KeyValuePair<string, string>(Resolve(entry.Key), Resolve(entry.Value)));
        }

        string fullUrl = AppendQueryParams(baseUrl, queryParams, escapeValues: resolveVars);
        if (string.IsNullOrWhiteSpace(fullUrl))
        {
            warnings.Add("Request URL is empty.");
        }

        var headers = new List<KeyValuePair<string, string>>();
        bool hasContentType = false;
        foreach (KeyValueEntry entry in definition.Headers)
        {
            if (!entry.Enabled)
            {
                continue;
            }

            string key = Resolve(entry.Key);
            string value = Resolve(entry.Value);
            if (string.Equals(key, "Content-Type", StringComparison.OrdinalIgnoreCase))
            {
                hasContentType = true;
            }
            headers.Add(new KeyValuePair<string, string>(key, value));
        }

        AuthDefinition? effectiveAuth = effectiveOptions.EffectiveAuth ?? definition.Auth;
        if (resolveVars && effectiveAuth is not null && effectiveAuth.Type is not (AuthType.None or AuthType.Inherit))
        {
            AuthApplicationResult authResult = AuthApplier.ApplyForPreview(
                effectiveAuth,
                headers,
                queryParams,
                requestScoped,
                _variableResolver,
                maskSecrets: !effectiveOptions.RevealSecrets);

            if (authResult.Report.ResolvedVariables.Count > 0 || authResult.Report.HasWarnings)
            {
                reports.Add(authResult.Report);
            }

            if (authResult.HeadersToAdd.Count > 0)
            {
                headers.AddRange(authResult.HeadersToAdd);
            }

            if (authResult.QueryParamsToAdd.Count > 0)
            {
                queryParams.AddRange(authResult.QueryParamsToAdd);
                fullUrl = AppendQueryParams(baseUrl, queryParams, escapeValues: resolveVars);
            }

            if (authResult.Warnings.Count > 0)
            {
                warnings.AddRange(authResult.Warnings);
            }
        }

        string continuation = effectiveOptions.Format == CurlShellFormat.PowerShell ? " `" : " \\";
        string executable = effectiveOptions.Format == CurlShellFormat.PowerShell ? "curl.exe" : "curl";

        var lines = new List<string>();
        bool emitMethod = !string.Equals(method, "GET", StringComparison.Ordinal) ||
                          definition.Body is not NoneBody;
        if (emitMethod)
        {
            lines.Add($"-X {method}");
        }

        if (definition.Transport is { VerifySsl: false })
        {
            lines.Add("-k");
        }

        if (definition.Transport is { FollowRedirects: true })
        {
            lines.Add("-L");
        }

        foreach (var (key, value) in headers)
        {
            lines.Add($"-H {Quote($"{key}: {value}", effectiveOptions.Format)}");
        }

        switch (definition.Body)
        {
            case JsonBody json:
                if (!hasContentType)
                {
                    lines.Add($"-H {Quote("Content-Type: application/json", effectiveOptions.Format)}");
                }
                lines.Add($"--data-raw {Quote(Resolve(json.Content), effectiveOptions.Format)}");
                break;

            case RawTextBody raw:
                if (!hasContentType && !string.IsNullOrWhiteSpace(raw.ContentType))
                {
                    string ct = Resolve(raw.ContentType);
                    lines.Add($"-H {Quote($"Content-Type: {ct}", effectiveOptions.Format)}");
                }
                lines.Add($"--data-raw {Quote(Resolve(raw.Content), effectiveOptions.Format)}");
                break;

            case FormUrlEncodedBody form:
                foreach (KeyValueEntry field in form.Fields)
                {
                    if (!field.Enabled)
                    {
                        continue;
                    }

                    string k = Resolve(field.Key);
                    string v = Resolve(field.Value);
                    lines.Add($"--data-urlencode {Quote($"{k}={v}", effectiveOptions.Format)}");
                }
                break;

            case MultipartFormDataBody multipart:
                foreach (MultipartField part in multipart.Fields)
                {
                    if (!part.Enabled)
                    {
                        continue;
                    }

                    switch (part)
                    {
                        case MultipartTextField text:
                            lines.Add($"-F {Quote($"{Resolve(text.Name)}={Resolve(text.Value)}", effectiveOptions.Format)}");
                            break;
                        case MultipartFileField file:
                            string path = Resolve(file.FilePath);
                            lines.Add($"-F {Quote($"{Resolve(file.Name)}=@{path}", effectiveOptions.Format)}");
                            break;
                    }
                }
                break;
        }

        lines.Add(Quote(fullUrl, effectiveOptions.Format));

        var commandBuilder = new StringBuilder();
        commandBuilder.Append(executable);
        if (lines.Count == 1)
        {
            commandBuilder.Append(' ');
            commandBuilder.Append(lines[0]);
        }
        else
        {
            commandBuilder.Append(continuation);
            commandBuilder.Append('\n');
            for (int i = 0; i < lines.Count; i++)
            {
                commandBuilder.Append("  ");
                commandBuilder.Append(lines[i]);
                if (i < lines.Count - 1)
                {
                    commandBuilder.Append(continuation);
                    commandBuilder.Append('\n');
                }
            }
        }

        VariableResolutionReport mergedReport = reports.Count == 0
            ? VariableResolutionReport.Empty
            : VariableResolutionReport.Merge(reports);

        if (mergedReport.UnresolvedVariables.Count > 0)
        {
            warnings.Add($"Unresolved variables: {string.Join(", ", mergedReport.UnresolvedVariables.Select(v => $"{{{{{v}}}}}"))}");
        }

        return new CurlExportResult(commandBuilder.ToString(), mergedReport, warnings);
    }

    private static string Quote(string value, CurlShellFormat format)
    {
        if (format == CurlShellFormat.PowerShell)
        {
            return $"'{value.Replace("'", "''", StringComparison.Ordinal)}'";
        }

        return $"'{value.Replace("'", "'\\''", StringComparison.Ordinal)}'";
    }

    private static string AppendQueryParams(
        string baseUrl,
        List<KeyValuePair<string, string>> queryParams,
        bool escapeValues)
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

            builder.Append(escapeValues ? Uri.EscapeDataString(key) : key);
            builder.Append('=');
            builder.Append(escapeValues ? Uri.EscapeDataString(value) : value);
        }

        builder.Append(fragment);
        return builder.ToString();
    }
}

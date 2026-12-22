using System.Text;
using Senda.Core.Domain;
using Senda.Core.Http;

namespace Senda.Core.Variables;

public sealed record AuthApplicationResult(
    IReadOnlyList<KeyValuePair<string, string>> HeadersToAdd,
    IReadOnlyList<KeyValuePair<string, string>> QueryParamsToAdd,
    VariableResolutionReport Report,
    bool HasMaskedSecrets,
    IReadOnlyList<string> Warnings);

public static class AuthApplier
{
    public const string DefaultMask = "***";

    public static AuthApplicationResult ApplyForPreview(
        AuthDefinition? auth,
        IReadOnlyList<KeyValuePair<string, string>> existingHeaders,
        IReadOnlyList<KeyValuePair<string, string>> existingQueryParams,
        VariableScopeChain scopes,
        IVariableResolver variableResolver,
        bool maskSecrets)
    {
        ArgumentNullException.ThrowIfNull(existingHeaders);
        ArgumentNullException.ThrowIfNull(existingQueryParams);
        ArgumentNullException.ThrowIfNull(scopes);
        ArgumentNullException.ThrowIfNull(variableResolver);

        if (auth is null || auth.Type is AuthType.None or AuthType.Inherit)
        {
            return Empty();
        }

        var reports = new List<VariableResolutionReport>();
        var headers = new List<KeyValuePair<string, string>>();
        var queryParams = new List<KeyValuePair<string, string>>();
        var warnings = new List<string>();
        bool hasMaskedSecrets = false;

        string Resolve(string? raw, bool forceSecretMask = false)
        {
            if (string.IsNullOrEmpty(raw))
            {
                return string.Empty;
            }

            if (forceSecretMask && maskSecrets)
            {
                hasMaskedSecrets = true;
                // Still resolve variable report so unresolved/secret vars are tracked accurately.
                VariableResolutionResult maskedCheck = variableResolver.Resolve(raw, scopes.WithMaskedSecrets(DefaultMask));
                if (maskedCheck.Report.ResolvedVariables.Count > 0 || maskedCheck.Report.HasWarnings)
                {
                    reports.Add(maskedCheck.Report);
                }

                return DefaultMask;
            }

            VariableScopeChain effectiveScopes = maskSecrets ? scopes.WithMaskedSecrets(DefaultMask) : scopes;
            VariableResolutionResult result = variableResolver.Resolve(raw, effectiveScopes);
            if (result.Report.ResolvedVariables.Count > 0 || result.Report.HasWarnings)
            {
                reports.Add(result.Report);
            }

            if (maskSecrets && result.Report.ResolvedVariables.Any(v => v.IsSecret))
            {
                hasMaskedSecrets = true;
            }

            return result.Value;
        }

        switch (auth.Type)
        {
            case AuthType.Bearer:
                {
                    if (!HasHeader(existingHeaders, "Authorization"))
                    {
                        string prefix = string.IsNullOrWhiteSpace(auth.Prefix) ? "Bearer" : Resolve(auth.Prefix);
                        string token = Resolve(auth.Token, forceSecretMask: true);
                        headers.Add(new KeyValuePair<string, string>("Authorization", $"{prefix} {token}".Trim()));
                    }
                    break;
                }

            case AuthType.Basic:
                {
                    if (!HasHeader(existingHeaders, "Authorization"))
                    {
                        string user = Resolve(auth.Username);
                        if (maskSecrets)
                        {
                            _ = Resolve(auth.Password, forceSecretMask: true);
                            headers.Add(new KeyValuePair<string, string>("Authorization", $"Basic {DefaultMask}"));
                        }
                        else
                        {
                            string pass = Resolve(auth.Password);
                            string encoded = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{user}:{pass}"));
                            headers.Add(new KeyValuePair<string, string>("Authorization", $"Basic {encoded}"));
                        }
                    }
                    break;
                }

            case AuthType.ApiKey:
                {
                    string key = Resolve(auth.Key);
                    if (!string.IsNullOrWhiteSpace(key))
                    {
                        string value = Resolve(auth.Value, forceSecretMask: true);
                        if (auth.Placement == ApiKeyPlacement.Query)
                        {
                            if (!HasKey(existingQueryParams, key))
                            {
                                queryParams.Add(new KeyValuePair<string, string>(key, value));
                            }
                        }
                        else
                        {
                            if (!HasHeader(existingHeaders, key))
                            {
                                headers.Add(new KeyValuePair<string, string>(key, value));
                            }
                        }
                    }
                    break;
                }

            case AuthType.OAuth2ClientCredentials:
                {
                    if (!HasHeader(existingHeaders, "Authorization"))
                    {
                        _ = Resolve(auth.TokenUrl);
                        string clientId = Resolve(auth.ClientId);
                        _ = Resolve(auth.ClientSecret, forceSecretMask: true);
                        _ = Resolve(auth.Scope);
                        _ = Resolve(auth.Audience);

                        string placeholder = maskSecrets
                            ? $"Bearer <oauth2:{DefaultMask}>"
                            : $"Bearer <oauth2:{clientId}>";
                        headers.Add(new KeyValuePair<string, string>("Authorization", placeholder));
                        warnings.Add("OAuth2 token is fetched at execution time and is not requested during preview or cURL export.");
                    }
                    break;
                }
        }

        return new AuthApplicationResult(
            headers,
            queryParams,
            reports.Count == 0 ? VariableResolutionReport.Empty : VariableResolutionReport.Merge(reports),
            hasMaskedSecrets,
            warnings);
    }

    public static async Task<AuthApplicationResult> ApplyForExecutionAsync(
        AuthDefinition? auth,
        IReadOnlyList<KeyValuePair<string, string>> existingHeaders,
        IReadOnlyList<KeyValuePair<string, string>> existingQueryParams,
        VariableScopeChain scopes,
        IVariableResolver variableResolver,
        IOAuth2TokenService? oauth2TokenService,
        TransportProfile? profile,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(existingHeaders);
        ArgumentNullException.ThrowIfNull(existingQueryParams);
        ArgumentNullException.ThrowIfNull(scopes);
        ArgumentNullException.ThrowIfNull(variableResolver);

        if (auth is null || auth.Type is AuthType.None or AuthType.Inherit)
        {
            return Empty();
        }

        if (auth.Type != AuthType.OAuth2ClientCredentials)
        {
            return ApplyForPreview(auth, existingHeaders, existingQueryParams, scopes, variableResolver, maskSecrets: false);
        }

        if (HasHeader(existingHeaders, "Authorization"))
        {
            return Empty();
        }

        if (oauth2TokenService is null)
        {
            throw new InvalidOperationException("OAuth2ClientCredentials auth requires an IOAuth2TokenService instance.");
        }

        var reports = new List<VariableResolutionReport>();
        string Resolve(string? raw)
        {
            if (string.IsNullOrEmpty(raw))
            {
                return string.Empty;
            }

            VariableResolutionResult result = variableResolver.Resolve(raw, scopes);
            if (result.Report.ResolvedVariables.Count > 0 || result.Report.HasWarnings)
            {
                reports.Add(result.Report);
            }

            return result.Value;
        }

        var tokenRequest = new OAuth2ClientCredentialsRequest(
            Resolve(auth.TokenUrl),
            Resolve(auth.ClientId),
            Resolve(auth.ClientSecret),
            NullIfWhiteSpace(Resolve(auth.Scope)),
            NullIfWhiteSpace(Resolve(auth.Audience)),
            auth.ClientAuthMode);

        string accessToken = await oauth2TokenService
            .GetAccessTokenAsync(tokenRequest, profile, cancellationToken)
            .ConfigureAwait(false);

        return new AuthApplicationResult(
            [new KeyValuePair<string, string>("Authorization", $"Bearer {accessToken}")],
            [],
            reports.Count == 0 ? VariableResolutionReport.Empty : VariableResolutionReport.Merge(reports),
            HasMaskedSecrets: false,
            Warnings: []);
    }

    public static Uri AppendQueryParams(Uri uri, IReadOnlyList<KeyValuePair<string, string>> queryParams)
    {
        if (queryParams.Count == 0)
        {
            return uri;
        }

        string baseUrl = uri.AbsoluteUri;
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
        return new Uri(builder.ToString(), UriKind.Absolute);
    }

    private static bool HasHeader(IReadOnlyList<KeyValuePair<string, string>> headers, string name)
    {
        for (int i = 0; i < headers.Count; i++)
        {
            if (string.Equals(headers[i].Key, name, StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }

        return false;
    }

    private static bool HasKey(IReadOnlyList<KeyValuePair<string, string>> entries, string key)
    {
        for (int i = 0; i < entries.Count; i++)
        {
            if (string.Equals(entries[i].Key, key, StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }

        return false;
    }

    private static string? NullIfWhiteSpace(string value)
        => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static AuthApplicationResult Empty() => new([], [], VariableResolutionReport.Empty, false, []);
}

using System.Text.Json;
using Senda.Core.Domain;

namespace Senda.Core.Import;

public static class PostmanCollectionImporter
{
    public static ImportPreviewResult Import(JsonElement root)
    {
        var warnings = new List<ImportWarning>();

        // Postman Environment JSON
        if (root.TryGetProperty("values", out JsonElement valuesEl) &&
            valuesEl.ValueKind == JsonValueKind.Array &&
            !root.TryGetProperty("item", out _))
        {
            string envName = GetString(root, "name") ?? "Imported Environment";
            var envVars = new List<VariableDefinition>();
            foreach (JsonElement item in valuesEl.EnumerateArray())
            {
                string? key = GetString(item, "key");
                if (string.IsNullOrWhiteSpace(key))
                {
                    continue;
                }

                string value = GetString(item, "value") ?? string.Empty;
                bool enabled = !item.TryGetProperty("enabled", out JsonElement en) || en.ValueKind != JsonValueKind.False;
                bool isSecret = string.Equals(GetString(item, "type"), "secret", StringComparison.OrdinalIgnoreCase);
                envVars.Add(new VariableDefinition(key, value, isSecret, enabled));
            }

            var env = new ImportedEnvironment(envName, envVars);
            return new ImportPreviewResult
            {
                IsSuccess = true,
                DetectedFormat = ImportFormat.PostmanV21,
                SourceName = envName,
                Environment = env,
                Variables = envVars,
                Warnings = warnings
            };
        }

        string collectionName = "Imported Collection";
        if (root.TryGetProperty("info", out JsonElement infoEl) && infoEl.ValueKind == JsonValueKind.Object)
        {
            collectionName = GetString(infoEl, "name") ?? collectionName;
        }

        var folders = new List<ImportedFolder>();
        var requests = new List<ImportedRequest>();
        var variables = new List<VariableDefinition>();

        if (root.TryGetProperty("variable", out JsonElement varEl) && varEl.ValueKind == JsonValueKind.Array)
        {
            foreach (JsonElement v in varEl.EnumerateArray())
            {
                string? key = GetString(v, "key");
                if (string.IsNullOrWhiteSpace(key))
                {
                    continue;
                }

                string value = GetString(v, "value") ?? string.Empty;
                bool enabled = !v.TryGetProperty("disabled", out JsonElement dis) || dis.ValueKind != JsonValueKind.True;
                bool isSecret = string.Equals(GetString(v, "type"), "secret", StringComparison.OrdinalIgnoreCase);
                variables.Add(new VariableDefinition(key, value, isSecret, enabled));
            }
        }

        AuthDefinition? rootAuth = root.TryGetProperty("auth", out JsonElement rootAuthEl)
            ? ParseAuth(rootAuthEl, warnings, collectionName)
            : null;

        if (root.TryGetProperty("item", out JsonElement itemsEl) && itemsEl.ValueKind == JsonValueKind.Array)
        {
            WalkItems(itemsEl, string.Empty, folders, requests, warnings);
        }

        ImportedEnvironment? importedEnv = variables.Count > 0
            ? new ImportedEnvironment(collectionName, variables)
            : null;

        if (folders.Count == 0 && rootAuth is not null && rootAuth.Type is not (AuthType.None or AuthType.Inherit))
        {
            warnings.Add(new ImportWarning(
                "rootAuthIgnored",
                "Collection-level auth was detected; apply it at workspace or folder level if needed.",
                collectionName,
                ImportWarningSeverity.Info));
        }

        return new ImportPreviewResult
        {
            IsSuccess = true,
            DetectedFormat = ImportFormat.PostmanV21,
            SourceName = collectionName,
            Folders = folders,
            Requests = requests,
            Environment = importedEnv,
            Variables = variables,
            Warnings = warnings
        };
    }

    private static void WalkItems(
        JsonElement itemsArray,
        string parentPath,
        List<ImportedFolder> folders,
        List<ImportedRequest> requests,
        List<ImportWarning> warnings)
    {
        foreach (JsonElement item in itemsArray.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object)
            {
                continue;
            }

            string name = GetString(item, "name") ?? "Untitled";

            if (item.TryGetProperty("item", out JsonElement children) && children.ValueKind == JsonValueKind.Array)
            {
                string folderPath = string.IsNullOrEmpty(parentPath) ? name : $"{parentPath}/{name}";
                AuthDefinition? folderAuth = item.TryGetProperty("auth", out JsonElement fAuth)
                    ? ParseAuth(fAuth, warnings, folderPath)
                    : null;

                folders.Add(new ImportedFolder(name, folderPath, folderAuth));
                WalkItems(children, folderPath, folders, requests, warnings);
                continue;
            }

            if (item.TryGetProperty("request", out JsonElement reqEl) && reqEl.ValueKind == JsonValueKind.Object)
            {
                RequestDefinition parsed = ParseRequest(name, reqEl, warnings, string.IsNullOrEmpty(parentPath) ? name : $"{parentPath}/{name}");
                requests.Add(new ImportedRequest(parentPath, parsed));
            }
        }
    }

    private static RequestDefinition ParseRequest(
        string name,
        JsonElement reqEl,
        List<ImportWarning> warnings,
        string path)
    {
        string method = (GetString(reqEl, "method") ?? "GET").ToUpperInvariant();
        string urlTemplate = string.Empty;
        var queryParams = new List<KeyValueEntry>();
        var pathParams = new List<KeyValueEntry>();

        if (reqEl.TryGetProperty("url", out JsonElement urlEl))
        {
            if (urlEl.ValueKind == JsonValueKind.String)
            {
                urlTemplate = urlEl.GetString() ?? string.Empty;
            }
            else if (urlEl.ValueKind == JsonValueKind.Object)
            {
                urlTemplate = GetString(urlEl, "raw") ?? BuildUrlFromObject(urlEl);

                if (urlEl.TryGetProperty("query", out JsonElement queryEl) && queryEl.ValueKind == JsonValueKind.Array)
                {
                    foreach (JsonElement q in queryEl.EnumerateArray())
                    {
                        string? key = GetString(q, "key");
                        if (string.IsNullOrEmpty(key))
                        {
                            continue;
                        }

                        string val = GetString(q, "value") ?? string.Empty;
                        bool enabled = !q.TryGetProperty("disabled", out JsonElement dis) || dis.ValueKind != JsonValueKind.True;
                        queryParams.Add(new KeyValueEntry(key, val, enabled));
                    }
                }

                if (urlEl.TryGetProperty("variable", out JsonElement pVarEl) && pVarEl.ValueKind == JsonValueKind.Array)
                {
                    foreach (JsonElement v in pVarEl.EnumerateArray())
                    {
                        string? key = GetString(v, "key");
                        if (string.IsNullOrEmpty(key))
                        {
                            continue;
                        }

                        pathParams.Add(new KeyValueEntry(key, GetString(v, "value") ?? string.Empty, true));
                    }
                }
            }
        }

        // Strip inline query from urlTemplate when explicit query params are present.
        if (queryParams.Count > 0)
        {
            int qIndex = urlTemplate.IndexOf('?');
            if (qIndex >= 0)
            {
                urlTemplate = urlTemplate[..qIndex];
            }
        }

        var headers = new List<KeyValueEntry>();
        if (reqEl.TryGetProperty("header", out JsonElement headersEl) && headersEl.ValueKind == JsonValueKind.Array)
        {
            foreach (JsonElement h in headersEl.EnumerateArray())
            {
                string? key = GetString(h, "key");
                if (string.IsNullOrEmpty(key))
                {
                    continue;
                }

                string val = GetString(h, "value") ?? string.Empty;
                bool enabled = !h.TryGetProperty("disabled", out JsonElement dis) || dis.ValueKind != JsonValueKind.True;
                headers.Add(new KeyValueEntry(key, val, enabled));
            }
        }

        HttpRequestBody body = reqEl.TryGetProperty("body", out JsonElement bodyEl)
            ? ParseBody(bodyEl, warnings, path)
            : HttpRequestBody.None;

        AuthDefinition? auth = reqEl.TryGetProperty("auth", out JsonElement authEl)
            ? ParseAuth(authEl, warnings, path)
            : null;

        return new RequestDefinition
        {
            Id = Guid.NewGuid().ToString(),
            Name = name,
            Method = method,
            UrlTemplate = urlTemplate,
            PathParams = pathParams,
            QueryParams = queryParams,
            Headers = headers,
            Body = body,
            Auth = auth
        };
    }

    private static string BuildUrlFromObject(JsonElement urlEl)
    {
        string protocol = GetString(urlEl, "protocol") ?? "https";
        string host = string.Empty;
        if (urlEl.TryGetProperty("host", out JsonElement hostEl))
        {
            host = hostEl.ValueKind == JsonValueKind.Array
                ? string.Join('.', hostEl.EnumerateArray().Select(e => e.GetString()))
                : hostEl.GetString() ?? string.Empty;
        }

        string path = string.Empty;
        if (urlEl.TryGetProperty("path", out JsonElement pathEl))
        {
            path = pathEl.ValueKind == JsonValueKind.Array
                ? string.Join('/', pathEl.EnumerateArray().Select(e => e.GetString()))
                : pathEl.GetString() ?? string.Empty;
        }

        return string.IsNullOrEmpty(path)
            ? $"{protocol}://{host}"
            : $"{protocol}://{host}/{path.TrimStart('/')}";
    }

    private static HttpRequestBody ParseBody(JsonElement bodyEl, List<ImportWarning> warnings, string path)
    {
        if (bodyEl.ValueKind != JsonValueKind.Object)
        {
            return HttpRequestBody.None;
        }

        string? mode = GetString(bodyEl, "mode");
        switch (mode)
        {
            case "raw":
                {
                    string raw = GetString(bodyEl, "raw") ?? string.Empty;
                    string? lang = null;
                    if (bodyEl.TryGetProperty("options", out JsonElement opts) &&
                        opts.TryGetProperty("raw", out JsonElement rawOpts))
                    {
                        lang = GetString(rawOpts, "language");
                    }

                    if (string.Equals(lang, "json", StringComparison.OrdinalIgnoreCase) ||
                        raw.TrimStart().StartsWith('{') ||
                        raw.TrimStart().StartsWith('['))
                    {
                        return new JsonBody(raw);
                    }

                    return new RawTextBody(raw, "text/plain");
                }

            case "urlencoded":
                {
                    var fields = new List<KeyValueEntry>();
                    if (bodyEl.TryGetProperty("urlencoded", out JsonElement list) && list.ValueKind == JsonValueKind.Array)
                    {
                        foreach (JsonElement f in list.EnumerateArray())
                        {
                            string? key = GetString(f, "key");
                            if (string.IsNullOrEmpty(key))
                            {
                                continue;
                            }

                            bool enabled = !f.TryGetProperty("disabled", out JsonElement dis) || dis.ValueKind != JsonValueKind.True;
                            fields.Add(new KeyValueEntry(key, GetString(f, "value") ?? string.Empty, enabled));
                        }
                    }

                    return new FormUrlEncodedBody(fields);
                }

            case "formdata":
                {
                    var parts = new List<MultipartField>();
                    if (bodyEl.TryGetProperty("formdata", out JsonElement list) && list.ValueKind == JsonValueKind.Array)
                    {
                        foreach (JsonElement f in list.EnumerateArray())
                        {
                            string? key = GetString(f, "key");
                            if (string.IsNullOrEmpty(key))
                            {
                                continue;
                            }

                            bool enabled = !f.TryGetProperty("disabled", out JsonElement dis) || dis.ValueKind != JsonValueKind.True;
                            string? type = GetString(f, "type");
                            if (string.Equals(type, "file", StringComparison.OrdinalIgnoreCase))
                            {
                                string src = GetString(f, "src") ?? string.Empty;
                                parts.Add(new MultipartFileField(key, src, null, enabled));
                            }
                            else
                            {
                                parts.Add(new MultipartTextField(key, GetString(f, "value") ?? string.Empty, enabled));
                            }
                        }
                    }

                    return new MultipartFormDataBody(parts);
                }

            case null:
            case "":
                return HttpRequestBody.None;

            default:
                warnings.Add(new ImportWarning("unsupportedBodyMode", $"Postman body mode '{mode}' is not directly supported and was skipped.", path));
                return HttpRequestBody.None;
        }
    }

    private static AuthDefinition? ParseAuth(JsonElement authEl, List<ImportWarning> warnings, string path)
    {
        if (authEl.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        string? type = GetString(authEl, "type");
        if (string.IsNullOrWhiteSpace(type))
        {
            return null;
        }

        switch (type.ToLowerInvariant())
        {
            case "noauth":
                return AuthDefinition.None;

            case "bearer":
                return new AuthDefinition
                {
                    Type = AuthType.Bearer,
                    Token = ReadAuthParam(authEl, "bearer", "token") ?? string.Empty,
                    Prefix = "Bearer"
                };

            case "basic":
                return AuthDefinition.CreateBasic(
                    ReadAuthParam(authEl, "basic", "username") ?? string.Empty,
                    ReadAuthParam(authEl, "basic", "password") ?? string.Empty);

            case "apikey":
                {
                    string placementRaw = ReadAuthParam(authEl, "apikey", "in") ?? "header";
                    return new AuthDefinition
                    {
                        Type = AuthType.ApiKey,
                        Key = ReadAuthParam(authEl, "apikey", "key") ?? string.Empty,
                        Value = ReadAuthParam(authEl, "apikey", "value") ?? string.Empty,
                        Placement = string.Equals(placementRaw, "query", StringComparison.OrdinalIgnoreCase)
                            ? ApiKeyPlacement.Query
                            : ApiKeyPlacement.Header
                    };
                }

            default:
                warnings.Add(new ImportWarning("unsupportedAuthType", $"Postman auth type '{type}' was skipped.", path));
                return null;
        }
    }

    private static string? ReadAuthParam(JsonElement authEl, string arrayName, string keyName)
    {
        if (!authEl.TryGetProperty(arrayName, out JsonElement list) || list.ValueKind != JsonValueKind.Array)
        {
            return null;
        }

        foreach (JsonElement item in list.EnumerateArray())
        {
            if (string.Equals(GetString(item, "key"), keyName, StringComparison.OrdinalIgnoreCase))
            {
                return GetString(item, "value");
            }
        }

        return null;
    }

    private static string? GetString(JsonElement obj, string propertyName)
    {
        if (obj.ValueKind == JsonValueKind.Object &&
            obj.TryGetProperty(propertyName, out JsonElement el) &&
            el.ValueKind == JsonValueKind.String)
        {
            return el.GetString();
        }

        return null;
    }
}

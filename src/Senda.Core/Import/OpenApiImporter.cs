using System.Text.Json;
using Senda.Core.Domain;

namespace Senda.Core.Import;

public static class OpenApiImporter
{
    private static readonly JsonSerializerOptions IndentedJsonOptions = new() { WriteIndented = true };
    private static readonly HashSet<string> HttpMethods = new(StringComparer.OrdinalIgnoreCase)
    {
        "get", "post", "put", "patch", "delete", "head", "options"
    };

    public static ImportPreviewResult Import(JsonElement root)
    {
        var warnings = new List<ImportWarning>();
        var foldersByName = new Dictionary<string, ImportedFolder>(StringComparer.OrdinalIgnoreCase);
        var requests = new List<ImportedRequest>();
        var variables = new List<VariableDefinition>();

        string title = "OpenAPI Import";
        if (root.TryGetProperty("info", out JsonElement infoEl) && infoEl.ValueKind == JsonValueKind.Object)
        {
            title = GetString(infoEl, "title") ?? title;
        }

        string baseUrl = "https://api.example.com";
        if (root.TryGetProperty("servers", out JsonElement serversEl) &&
            serversEl.ValueKind == JsonValueKind.Array &&
            serversEl.GetArrayLength() > 0)
        {
            string? firstUrl = GetString(serversEl[0], "url");
            if (!string.IsNullOrWhiteSpace(firstUrl))
            {
                baseUrl = firstUrl.TrimEnd('/');
                variables.Add(new VariableDefinition("baseUrl", baseUrl, IsSecret: false, Enabled: true));
            }
        }

        Dictionary<string, AuthDefinition> securitySchemes = ParseSecuritySchemes(root, warnings);

        if (root.TryGetProperty("paths", out JsonElement pathsEl) && pathsEl.ValueKind == JsonValueKind.Object)
        {
            foreach (JsonProperty pathProp in pathsEl.EnumerateObject())
            {
                string route = pathProp.Name;
                if (pathProp.Value.ValueKind != JsonValueKind.Object)
                {
                    continue;
                }

                List<JsonElement> pathParameters = [];
                if (pathProp.Value.TryGetProperty("parameters", out JsonElement pParams) &&
                    pParams.ValueKind == JsonValueKind.Array)
                {
                    pathParameters.AddRange(pParams.EnumerateArray());
                }

                foreach (JsonProperty opProp in pathProp.Value.EnumerateObject())
                {
                    if (!HttpMethods.Contains(opProp.Name) || opProp.Value.ValueKind != JsonValueKind.Object)
                    {
                        continue;
                    }

                    JsonElement op = opProp.Value;
                    string method = opProp.Name.ToUpperInvariant();
                    string opName = GetString(op, "summary")
                        ?? GetString(op, "operationId")
                        ?? $"{method} {route}";

                    string folderName = string.Empty;
                    if (op.TryGetProperty("tags", out JsonElement tagsEl) &&
                        tagsEl.ValueKind == JsonValueKind.Array &&
                        tagsEl.GetArrayLength() > 0)
                    {
                        folderName = tagsEl[0].GetString() ?? string.Empty;
                        if (!string.IsNullOrWhiteSpace(folderName) && !foldersByName.ContainsKey(folderName))
                        {
                            foldersByName[folderName] = new ImportedFolder(folderName, folderName);
                        }
                    }

                    string normalizedRoute = ConvertOpenApiPathParams(route);
                    string urlTemplate = variables.Count > 0
                        ? $"{{{{baseUrl}}}}{normalizedRoute}"
                        : $"{baseUrl}{normalizedRoute}";

                    var pathParams = new List<KeyValueEntry>();
                    var queryParams = new List<KeyValueEntry>();
                    var headers = new List<KeyValueEntry>();

                    IEnumerable<JsonElement> allParams = pathParameters;
                    if (op.TryGetProperty("parameters", out JsonElement opParams) &&
                        opParams.ValueKind == JsonValueKind.Array)
                    {
                        allParams = pathParameters.Concat(opParams.EnumerateArray());
                    }

                    foreach (JsonElement rawParam in allParams)
                    {
                        JsonElement param = ResolveRef(root, rawParam);
                        string? pName = GetString(param, "name");
                        string? pIn = GetString(param, "in");
                        if (string.IsNullOrWhiteSpace(pName) || string.IsNullOrWhiteSpace(pIn))
                        {
                            continue;
                        }

                        string exampleVal = ExtractParameterExample(root, param);
                        bool required = param.TryGetProperty("required", out JsonElement reqFlag) && reqFlag.ValueKind == JsonValueKind.True;

                        switch (pIn.ToLowerInvariant())
                        {
                            case "path":
                                pathParams.Add(new KeyValueEntry(pName, exampleVal, true));
                                break;
                            case "query":
                                queryParams.Add(new KeyValueEntry(pName, exampleVal, required));
                                break;
                            case "header":
                                headers.Add(new KeyValueEntry(pName, exampleVal, required));
                                break;
                        }
                    }

                    HttpRequestBody body = HttpRequestBody.None;
                    if (op.TryGetProperty("requestBody", out JsonElement rawBody))
                    {
                        body = ParseRequestBody(root, rawBody, headers, warnings, $"{method} {route}");
                    }

                    AuthDefinition? auth = ResolveOperationAuth(root, op, securitySchemes);

                    requests.Add(new ImportedRequest(
                        folderName,
                        new RequestDefinition
                        {
                            Id = Guid.NewGuid().ToString(),
                            Name = opName,
                            Method = method,
                            UrlTemplate = urlTemplate,
                            PathParams = pathParams,
                            QueryParams = queryParams,
                            Headers = headers,
                            Body = body,
                            Auth = auth
                        }));
                }
            }
        }

        ImportedEnvironment? env = variables.Count > 0
            ? new ImportedEnvironment(title, variables)
            : null;

        return new ImportPreviewResult
        {
            IsSuccess = true,
            DetectedFormat = ImportFormat.OpenApi3Json,
            SourceName = title,
            Folders = [.. foldersByName.Values],
            Requests = requests,
            Environment = env,
            Variables = variables,
            Warnings = warnings
        };
    }

    private static Dictionary<string, AuthDefinition> ParseSecuritySchemes(
        JsonElement root,
        List<ImportWarning> warnings)
    {
        var map = new Dictionary<string, AuthDefinition>(StringComparer.Ordinal);
        if (!root.TryGetProperty("components", out JsonElement comps) ||
            !comps.TryGetProperty("securitySchemes", out JsonElement schemes) ||
            schemes.ValueKind != JsonValueKind.Object)
        {
            return map;
        }

        foreach (JsonProperty prop in schemes.EnumerateObject())
        {
            JsonElement scheme = ResolveRef(root, prop.Value);
            string? type = GetString(scheme, "type");
            if (string.IsNullOrWhiteSpace(type))
            {
                continue;
            }

            switch (type.ToLowerInvariant())
            {
                case "http":
                    {
                        string schemeName = GetString(scheme, "scheme") ?? string.Empty;
                        if (string.Equals(schemeName, "bearer", StringComparison.OrdinalIgnoreCase))
                        {
                            map[prop.Name] = new AuthDefinition { Type = AuthType.Bearer, Token = "{{token}}", Prefix = "Bearer" };
                        }
                        else if (string.Equals(schemeName, "basic", StringComparison.OrdinalIgnoreCase))
                        {
                            map[prop.Name] = AuthDefinition.CreateBasic("{{username}}", "{{password}}");
                        }
                        break;
                    }

                case "apikey":
                    {
                        string placement = GetString(scheme, "in") ?? "header";
                        map[prop.Name] = new AuthDefinition
                        {
                            Type = AuthType.ApiKey,
                            Key = GetString(scheme, "name") ?? "X-Api-Key",
                            Value = "{{apiKey}}",
                            Placement = string.Equals(placement, "query", StringComparison.OrdinalIgnoreCase)
                                ? ApiKeyPlacement.Query
                                : ApiKeyPlacement.Header
                        };
                        break;
                    }

                case "oauth2":
                    {
                        if (scheme.TryGetProperty("flows", out JsonElement flows) &&
                            flows.TryGetProperty("clientCredentials", out JsonElement cc))
                        {
                            map[prop.Name] = new AuthDefinition
                            {
                                Type = AuthType.OAuth2ClientCredentials,
                                TokenUrl = GetString(cc, "tokenUrl") ?? string.Empty,
                                ClientId = "{{clientId}}",
                                ClientSecret = "{{clientSecret}}",
                                Scope = cc.TryGetProperty("scopes", out JsonElement scopes) && scopes.ValueKind == JsonValueKind.Object
                                    ? string.Join(' ', scopes.EnumerateObject().Select(p => p.Name))
                                    : null
                            };
                        }
                        else
                        {
                            warnings.Add(new ImportWarning("unsupportedOAuthFlow", $"Security scheme '{prop.Name}' uses an OAuth2 flow other than clientCredentials.", prop.Name));
                        }
                        break;
                    }
            }
        }

        return map;
    }

    private static AuthDefinition? ResolveOperationAuth(
        JsonElement root,
        JsonElement op,
        Dictionary<string, AuthDefinition> schemes)
    {
        if (schemes.Count == 0)
        {
            return null;
        }

        JsonElement secEl;
        if (op.TryGetProperty("security", out secEl) && secEl.ValueKind == JsonValueKind.Array)
        {
            if (secEl.GetArrayLength() == 0)
            {
                return AuthDefinition.None;
            }
        }
        else if (!root.TryGetProperty("security", out secEl) || secEl.ValueKind != JsonValueKind.Array)
        {
            return null;
        }

        foreach (JsonElement reqObj in secEl.EnumerateArray())
        {
            if (reqObj.ValueKind != JsonValueKind.Object)
            {
                continue;
            }

            foreach (JsonProperty prop in reqObj.EnumerateObject())
            {
                if (schemes.TryGetValue(prop.Name, out AuthDefinition? auth))
                {
                    return auth;
                }
            }
        }

        return null;
    }

    private static HttpRequestBody ParseRequestBody(
        JsonElement root,
        JsonElement rawBody,
        List<KeyValueEntry> headers,
        List<ImportWarning> warnings,
        string path)
    {
        JsonElement bodyEl = ResolveRef(root, rawBody);
        if (!bodyEl.TryGetProperty("content", out JsonElement contentEl) || contentEl.ValueKind != JsonValueKind.Object)
        {
            return HttpRequestBody.None;
        }

        if (contentEl.TryGetProperty("application/json", out JsonElement jsonMedia))
        {
            string exampleJson = ExtractMediaExample(root, jsonMedia);
            if (!headers.Any(h => string.Equals(h.Key, "Content-Type", StringComparison.OrdinalIgnoreCase)))
            {
                headers.Add(new KeyValueEntry("Content-Type", "application/json", true));
            }

            return new JsonBody(exampleJson);
        }

        foreach (JsonProperty mediaProp in contentEl.EnumerateObject())
        {
            string example = ExtractMediaExample(root, mediaProp.Value);
            return new RawTextBody(example, mediaProp.Name);
        }

        warnings.Add(new ImportWarning("emptyRequestBody", "OpenAPI requestBody had no media content.", path));
        return HttpRequestBody.None;
    }

    private static string ExtractMediaExample(JsonElement root, JsonElement mediaEl)
    {
        if (mediaEl.TryGetProperty("example", out JsonElement exampleEl))
        {
            return exampleEl.GetRawText();
        }

        if (mediaEl.TryGetProperty("examples", out JsonElement examplesEl) && examplesEl.ValueKind == JsonValueKind.Object)
        {
            foreach (JsonProperty p in examplesEl.EnumerateObject())
            {
                JsonElement ex = ResolveRef(root, p.Value);
                if (ex.TryGetProperty("value", out JsonElement val))
                {
                    return val.GetRawText();
                }
            }
        }

        if (mediaEl.TryGetProperty("schema", out JsonElement schemaEl))
        {
            object? generated = GenerateExampleFromSchema(root, schemaEl, 0);
            if (generated is not null)
            {
                return JsonSerializer.Serialize(generated, IndentedJsonOptions);
            }
        }

        return "{}";
    }

    private static object? GenerateExampleFromSchema(JsonElement root, JsonElement rawSchema, int depth)
    {
        if (depth > 5)
        {
            return null;
        }

        JsonElement schema = ResolveRef(root, rawSchema);
        if (schema.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        if (schema.TryGetProperty("example", out JsonElement ex))
        {
            return JsonElementToObject(ex);
        }

        string? type = GetString(schema, "type");
        if (type == "object" || schema.TryGetProperty("properties", out _))
        {
            var dict = new Dictionary<string, object?>(StringComparer.Ordinal);
            if (schema.TryGetProperty("properties", out JsonElement props) && props.ValueKind == JsonValueKind.Object)
            {
                foreach (JsonProperty prop in props.EnumerateObject())
                {
                    dict[prop.Name] = GenerateExampleFromSchema(root, prop.Value, depth + 1);
                }
            }

            return dict;
        }

        if (type == "array")
        {
            if (schema.TryGetProperty("items", out JsonElement items))
            {
                object? item = GenerateExampleFromSchema(root, items, depth + 1);
                return item is null ? Array.Empty<object>() : new[] { item };
            }

            return Array.Empty<object>();
        }

        return type switch
        {
            "string" => GetString(schema, "format") == "email" ? "user@example.com" : "string",
            "integer" => 0,
            "number" => 0.0,
            "boolean" => false,
            _ => null
        };
    }

    private static object? JsonElementToObject(JsonElement el) => el.ValueKind switch
    {
        JsonValueKind.String => el.GetString(),
        JsonValueKind.Number => el.TryGetInt64(out long l) ? l : el.GetDouble(),
        JsonValueKind.True => true,
        JsonValueKind.False => false,
        JsonValueKind.Array => el.EnumerateArray().Select(JsonElementToObject).ToArray(),
        JsonValueKind.Object => el.EnumerateObject().ToDictionary(p => p.Name, p => JsonElementToObject(p.Value), StringComparer.Ordinal),
        _ => null
    };

    private static string ExtractParameterExample(JsonElement root, JsonElement param)
    {
        if (param.TryGetProperty("example", out JsonElement ex))
        {
            return ex.ValueKind == JsonValueKind.String ? ex.GetString() ?? string.Empty : ex.GetRawText();
        }

        if (param.TryGetProperty("schema", out JsonElement schemaEl))
        {
            JsonElement schema = ResolveRef(root, schemaEl);
            if (schema.TryGetProperty("example", out JsonElement sEx))
            {
                return sEx.ValueKind == JsonValueKind.String ? sEx.GetString() ?? string.Empty : sEx.GetRawText();
            }

            if (schema.TryGetProperty("default", out JsonElement def))
            {
                return def.ValueKind == JsonValueKind.String ? def.GetString() ?? string.Empty : def.GetRawText();
            }
        }

        return string.Empty;
    }

    private static JsonElement ResolveRef(JsonElement root, JsonElement element)
    {
        int hops = 0;
        JsonElement current = element;
        while (hops < 8 &&
               current.ValueKind == JsonValueKind.Object &&
               current.TryGetProperty("$ref", out JsonElement refEl) &&
               refEl.ValueKind == JsonValueKind.String)
        {
            string? refPath = refEl.GetString();
            if (string.IsNullOrWhiteSpace(refPath) || !refPath.StartsWith("#/", StringComparison.Ordinal))
            {
                break;
            }

            string[] segments = refPath[2..].Split('/');
            JsonElement cursor = root;
            bool found = true;
            foreach (string seg in segments)
            {
                string unescaped = seg.Replace("~1", "/", StringComparison.Ordinal).Replace("~0", "~", StringComparison.Ordinal);
                if (cursor.ValueKind != JsonValueKind.Object || !cursor.TryGetProperty(unescaped, out JsonElement next))
                {
                    found = false;
                    break;
                }

                cursor = next;
            }

            if (!found)
            {
                break;
            }

            current = cursor;
            hops++;
        }

        return current;
    }

    private static string ConvertOpenApiPathParams(string route)
    {
        return System.Text.RegularExpressions.Regex.Replace(
            route,
            @"\{([^{}]+)\}",
            static m => $":{m.Groups[1].Value}");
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

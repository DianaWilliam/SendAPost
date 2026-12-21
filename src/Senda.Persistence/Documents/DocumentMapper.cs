using Senda.Core.Domain;

namespace Senda.Persistence.Documents;

public static class DocumentMapper
{
    public static SortedDictionary<string, string> ExtractSecrets(IReadOnlyList<VariableDefinition> variables)
    {
        ArgumentNullException.ThrowIfNull(variables);

        var secrets = new SortedDictionary<string, string>(StringComparer.Ordinal);
        var enabledKeys = new HashSet<string>(StringComparer.Ordinal);

        foreach (VariableDefinition variable in variables)
        {
            if (!variable.IsSecret || string.IsNullOrEmpty(variable.Key))
            {
                continue;
            }

            if (variable.Enabled)
            {
                secrets[variable.Key] = variable.Value;
                enabledKeys.Add(variable.Key);
            }
            else if (!enabledKeys.Contains(variable.Key))
            {
                secrets[variable.Key] = variable.Value;
            }
        }

        return secrets;
    }

    public static WorkspaceDocument ToDocument(WorkspaceConfig config)
    {
        ArgumentNullException.ThrowIfNull(config);

        return new WorkspaceDocument
        {
            SchemaVersion = SchemaConstants.CurrentSchemaVersion,
            Id = config.Id,
            Name = config.Name,
            DefaultTransport = config.DefaultTransport is null ? null : ToDocument(config.DefaultTransport),
            Variables = config.Variables.Select(ToSanitizedDocument).ToArray()
        };
    }

    public static WorkspaceConfig ToDomain(
        WorkspaceDocument document,
        IReadOnlyDictionary<string, string>? secrets)
    {
        ArgumentNullException.ThrowIfNull(document);

        if (string.IsNullOrWhiteSpace(document.Id))
        {
            throw new FormatException("Workspace document is missing required 'id'.");
        }

        if (string.IsNullOrWhiteSpace(document.Name))
        {
            throw new FormatException("Workspace document is missing required 'name'.");
        }

        return new WorkspaceConfig
        {
            Id = document.Id,
            Name = document.Name,
            DefaultTransport = document.DefaultTransport is null ? null : ToDomain(document.DefaultTransport),
            Variables = ToDomainVariables(document.Variables, secrets)
        };
    }

    public static EnvironmentDocument ToDocument(EnvironmentDefinition environment)
    {
        ArgumentNullException.ThrowIfNull(environment);

        return new EnvironmentDocument
        {
            SchemaVersion = SchemaConstants.CurrentSchemaVersion,
            Id = environment.Id,
            Name = environment.Name,
            Variables = environment.Variables.Select(ToSanitizedDocument).ToArray()
        };
    }

    public static EnvironmentDefinition ToDomain(
        EnvironmentDocument document,
        IReadOnlyDictionary<string, string>? secrets)
    {
        ArgumentNullException.ThrowIfNull(document);

        if (string.IsNullOrWhiteSpace(document.Id))
        {
            throw new FormatException("Environment document is missing required 'id'.");
        }

        if (string.IsNullOrWhiteSpace(document.Name))
        {
            throw new FormatException("Environment document is missing required 'name'.");
        }

        return new EnvironmentDefinition
        {
            Id = document.Id,
            Name = document.Name,
            Variables = ToDomainVariables(document.Variables, secrets)
        };
    }

    public static FolderDocument ToDocument(FolderDefinition folder)
    {
        ArgumentNullException.ThrowIfNull(folder);

        return new FolderDocument
        {
            SchemaVersion = SchemaConstants.CurrentSchemaVersion,
            Id = folder.Id,
            Name = folder.Name,
            ItemOrder = [.. folder.ItemOrder]
        };
    }

    public static FolderDefinition ToDomain(FolderDocument document, string relativePath)
    {
        ArgumentNullException.ThrowIfNull(document);
        ArgumentNullException.ThrowIfNull(relativePath);

        if (string.IsNullOrWhiteSpace(document.Id))
        {
            throw new FormatException("Folder document is missing required 'id'.");
        }

        if (string.IsNullOrWhiteSpace(document.Name))
        {
            throw new FormatException("Folder document is missing required 'name'.");
        }

        return new FolderDefinition
        {
            Id = document.Id,
            Name = document.Name,
            RelativePath = relativePath,
            ItemOrder = document.ItemOrder is null ? [] : [.. document.ItemOrder]
        };
    }

    public static RequestDocument ToDocument(RequestDefinition request)
    {
        ArgumentNullException.ThrowIfNull(request);

        return new RequestDocument
        {
            SchemaVersion = SchemaConstants.CurrentSchemaVersion,
            Id = request.Id,
            Name = request.Name,
            Method = request.Method,
            UrlTemplate = request.UrlTemplate,
            QueryParams = request.QueryParams.Select(ToDocument).ToArray(),
            Headers = request.Headers.Select(ToDocument).ToArray(),
            Body = ToDocument(request.Body),
            Transport = request.Transport is null ? null : ToDocument(request.Transport)
        };
    }

    public static RequestDefinition ToDomain(RequestDocument document)
    {
        ArgumentNullException.ThrowIfNull(document);

        if (string.IsNullOrWhiteSpace(document.Id))
        {
            throw new FormatException("Request document is missing required 'id'.");
        }

        if (string.IsNullOrWhiteSpace(document.Name))
        {
            throw new FormatException("Request document is missing required 'name'.");
        }

        if (document.UrlTemplate is null)
        {
            throw new FormatException("Request document is missing required 'urlTemplate'.");
        }

        string method = string.IsNullOrWhiteSpace(document.Method) ? "GET" : document.Method;

        return new RequestDefinition
        {
            Id = document.Id,
            Name = document.Name,
            Method = method,
            UrlTemplate = document.UrlTemplate,
            QueryParams = document.QueryParams?.Select(ToDomain).ToArray() ?? [],
            Headers = document.Headers?.Select(ToDomain).ToArray() ?? [],
            Body = document.Body is null ? HttpRequestBody.None : ToDomain(document.Body),
            Transport = document.Transport is null ? null : ToDomain(document.Transport)
        };
    }

    public static GlobalConfigDocument ToDocument(GlobalConfig config)
    {
        ArgumentNullException.ThrowIfNull(config);

        return new GlobalConfigDocument
        {
            SchemaVersion = SchemaConstants.CurrentSchemaVersion,
            Variables = config.Variables.Select(ToSanitizedDocument).ToArray(),
            RecentWorkspaces = config.RecentWorkspaces
                .Select(r => new RecentWorkspaceDocument
                {
                    Name = r.Name,
                    RootPath = r.RootPath,
                    LastOpenedAtUtc = r.LastOpenedAtUtc
                })
                .ToArray(),
            LastActiveWorkspacePath = config.LastActiveWorkspacePath
        };
    }

    public static GlobalConfig ToDomain(
        GlobalConfigDocument document,
        IReadOnlyDictionary<string, string>? secrets)
    {
        ArgumentNullException.ThrowIfNull(document);

        return new GlobalConfig
        {
            Variables = ToDomainVariables(document.Variables, secrets),
            RecentWorkspaces = document.RecentWorkspaces?
                .Select(r => new RecentWorkspaceEntry(r.Name, r.RootPath, r.LastOpenedAtUtc))
                .ToArray() ?? [],
            LastActiveWorkspacePath = string.IsNullOrWhiteSpace(document.LastActiveWorkspacePath)
                ? null
                : document.LastActiveWorkspacePath
        };
    }

    private static VariableEntryDocument ToSanitizedDocument(VariableDefinition variable)
    {
        return new VariableEntryDocument
        {
            Key = variable.Key,
            Value = variable.IsSecret ? null : variable.Value,
            IsSecret = variable.IsSecret,
            Enabled = variable.Enabled,
            Description = variable.Description
        };
    }

    private static VariableDefinition[] ToDomainVariables(
        IReadOnlyList<VariableEntryDocument>? documents,
        IReadOnlyDictionary<string, string>? secrets)
    {
        if (documents is null || documents.Count == 0)
        {
            return [];
        }

        var result = new VariableDefinition[documents.Count];
        for (int i = 0; i < documents.Count; i++)
        {
            VariableEntryDocument doc = documents[i];
            string value = doc.IsSecret
                ? (secrets is not null && secrets.TryGetValue(doc.Key, out string? secretValue) ? secretValue : string.Empty)
                : (doc.Value ?? string.Empty);

            result[i] = new VariableDefinition(
                doc.Key,
                value,
                doc.IsSecret,
                doc.Enabled,
                doc.Description);
        }

        return result;
    }

    private static KeyValueEntryDocument ToDocument(KeyValueEntry entry)
    {
        return new KeyValueEntryDocument
        {
            Key = entry.Key,
            Value = entry.Value,
            Enabled = entry.Enabled,
            Description = entry.Description
        };
    }

    private static KeyValueEntry ToDomain(KeyValueEntryDocument document)
    {
        return new KeyValueEntry(
            document.Key,
            document.Value,
            document.Enabled,
            document.Description);
    }

    private static TransportProfileDocument ToDocument(TransportProfile profile)
    {
        return new TransportProfileDocument
        {
            VerifySsl = profile.VerifySsl,
            FollowRedirects = profile.FollowRedirects,
            MaxRedirects = profile.MaxRedirects,
            TimeoutMs = (int)Math.Clamp(profile.Timeout.TotalMilliseconds, 0, int.MaxValue),
            ProxyUri = profile.ProxyUri?.ToString(),
            UseCookies = profile.UseCookies
        };
    }

    private static TransportProfile ToDomain(TransportProfileDocument document)
    {
        Uri? proxyUri = null;
        if (!string.IsNullOrWhiteSpace(document.ProxyUri))
        {
            if (!Uri.TryCreate(document.ProxyUri, UriKind.Absolute, out proxyUri))
            {
                throw new FormatException($"Invalid proxy URI in transport profile: '{document.ProxyUri}'.");
            }
        }

        if (document.MaxRedirects < 0)
        {
            throw new FormatException($"Invalid maxRedirects in transport profile: {document.MaxRedirects}.");
        }

        if (document.TimeoutMs < 0)
        {
            throw new FormatException($"Invalid timeoutMs in transport profile: {document.TimeoutMs}.");
        }

        return new TransportProfile
        {
            VerifySsl = document.VerifySsl,
            FollowRedirects = document.FollowRedirects,
            MaxRedirects = document.MaxRedirects,
            Timeout = TimeSpan.FromMilliseconds(document.TimeoutMs),
            ProxyUri = proxyUri,
            UseCookies = document.UseCookies
        };
    }

    private static RequestBodyDocument ToDocument(HttpRequestBody body)
    {
        return body switch
        {
            NoneBody => new RequestBodyDocument { Type = "none" },
            RawTextBody raw => new RequestBodyDocument
            {
                Type = "raw",
                Content = raw.Content,
                ContentType = raw.ContentType
            },
            JsonBody json => new RequestBodyDocument
            {
                Type = "json",
                Content = json.Content
            },
            FormUrlEncodedBody form => new RequestBodyDocument
            {
                Type = "formUrlEncoded",
                Fields = form.Fields.Select(ToDocument).ToArray()
            },
            MultipartFormDataBody multipart => new RequestBodyDocument
            {
                Type = "multipart",
                Parts = multipart.Fields.Select(ToDocument).ToArray()
            },
            _ => throw new FormatException($"Unsupported request body type: '{body.GetType().Name}'.")
        };
    }

    private static HttpRequestBody ToDomain(RequestBodyDocument document)
    {
        string type = string.IsNullOrWhiteSpace(document.Type) ? "none" : document.Type.Trim();

        if (string.Equals(type, "none", StringComparison.OrdinalIgnoreCase))
        {
            return HttpRequestBody.None;
        }

        if (string.Equals(type, "raw", StringComparison.OrdinalIgnoreCase))
        {
            return new RawTextBody(
                document.Content ?? string.Empty,
                string.IsNullOrWhiteSpace(document.ContentType) ? "text/plain" : document.ContentType);
        }

        if (string.Equals(type, "json", StringComparison.OrdinalIgnoreCase))
        {
            return new JsonBody(document.Content ?? string.Empty);
        }

        if (string.Equals(type, "formUrlEncoded", StringComparison.OrdinalIgnoreCase))
        {
            KeyValueEntry[] fields = document.Fields?.Select(ToDomain).ToArray() ?? [];
            return new FormUrlEncodedBody(fields);
        }

        if (string.Equals(type, "multipart", StringComparison.OrdinalIgnoreCase))
        {
            MultipartField[] parts = document.Parts?.Select(ToDomain).ToArray() ?? [];
            return new MultipartFormDataBody(parts);
        }

        throw new FormatException($"Unsupported request body type: '{document.Type}'.");
    }

    private static MultipartFieldDocument ToDocument(MultipartField field)
    {
        return field switch
        {
            MultipartTextField text => new MultipartFieldDocument
            {
                Kind = "text",
                Name = text.Name,
                Value = text.Value,
                Enabled = text.Enabled,
                ContentType = text.ContentType
            },
            MultipartFileField file => new MultipartFieldDocument
            {
                Kind = "file",
                Name = file.Name,
                FilePath = NormalizeStoredFilePath(file.FilePath),
                FileName = file.FileName,
                Enabled = file.Enabled,
                ContentType = file.ContentType
            },
            _ => throw new FormatException($"Unsupported multipart field type: '{field.GetType().Name}'.")
        };
    }

    private static MultipartField ToDomain(MultipartFieldDocument document)
    {
        string kind = string.IsNullOrWhiteSpace(document.Kind) ? "text" : document.Kind.Trim();

        if (string.Equals(kind, "text", StringComparison.OrdinalIgnoreCase))
        {
            return new MultipartTextField(
                document.Name,
                document.Value ?? string.Empty,
                document.Enabled,
                document.ContentType);
        }

        if (string.Equals(kind, "file", StringComparison.OrdinalIgnoreCase))
        {
            return new MultipartFileField(
                document.Name,
                document.FilePath ?? string.Empty,
                document.FileName,
                document.Enabled,
                document.ContentType);
        }

        throw new FormatException($"Unsupported multipart field kind: '{document.Kind}'.");
    }

    private static string NormalizeStoredFilePath(string filePath)
    {
        if (string.IsNullOrEmpty(filePath) || Path.IsPathRooted(filePath))
        {
            return filePath;
        }

        return filePath.Replace('\\', '/');
    }
}

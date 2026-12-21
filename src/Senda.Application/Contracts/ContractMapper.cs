using Senda.Application.Ipc;
using Senda.Core.Domain;
using Senda.Persistence.Repositories;
using Senda.Persistence.Watching;

namespace Senda.Application.Contracts;

public static class ContractMapper
{
    public static WorkspaceSnapshotDto ToDto(
        WorkspaceSnapshot snapshot,
        IReadOnlyList<PersistenceDiagnostic> diagnostics,
        string? activeEnvironmentId)
    {
        ArgumentNullException.ThrowIfNull(snapshot);
        ArgumentNullException.ThrowIfNull(diagnostics);

        return new WorkspaceSnapshotDto
        {
            RootPath = snapshot.RootPath,
            Config = ToDto(snapshot.Config),
            ActiveEnvironmentId = activeEnvironmentId,
            Environments = snapshot.Environments
                .Select(item => new PersistedEnvironmentDto(item.RelativePath, ToDto(item.Value)))
                .ToArray(),
            Folders = snapshot.Folders
                .Select(item => new PersistedFolderDto(item.RelativePath, ToDto(item.Value)))
                .ToArray(),
            Requests = snapshot.Requests
                .Select(item => new PersistedRequestDto(item.RelativePath, ToDto(item.Value)))
                .ToArray(),
            Diagnostics = diagnostics.Select(ToDto).ToArray()
        };
    }

    public static WorkspaceChangedEventDto ToChangedEventDto(
        WorkspaceSnapshot snapshot,
        IReadOnlyList<PersistenceDiagnostic> diagnostics,
        string? activeEnvironmentId,
        WorkspaceChangeBatch? changeBatch)
    {
        ArgumentNullException.ThrowIfNull(snapshot);
        ArgumentNullException.ThrowIfNull(diagnostics);

        WorkspaceSnapshotDto workspaceDto = ToDto(snapshot, diagnostics, activeEnvironmentId);
        bool requiresFullReload = changeBatch?.RequiresFullReload ?? true;

        if (changeBatch is null || changeBatch.Changes.Count == 0)
        {
            return new WorkspaceChangedEventDto(snapshot.RootPath, requiresFullReload, [], workspaceDto);
        }

        var changedPaths = new List<string>(changeBatch.Changes.Count);
        var seen = new HashSet<string>(StringComparer.Ordinal);

        foreach (WorkspaceFileChange change in changeBatch.Changes)
        {
            if (!string.IsNullOrWhiteSpace(change.RelativePath) && seen.Add(change.RelativePath))
            {
                changedPaths.Add(change.RelativePath);
            }

            if (!string.IsNullOrWhiteSpace(change.OldRelativePath) && seen.Add(change.OldRelativePath))
            {
                changedPaths.Add(change.OldRelativePath);
            }
        }

        return new WorkspaceChangedEventDto(snapshot.RootPath, requiresFullReload, changedPaths, workspaceDto);
    }

    public static WorkspaceConfigDto ToDto(WorkspaceConfig config)
    {
        ArgumentNullException.ThrowIfNull(config);

        return new WorkspaceConfigDto(
            config.Id,
            config.Name,
            config.DefaultTransport is null ? null : ToDto(config.DefaultTransport),
            config.Variables.Select(ToMaskedDto).ToArray());
    }

    public static WorkspaceConfig ToDomain(
        WorkspaceConfigDto dto,
        IReadOnlyList<VariableDefinition>? existingVariables = null)
    {
        ArgumentNullException.ThrowIfNull(dto);

        if (string.IsNullOrWhiteSpace(dto.Id))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Workspace 'id' is required.");
        }

        if (string.IsNullOrWhiteSpace(dto.Name))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Workspace 'name' is required.");
        }

        return new WorkspaceConfig
        {
            Id = dto.Id.Trim(),
            Name = dto.Name.Trim(),
            DefaultTransport = dto.DefaultTransport is null ? null : ToDomain(dto.DefaultTransport),
            Variables = ToDomainVariables(dto.Variables, existingVariables)
        };
    }

    public static EnvironmentDto ToDto(EnvironmentDefinition environment)
    {
        ArgumentNullException.ThrowIfNull(environment);

        return new EnvironmentDto(
            environment.Id,
            environment.Name,
            environment.Variables.Select(ToMaskedDto).ToArray());
    }

    public static EnvironmentDefinition ToDomain(
        EnvironmentDto dto,
        IReadOnlyList<VariableDefinition>? existingVariables = null)
    {
        ArgumentNullException.ThrowIfNull(dto);

        if (string.IsNullOrWhiteSpace(dto.Id))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Environment 'id' is required.");
        }

        if (string.IsNullOrWhiteSpace(dto.Name))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Environment 'name' is required.");
        }

        return new EnvironmentDefinition
        {
            Id = dto.Id.Trim(),
            Name = dto.Name.Trim(),
            Variables = ToDomainVariables(dto.Variables, existingVariables)
        };
    }

    public static FolderDto ToDto(FolderDefinition folder)
    {
        ArgumentNullException.ThrowIfNull(folder);

        return new FolderDto(
            folder.Id,
            folder.Name,
            folder.RelativePath,
            [.. folder.ItemOrder]);
    }

    public static FolderDefinition ToDomain(FolderDto dto)
    {
        ArgumentNullException.ThrowIfNull(dto);

        if (string.IsNullOrWhiteSpace(dto.Id))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Folder 'id' is required.");
        }

        if (string.IsNullOrWhiteSpace(dto.Name))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Folder 'name' is required.");
        }

        return new FolderDefinition
        {
            Id = dto.Id.Trim(),
            Name = dto.Name.Trim(),
            RelativePath = dto.RelativePath ?? string.Empty,
            ItemOrder = dto.ItemOrder is null ? [] : [.. dto.ItemOrder]
        };
    }

    public static RequestDto ToDto(RequestDefinition request)
    {
        ArgumentNullException.ThrowIfNull(request);

        return new RequestDto
        {
            Id = request.Id,
            Name = request.Name,
            Method = request.Method,
            UrlTemplate = request.UrlTemplate,
            QueryParams = request.QueryParams.Select(ToDto).ToArray(),
            Headers = request.Headers.Select(ToDto).ToArray(),
            Body = ToDto(request.Body),
            Transport = request.Transport is null ? null : ToDto(request.Transport)
        };
    }

    public static RequestDefinition ToDomain(RequestDto dto)
    {
        ArgumentNullException.ThrowIfNull(dto);

        if (string.IsNullOrWhiteSpace(dto.Id))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Request 'id' is required.");
        }

        if (string.IsNullOrWhiteSpace(dto.Name))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Request 'name' is required.");
        }

        if (dto.UrlTemplate is null)
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Request 'urlTemplate' is required.");
        }

        return new RequestDefinition
        {
            Id = dto.Id.Trim(),
            Name = dto.Name.Trim(),
            Method = string.IsNullOrWhiteSpace(dto.Method) ? "GET" : dto.Method.Trim(),
            UrlTemplate = dto.UrlTemplate,
            QueryParams = dto.QueryParams?.Select(ToDomain).ToArray() ?? [],
            Headers = dto.Headers?.Select(ToDomain).ToArray() ?? [],
            Body = dto.Body is null ? HttpRequestBody.None : ToDomain(dto.Body),
            Transport = dto.Transport is null ? null : ToDomain(dto.Transport)
        };
    }

    public static GlobalConfigDto ToDto(GlobalConfig config)
    {
        ArgumentNullException.ThrowIfNull(config);

        return new GlobalConfigDto(
            config.Variables.Select(ToMaskedDto).ToArray(),
            config.RecentWorkspaces
                .Select(r => new RecentWorkspaceDto(r.Name, r.RootPath, r.LastOpenedAtUtc))
                .ToArray(),
            config.LastActiveWorkspacePath);
    }

    public static GlobalConfig ToDomain(
        GlobalConfigDto dto,
        IReadOnlyList<VariableDefinition>? existingVariables = null)
    {
        ArgumentNullException.ThrowIfNull(dto);

        return new GlobalConfig
        {
            Variables = ToDomainVariables(dto.Variables, existingVariables),
            RecentWorkspaces = dto.RecentWorkspaces?
                .Select(r => new RecentWorkspaceEntry(r.Name, r.RootPath, r.LastOpenedAtUtc))
                .ToArray() ?? [],
            LastActiveWorkspacePath = string.IsNullOrWhiteSpace(dto.LastActiveWorkspacePath)
                ? null
                : dto.LastActiveWorkspacePath
        };
    }

    public static VariableResolutionReportDto ToDto(VariableResolutionReport report)
    {
        ArgumentNullException.ThrowIfNull(report);

        return new VariableResolutionReportDto(
            report.ResolvedVariables
                .Select(v => new ResolvedVariableInfoDto(
                    v.Key,
                    v.SourceLayer.ToString(),
                    v.IsSecret,
                    v.ResolvedValuePreview))
                .ToArray(),
            [.. report.UnresolvedVariables],
            [.. report.CyclicVariables],
            [.. report.MaxDepthExceededVariables],
            report.HasWarnings);
    }

    public static DiagnosticDto ToDto(PersistenceDiagnostic diagnostic)
    {
        ArgumentNullException.ThrowIfNull(diagnostic);

        return new DiagnosticDto(
            diagnostic.RelativePath,
            diagnostic.Kind.ToString(),
            diagnostic.Message);
    }

    public static TransportProfileDto ToDto(TransportProfile profile)
    {
        ArgumentNullException.ThrowIfNull(profile);

        return new TransportProfileDto(
            profile.VerifySsl,
            profile.FollowRedirects,
            profile.MaxRedirects,
            (int)Math.Clamp(profile.Timeout.TotalMilliseconds, 0, int.MaxValue),
            profile.ProxyUri?.ToString(),
            profile.UseCookies);
    }

    public static TransportProfile ToDomain(TransportProfileDto dto)
    {
        ArgumentNullException.ThrowIfNull(dto);

        if (dto.MaxRedirects < 0)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Transport 'maxRedirects' must be non-negative (got {dto.MaxRedirects}).");
        }

        if (dto.TimeoutMs < 0)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Transport 'timeoutMs' must be non-negative (got {dto.TimeoutMs}).");
        }

        Uri? proxyUri = null;
        if (!string.IsNullOrWhiteSpace(dto.ProxyUri))
        {
            if (!Uri.TryCreate(dto.ProxyUri, UriKind.Absolute, out proxyUri))
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.InvalidParams,
                    $"Invalid proxy URI: '{dto.ProxyUri}'.");
            }
        }

        return new TransportProfile
        {
            VerifySsl = dto.VerifySsl,
            FollowRedirects = dto.FollowRedirects,
            MaxRedirects = dto.MaxRedirects,
            Timeout = TimeSpan.FromMilliseconds(dto.TimeoutMs),
            ProxyUri = proxyUri,
            UseCookies = dto.UseCookies
        };
    }

    private static VariableItemDto ToMaskedDto(VariableDefinition variable)
    {
        return new VariableItemDto(
            variable.Key,
            variable.IsSecret ? null : variable.Value,
            variable.IsSecret,
            !string.IsNullOrEmpty(variable.Value),
            variable.Enabled,
            variable.Description);
    }

    private static VariableDefinition[] ToDomainVariables(
        IReadOnlyList<VariableItemDto>? dtos,
        IReadOnlyList<VariableDefinition>? existingVariables)
    {
        if (dtos is null || dtos.Count == 0)
        {
            return [];
        }

        Dictionary<string, string>? existingSecrets = null;
        if (existingVariables is not null && existingVariables.Count > 0)
        {
            existingSecrets = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (VariableDefinition existing in existingVariables)
            {
                if (!existing.IsSecret || string.IsNullOrEmpty(existing.Key))
                {
                    continue;
                }

                if (existing.Enabled || !existingSecrets.ContainsKey(existing.Key))
                {
                    existingSecrets[existing.Key] = existing.Value;
                }
            }
        }

        var result = new VariableDefinition[dtos.Count];
        for (int i = 0; i < dtos.Count; i++)
        {
            VariableItemDto dto = dtos[i];
            string value;

            if (dto.IsSecret && dto.Value is null)
            {
                value = existingSecrets is not null && existingSecrets.TryGetValue(dto.Key, out string? existingValue)
                    ? existingValue
                    : string.Empty;
            }
            else
            {
                value = dto.Value ?? string.Empty;
            }

            result[i] = new VariableDefinition(
                dto.Key,
                value,
                dto.IsSecret,
                dto.Enabled,
                dto.Description);
        }

        return result;
    }

    private static KeyValueEntryDto ToDto(KeyValueEntry entry)
    {
        return new KeyValueEntryDto(
            entry.Key,
            entry.Value,
            entry.Enabled,
            entry.Description);
    }

    private static KeyValueEntry ToDomain(KeyValueEntryDto dto)
    {
        return new KeyValueEntry(
            dto.Key ?? string.Empty,
            dto.Value ?? string.Empty,
            dto.Enabled,
            dto.Description);
    }

    private static RequestBodyDto ToDto(HttpRequestBody body)
    {
        return body switch
        {
            NoneBody => new RequestBodyDto("none"),
            RawTextBody raw => new RequestBodyDto("raw", Content: raw.Content, ContentType: raw.ContentType),
            JsonBody json => new RequestBodyDto("json", Content: json.Content),
            FormUrlEncodedBody form => new RequestBodyDto(
                "formUrlEncoded",
                Fields: form.Fields.Select(ToDto).ToArray()),
            MultipartFormDataBody multipart => new RequestBodyDto(
                "multipart",
                Parts: multipart.Fields.Select(ToDto).ToArray()),
            _ => throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Unsupported request body type: '{body.GetType().Name}'.")
        };
    }

    private static HttpRequestBody ToDomain(RequestBodyDto dto)
    {
        string type = string.IsNullOrWhiteSpace(dto.Type) ? "none" : dto.Type.Trim();

        if (string.Equals(type, "none", StringComparison.OrdinalIgnoreCase))
        {
            return HttpRequestBody.None;
        }

        if (string.Equals(type, "raw", StringComparison.OrdinalIgnoreCase))
        {
            return new RawTextBody(
                dto.Content ?? string.Empty,
                string.IsNullOrWhiteSpace(dto.ContentType) ? "text/plain" : dto.ContentType);
        }

        if (string.Equals(type, "json", StringComparison.OrdinalIgnoreCase))
        {
            return new JsonBody(dto.Content ?? string.Empty);
        }

        if (string.Equals(type, "formUrlEncoded", StringComparison.OrdinalIgnoreCase))
        {
            KeyValueEntry[] fields = dto.Fields?.Select(ToDomain).ToArray() ?? [];
            return new FormUrlEncodedBody(fields);
        }

        if (string.Equals(type, "multipart", StringComparison.OrdinalIgnoreCase))
        {
            MultipartField[] parts = dto.Parts?.Select(ToDomain).ToArray() ?? [];
            return new MultipartFormDataBody(parts);
        }

        throw new ApplicationErrorException(
            IpcErrorCodes.InvalidParams,
            $"Unsupported request body type: '{dto.Type}'.");
    }

    private static MultipartFieldDto ToDto(MultipartField field)
    {
        return field switch
        {
            MultipartTextField text => new MultipartFieldDto(
                "text",
                text.Name,
                Value: text.Value,
                Enabled: text.Enabled,
                ContentType: text.ContentType),
            MultipartFileField file => new MultipartFieldDto(
                "file",
                file.Name,
                FilePath: file.FilePath,
                FileName: file.FileName,
                Enabled: file.Enabled,
                ContentType: file.ContentType),
            _ => throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Unsupported multipart field type: '{field.GetType().Name}'.")
        };
    }

    private static MultipartField ToDomain(MultipartFieldDto dto)
    {
        string kind = string.IsNullOrWhiteSpace(dto.Kind) ? "text" : dto.Kind.Trim();

        if (string.Equals(kind, "text", StringComparison.OrdinalIgnoreCase))
        {
            return new MultipartTextField(
                dto.Name ?? string.Empty,
                dto.Value ?? string.Empty,
                dto.Enabled,
                dto.ContentType);
        }

        if (string.Equals(kind, "file", StringComparison.OrdinalIgnoreCase))
        {
            return new MultipartFileField(
                dto.Name ?? string.Empty,
                dto.FilePath ?? string.Empty,
                dto.FileName,
                dto.Enabled,
                dto.ContentType);
        }

        throw new ApplicationErrorException(
            IpcErrorCodes.InvalidParams,
            $"Unsupported multipart field kind: '{dto.Kind}'.");
    }
}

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
            LoadScenarios = snapshot.LoadScenarios
                .Select(item => new PersistedLoadScenarioDto(item.RelativePath, ToDto(item.Value)))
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
            config.Variables.Select(ToMaskedDto).ToArray(),
            config.Auth is null ? null : ToDto(config.Auth));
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
            Variables = ToDomainVariables(dto.Variables, existingVariables),
            Auth = dto.Auth is null ? null : ToDomain(dto.Auth)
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
            [.. folder.ItemOrder],
            folder.Auth is null ? null : ToDto(folder.Auth));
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
            ItemOrder = dto.ItemOrder is null ? [] : [.. dto.ItemOrder],
            Auth = dto.Auth is null ? null : ToDomain(dto.Auth)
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
            PathParams = request.PathParams.Select(ToDto).ToArray(),
            QueryParams = request.QueryParams.Select(ToDto).ToArray(),
            Headers = request.Headers.Select(ToDto).ToArray(),
            Variables = request.Variables.Select(ToDtoPlainVariable).ToArray(),
            Body = ToDto(request.Body),
            Transport = request.Transport is null ? null : ToDto(request.Transport),
            Auth = request.Auth is null ? null : ToDto(request.Auth)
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
            PathParams = dto.PathParams?.Select(ToDomain).ToArray() ?? [],
            QueryParams = dto.QueryParams?.Select(ToDomain).ToArray() ?? [],
            Headers = dto.Headers?.Select(ToDomain).ToArray() ?? [],
            Variables = dto.Variables?.Select(ToDomainRequestVariable).ToArray() ?? [],
            Body = dto.Body is null ? HttpRequestBody.None : ToDomain(dto.Body),
            Transport = dto.Transport is null ? null : ToDomain(dto.Transport),
            Auth = dto.Auth is null ? null : ToDomain(dto.Auth)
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
            config.LastActiveWorkspacePath,
            ToDto(config.Settings));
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
                : dto.LastActiveWorkspacePath,
            Settings = dto.Settings is null ? AppSettings.Default : ToDomain(dto.Settings)
        };
    }

    public static AppSettingsDto ToDto(AppSettings settings)
    {
        ArgumentNullException.ThrowIfNull(settings);

        return new AppSettingsDto(
            new AppearanceSettingsDto(
                settings.Appearance.ActiveThemeId,
                settings.Appearance.EditorFontSize,
                settings.Appearance.CustomThemes.Select(ToDto).ToArray(),
                settings.Appearance.UiFontFamily,
                settings.Appearance.UiFontSize,
                settings.Appearance.EditorFontFamily),
            new GeneralSettingsDto(
                settings.General.ReopenLastWorkspace,
                settings.General.ConfirmUnsavedTabClose),
            ToDto(settings.HttpDefaults),
            new EditorSettingsDto(
                settings.Editor.WordWrap,
                settings.Editor.TabSize,
                settings.Editor.AutoFormatResponseJson),
            new LoadTestSettingsDto(
                settings.LoadTest.VuWarningThreshold,
                settings.LoadTest.RpsWarningThreshold,
                settings.LoadTest.MaxHistoryEntries),
            AppSettings.NormalizeLanguage(settings.Language));
    }

    public static AppSettings ToDomain(AppSettingsDto dto)
    {
        ArgumentNullException.ThrowIfNull(dto);

        AppearanceSettingsDto appearanceDto = dto.Appearance ?? new AppearanceSettingsDto();
        GeneralSettingsDto generalDto = dto.General ?? new GeneralSettingsDto();
        EditorSettingsDto editorDto = dto.Editor ?? new EditorSettingsDto();
        LoadTestSettingsDto loadTestDto = dto.LoadTest ?? new LoadTestSettingsDto();

        return new AppSettings
        {
            Language = AppSettings.NormalizeLanguage(dto.Language),
            Appearance = new AppearanceSettings
            {
                ActiveThemeId = string.IsNullOrWhiteSpace(appearanceDto.ActiveThemeId)
                    ? AppearanceSettings.DefaultThemeId
                    : appearanceDto.ActiveThemeId.Trim(),
                UiFontFamily = string.IsNullOrWhiteSpace(appearanceDto.UiFontFamily)
                    ? AppearanceSettings.DefaultUiFontFamily
                    : appearanceDto.UiFontFamily.Trim().ToLowerInvariant(),
                UiFontSize = appearanceDto.UiFontSize,
                EditorFontFamily = string.IsNullOrWhiteSpace(appearanceDto.EditorFontFamily)
                    ? AppearanceSettings.DefaultEditorFontFamily
                    : appearanceDto.EditorFontFamily.Trim().ToLowerInvariant(),
                EditorFontSize = appearanceDto.EditorFontSize,
                CustomThemes = appearanceDto.CustomThemes?.Select(ToDomain).ToArray() ?? []
            },
            General = new GeneralSettings
            {
                ReopenLastWorkspace = generalDto.ReopenLastWorkspace,
                ConfirmUnsavedTabClose = generalDto.ConfirmUnsavedTabClose
            },
            HttpDefaults = dto.HttpDefaults is null ? TransportProfile.Default : ToDomain(dto.HttpDefaults),
            Editor = new EditorSettings
            {
                WordWrap = editorDto.WordWrap,
                TabSize = editorDto.TabSize,
                AutoFormatResponseJson = editorDto.AutoFormatResponseJson
            },
            LoadTest = new LoadTestSettings
            {
                VuWarningThreshold = loadTestDto.VuWarningThreshold,
                RpsWarningThreshold = loadTestDto.RpsWarningThreshold,
                MaxHistoryEntries = loadTestDto.MaxHistoryEntries
            }
        };
    }

    private static CustomThemeDto ToDto(CustomThemeDefinition theme)
    {
        return new CustomThemeDto(
            theme.Id,
            theme.Name,
            theme.BaseMode,
            new CustomThemeColorsDto(
                theme.Colors.Background,
                theme.Colors.Surface,
                theme.Colors.SurfaceElevated,
                theme.Colors.Border,
                theme.Colors.Text,
                theme.Colors.TextMuted,
                theme.Colors.Accent,
                theme.Colors.AccentHover,
                theme.Colors.EditorBackground,
                theme.Colors.EditorGutter,
                theme.Colors.SyntaxKey,
                theme.Colors.SyntaxString,
                theme.Colors.SyntaxNumber,
                theme.Colors.SyntaxBoolean,
                theme.Colors.SyntaxKeyword));
    }

    private static CustomThemeDefinition ToDomain(CustomThemeDto dto)
    {
        ArgumentNullException.ThrowIfNull(dto);
        CustomThemeColorsDto c = dto.Colors ?? throw new ApplicationErrorException(
            IpcErrorCodes.InvalidParams,
            "Custom theme 'colors' is required.");

        return new CustomThemeDefinition(
            dto.Id?.Trim() ?? string.Empty,
            dto.Name?.Trim() ?? string.Empty,
            string.Equals(dto.BaseMode, "light", StringComparison.OrdinalIgnoreCase) ? "light" : "dark",
            new CustomThemeColors
            {
                Background = c.Background,
                Surface = c.Surface,
                SurfaceElevated = c.SurfaceElevated,
                Border = c.Border,
                Text = c.Text,
                TextMuted = c.TextMuted,
                Accent = c.Accent,
                AccentHover = c.AccentHover,
                EditorBackground = c.EditorBackground,
                EditorGutter = c.EditorGutter,
                SyntaxKey = c.SyntaxKey,
                SyntaxString = c.SyntaxString,
                SyntaxNumber = c.SyntaxNumber,
                SyntaxBoolean = c.SyntaxBoolean,
                SyntaxKeyword = c.SyntaxKeyword
            });
    }

    private static VariableItemDto ToDtoPlainVariable(VariableDefinition variable)
    {
        return new VariableItemDto(
            variable.Key,
            variable.Value,
            IsSecret: false,
            HasValue: !string.IsNullOrEmpty(variable.Value),
            Enabled: variable.Enabled,
            Description: variable.Description);
    }

    private static VariableDefinition ToDomainRequestVariable(VariableItemDto dto)
    {
        return new VariableDefinition(
            dto.Key?.Trim() ?? string.Empty,
            dto.Value ?? string.Empty,
            IsSecret: false,
            Enabled: dto.Enabled,
            Description: dto.Description);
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
                    v.ResolvedValuePreview,
                    v.IsDynamic))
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

    public static AuthDefinitionDto ToDto(AuthDefinition auth)
    {
        ArgumentNullException.ThrowIfNull(auth);

        return new AuthDefinitionDto(
            ToCamelEnum(auth.Type),
            auth.Token,
            auth.Prefix,
            auth.Username,
            auth.Password,
            auth.Key,
            auth.Value,
            ToCamelEnum(auth.Placement),
            auth.TokenUrl,
            auth.ClientId,
            auth.ClientSecret,
            auth.Scope,
            auth.Audience,
            ToCamelEnum(auth.ClientAuthMode));
    }

    public static AuthDefinition ToDomain(AuthDefinitionDto dto)
    {
        ArgumentNullException.ThrowIfNull(dto);

        AuthType type = ParseAuthType(dto.Type);
        return type switch
        {
            AuthType.Inherit => AuthDefinition.Inherit,
            AuthType.None => AuthDefinition.None,
            AuthType.Bearer => new AuthDefinition
            {
                Type = AuthType.Bearer,
                Token = dto.Token,
                Prefix = string.IsNullOrWhiteSpace(dto.Prefix) ? "Bearer" : dto.Prefix
            },
            AuthType.Basic => AuthDefinition.CreateBasic(dto.Username, dto.Password),
            AuthType.ApiKey => new AuthDefinition
            {
                Type = AuthType.ApiKey,
                Key = dto.Key,
                Value = dto.Value,
                Placement = string.Equals(dto.Placement, "query", StringComparison.OrdinalIgnoreCase)
                    ? ApiKeyPlacement.Query
                    : ApiKeyPlacement.Header
            },
            AuthType.OAuth2ClientCredentials => new AuthDefinition
            {
                Type = AuthType.OAuth2ClientCredentials,
                TokenUrl = dto.TokenUrl,
                ClientId = dto.ClientId,
                ClientSecret = dto.ClientSecret,
                Scope = dto.Scope,
                Audience = dto.Audience,
                ClientAuthMode = string.Equals(dto.ClientAuthMode, "basicHeader", StringComparison.OrdinalIgnoreCase)
                    ? OAuth2ClientAuthMode.BasicHeader
                    : OAuth2ClientAuthMode.Body
            },
            _ => AuthDefinition.Inherit
        };
    }

    private static AuthType ParseAuthType(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return AuthType.Inherit;
        }

        if (Enum.TryParse(raw.Trim(), ignoreCase: true, out AuthType parsed) && Enum.IsDefined(parsed))
        {
            return parsed;
        }

        throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, $"Unsupported auth type: '{raw}'.");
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

    public static LoadScenarioDto ToDto(LoadScenarioDefinition scenario)
    {
        ArgumentNullException.ThrowIfNull(scenario);

        return new LoadScenarioDto
        {
            Id = scenario.Id,
            Name = scenario.Name,
            Description = scenario.Description,
            EnvironmentId = scenario.EnvironmentId,
            Profile = new LoadProfileDto
            {
                Kind = ToCamelEnum(scenario.Profile.Kind),
                Vus = scenario.Profile.Vus,
                StartVus = scenario.Profile.StartVus,
                DurationSeconds = scenario.Profile.DurationSeconds,
                RampUpSeconds = scenario.Profile.RampUpSeconds,
                HoldSeconds = scenario.Profile.HoldSeconds,
                Stages = scenario.Profile.Stages
                    .Select(static s => new LoadStageDto(s.DurationSeconds, s.TargetVus))
                    .ToArray(),
                TargetRps = scenario.Profile.TargetRps,
                MaxVusLimit = scenario.Profile.MaxVusLimit
            },
            Steps = scenario.Steps
                .Select(static step => new LoadScenarioStepDto
                {
                    RequestId = step.RequestId,
                    TransportOverride = step.TransportOverride is null ? null : ToDto(step.TransportOverride),
                    Assertions = step.Assertions
                        .Select(static a => new RunnerAssertionRuleDto
                        {
                            Name = a.Name,
                            Kind = a.Kind,
                            Target = a.Target,
                            ExpectedValue = a.ExpectedValue,
                            ExpectedInt = a.ExpectedInt,
                            MinInt = a.MinInt,
                            MaxInt = a.MaxInt,
                            MaxDurationMs = a.MaxDurationMs,
                            IgnoreCase = a.IgnoreCase
                        })
                        .ToArray(),
                    Extractions = step.Extractions
                        .Select(static e => new RunnerExtractionRuleDto(e.JsonPath, e.VariableKey, e.IsSecret, e.FailIfMissing))
                        .ToArray()
                })
                .ToArray(),
            DataFilePath = scenario.DataFilePath,
            DataDistribution = ToCamelEnum(scenario.DataDistribution),
            ThinkTimeMs = scenario.ThinkTimeMs,
            IterationDelayMs = scenario.IterationDelayMs,
            CookiesPerVu = scenario.CookiesPerVu,
            IncludeSessionRuntime = scenario.IncludeSessionRuntime,
            Thresholds = scenario.Thresholds
                .Select(static t => new LoadThresholdDto(
                    t.Id,
                    ToCamelEnum(t.Metric),
                    ToCamelEnum(t.Operator),
                    t.Threshold,
                    t.StepIndex,
                    t.Label))
                .ToArray()
        };
    }

    public static LoadScenarioDefinition ToDomain(LoadScenarioDto dto)
    {
        ArgumentNullException.ThrowIfNull(dto);

        if (string.IsNullOrWhiteSpace(dto.Id))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Load scenario 'id' is required.");
        }

        if (string.IsNullOrWhiteSpace(dto.Name))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Load scenario 'name' is required.");
        }

        LoadProfileDefinition profile = ToDomain(dto.Profile ?? new LoadProfileDto());
        DataDistributionMode distribution = ParseDataDistribution(dto.DataDistribution);

        return new LoadScenarioDefinition
        {
            Id = dto.Id.Trim(),
            Name = dto.Name.Trim(),
            Description = string.IsNullOrWhiteSpace(dto.Description) ? null : dto.Description.Trim(),
            EnvironmentId = string.IsNullOrWhiteSpace(dto.EnvironmentId) ? null : dto.EnvironmentId.Trim(),
            Profile = profile,
            Steps = dto.Steps?
                .Select(static step => new LoadScenarioStepDefinition
                {
                    RequestId = step.RequestId?.Trim() ?? string.Empty,
                    TransportOverride = step.TransportOverride is null ? null : ToDomain(step.TransportOverride),
                    Assertions = step.Assertions?
                        .Select(static a => new LoadAssertionSpec
                        {
                            Name = a.Name,
                            Kind = a.Kind,
                            Target = a.Target,
                            ExpectedValue = a.ExpectedValue,
                            ExpectedInt = a.ExpectedInt,
                            MinInt = a.MinInt,
                            MaxInt = a.MaxInt,
                            MaxDurationMs = a.MaxDurationMs,
                            IgnoreCase = a.IgnoreCase
                        })
                        .ToArray() ?? [],
                    Extractions = step.Extractions?
                        .Select(static e => new LoadExtractionSpec(e.JsonPath.Trim(), e.VariableKey.Trim(), e.IsSecret, e.FailIfMissing))
                        .ToArray() ?? []
                })
                .ToArray() ?? [],
            DataFilePath = string.IsNullOrWhiteSpace(dto.DataFilePath) ? null : dto.DataFilePath.Trim(),
            DataDistribution = distribution,
            ThinkTimeMs = dto.ThinkTimeMs,
            IterationDelayMs = dto.IterationDelayMs,
            CookiesPerVu = dto.CookiesPerVu,
            IncludeSessionRuntime = dto.IncludeSessionRuntime,
            Thresholds = dto.Thresholds?
                .Select(ToDomain)
                .ToArray() ?? []
        };
    }

    public static LoadProfileDefinition ToDomain(LoadProfileDto dto)
    {
        ArgumentNullException.ThrowIfNull(dto);

        LoadProfileKind kind = ParseEnumOrThrow<LoadProfileKind>(dto.Kind, "profile.kind");
        return new LoadProfileDefinition
        {
            Kind = kind,
            Vus = dto.Vus,
            StartVus = dto.StartVus,
            DurationSeconds = dto.DurationSeconds,
            RampUpSeconds = dto.RampUpSeconds,
            HoldSeconds = dto.HoldSeconds,
            Stages = dto.Stages?
                .Select(static s => new LoadStageDefinition(s.DurationSeconds, s.TargetVus))
                .ToArray() ?? [],
            TargetRps = dto.TargetRps,
            MaxVusLimit = dto.MaxVusLimit
        };
    }

    public static LoadThresholdDefinition ToDomain(LoadThresholdDto dto)
    {
        ArgumentNullException.ThrowIfNull(dto);

        string id = string.IsNullOrWhiteSpace(dto.Id) ? Guid.NewGuid().ToString("N") : dto.Id.Trim();
        LoadThresholdMetric metric = ParseEnumOrThrow<LoadThresholdMetric>(dto.Metric, "thresholds.metric");
        LoadThresholdOperator op = ParseEnumOrThrow<LoadThresholdOperator>(dto.Operator, "thresholds.operator");
        return new LoadThresholdDefinition(id, metric, op, dto.Threshold, dto.StepIndex, dto.Label);
    }

    public static DataDistributionMode ParseDataDistribution(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return DataDistributionMode.RoundRobin;
        }

        return ParseEnumOrThrow<DataDistributionMode>(raw, "dataDistribution");
    }

    public static string ToCamelEnum<TEnum>(TEnum value) where TEnum : struct, Enum
    {
        string name = value.ToString();
        return name.Length == 0 ? name : $"{char.ToLowerInvariant(name[0])}{name[1..]}";
    }

    private static TEnum ParseEnumOrThrow<TEnum>(string? raw, string fieldName) where TEnum : struct, Enum
    {
        if (string.IsNullOrWhiteSpace(raw) ||
            !Enum.TryParse(raw.Trim(), ignoreCase: true, out TEnum parsed) ||
            !Enum.IsDefined(parsed))
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                $"Invalid value '{raw}' for '{fieldName}'.");
        }

        return parsed;
    }
}

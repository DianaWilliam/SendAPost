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
            Variables = config.Variables.Select(ToSanitizedDocument).ToArray(),
            Auth = ToAuthDocument(config.Auth, omitWhenNone: true)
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
            Variables = ToDomainVariables(document.Variables, secrets),
            Auth = document.Auth is null ? null : ToDomain(document.Auth)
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
            ItemOrder = [.. folder.ItemOrder],
            Auth = ToAuthDocument(folder.Auth, omitWhenNone: false)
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
            ItemOrder = document.ItemOrder is null ? [] : [.. document.ItemOrder],
            Auth = document.Auth is null ? null : ToDomain(document.Auth)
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
            PathParams = request.PathParams.Count == 0 ? null : request.PathParams.Select(ToDocument).ToArray(),
            QueryParams = request.QueryParams.Select(ToDocument).ToArray(),
            Headers = request.Headers.Select(ToDocument).ToArray(),
            Variables = request.Variables.Count == 0
                ? null
                : request.Variables.Select(ToRequestVariableDocument).ToArray(),
            Body = ToDocument(request.Body),
            Transport = request.Transport is null ? null : ToDocument(request.Transport),
            Auth = ToAuthDocument(request.Auth, omitWhenNone: false)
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
            PathParams = document.PathParams?.Select(ToDomain).ToArray() ?? [],
            QueryParams = document.QueryParams?.Select(ToDomain).ToArray() ?? [],
            Headers = document.Headers?.Select(ToDomain).ToArray() ?? [],
            Variables = ToDomainRequestVariables(document.Variables),
            Body = document.Body is null ? HttpRequestBody.None : ToDomain(document.Body),
            Transport = document.Transport is null ? null : ToDomain(document.Transport),
            Auth = document.Auth is null ? null : ToDomain(document.Auth)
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
                    LastOpenedAtUtc = r.LastOpenedAtUtc,
                    LastActiveEnvironmentId = r.LastActiveEnvironmentId
                })
                .ToArray(),
            LastActiveWorkspacePath = config.LastActiveWorkspacePath,
            Settings = ToDocument(config.Settings)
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
                .Select(r => new RecentWorkspaceEntry(
                    r.Name,
                    r.RootPath,
                    r.LastOpenedAtUtc,
                    string.IsNullOrWhiteSpace(r.LastActiveEnvironmentId) ? null : r.LastActiveEnvironmentId))
                .ToArray() ?? [],
            LastActiveWorkspacePath = string.IsNullOrWhiteSpace(document.LastActiveWorkspacePath)
                ? null
                : document.LastActiveWorkspacePath,
            Settings = document.Settings is null ? AppSettings.Default : ToDomain(document.Settings)
        };
    }

    private static AppSettingsDocument ToDocument(AppSettings settings)
    {
        return new AppSettingsDocument
        {
            Language = AppSettings.NormalizeLanguage(settings.Language),
            Appearance = new AppearanceSettingsDocument
            {
                ActiveThemeId = settings.Appearance.ActiveThemeId,
                UiFontFamily = settings.Appearance.UiFontFamily,
                UiFontSize = settings.Appearance.UiFontSize,
                EditorFontFamily = settings.Appearance.EditorFontFamily,
                EditorFontSize = settings.Appearance.EditorFontSize,
                CustomThemes = settings.Appearance.CustomThemes.Count == 0
                    ? []
                    : settings.Appearance.CustomThemes.Select(ToDocument).ToArray()
            },
            General = new GeneralSettingsDocument
            {
                ReopenLastWorkspace = settings.General.ReopenLastWorkspace,
                ConfirmUnsavedTabClose = settings.General.ConfirmUnsavedTabClose
            },
            HttpDefaults = ToDocument(settings.HttpDefaults),
            Editor = new EditorSettingsDocument
            {
                WordWrap = settings.Editor.WordWrap,
                TabSize = settings.Editor.TabSize,
                AutoFormatResponseJson = settings.Editor.AutoFormatResponseJson
            },
            LoadTest = new LoadTestSettingsDocument
            {
                VuWarningThreshold = settings.LoadTest.VuWarningThreshold,
                RpsWarningThreshold = settings.LoadTest.RpsWarningThreshold,
                MaxHistoryEntries = settings.LoadTest.MaxHistoryEntries
            }
        };
    }

    private static AppSettings ToDomain(AppSettingsDocument document)
    {
        AppearanceSettings appearance = document.Appearance is null
            ? new AppearanceSettings()
            : new AppearanceSettings
            {
                ActiveThemeId = string.IsNullOrWhiteSpace(document.Appearance.ActiveThemeId)
                    ? AppearanceSettings.DefaultThemeId
                    : document.Appearance.ActiveThemeId.Trim(),
                UiFontFamily = AppearanceSettings.IsValidUiFontFamily(document.Appearance.UiFontFamily)
                    ? document.Appearance.UiFontFamily.Trim().ToLowerInvariant()
                    : AppearanceSettings.DefaultUiFontFamily,
                UiFontSize = Math.Clamp(
                    document.Appearance.UiFontSize <= 0
                        ? AppearanceSettings.DefaultUiFontSize
                        : document.Appearance.UiFontSize,
                    13,
                    18),
                EditorFontFamily = AppearanceSettings.IsValidEditorFontFamily(document.Appearance.EditorFontFamily)
                    ? document.Appearance.EditorFontFamily.Trim().ToLowerInvariant()
                    : AppearanceSettings.DefaultEditorFontFamily,
                EditorFontSize = Math.Clamp(
                    document.Appearance.EditorFontSize <= 0
                        ? AppearanceSettings.DefaultEditorFontSize
                        : document.Appearance.EditorFontSize,
                    10,
                    22),
                CustomThemes = document.Appearance.CustomThemes?
                    .Where(t => !string.IsNullOrWhiteSpace(t.Id) && !string.IsNullOrWhiteSpace(t.Name) && t.Colors is not null)
                    .Select(ToDomain)
                    .ToArray() ?? []
            };

        GeneralSettings general = document.General is null
            ? new GeneralSettings()
            : new GeneralSettings
            {
                ReopenLastWorkspace = document.General.ReopenLastWorkspace,
                ConfirmUnsavedTabClose = document.General.ConfirmUnsavedTabClose
            };

        TransportProfile httpDefaults = document.HttpDefaults is null
            ? TransportProfile.Default
            : ToDomain(document.HttpDefaults);

        EditorSettings editor = document.Editor is null
            ? new EditorSettings()
            : new EditorSettings
            {
                WordWrap = document.Editor.WordWrap,
                TabSize = Math.Clamp(document.Editor.TabSize, 2, 8),
                AutoFormatResponseJson = document.Editor.AutoFormatResponseJson
            };

        LoadTestSettings loadTest = document.LoadTest is null
            ? new LoadTestSettings()
            : new LoadTestSettings
            {
                VuWarningThreshold = Math.Clamp(document.LoadTest.VuWarningThreshold, 1, 500),
                RpsWarningThreshold = Math.Clamp(document.LoadTest.RpsWarningThreshold, 1, 5000),
                MaxHistoryEntries = Math.Clamp(document.LoadTest.MaxHistoryEntries, 10, 200)
            };

        return new AppSettings
        {
            Language = AppSettings.NormalizeLanguage(document.Language),
            Appearance = appearance,
            General = general,
            HttpDefaults = httpDefaults,
            Editor = editor,
            LoadTest = loadTest
        };
    }

    private static CustomThemeDocument ToDocument(CustomThemeDefinition theme)
    {
        return new CustomThemeDocument
        {
            Id = theme.Id,
            Name = theme.Name,
            BaseMode = theme.BaseMode,
            Colors = new CustomThemeColorsDocument
            {
                Background = theme.Colors.Background,
                Surface = theme.Colors.Surface,
                SurfaceElevated = theme.Colors.SurfaceElevated,
                Border = theme.Colors.Border,
                Text = theme.Colors.Text,
                TextMuted = theme.Colors.TextMuted,
                Accent = theme.Colors.Accent,
                AccentHover = theme.Colors.AccentHover,
                EditorBackground = theme.Colors.EditorBackground,
                EditorGutter = theme.Colors.EditorGutter,
                SyntaxKey = theme.Colors.SyntaxKey,
                SyntaxString = theme.Colors.SyntaxString,
                SyntaxNumber = theme.Colors.SyntaxNumber,
                SyntaxBoolean = theme.Colors.SyntaxBoolean,
                SyntaxKeyword = theme.Colors.SyntaxKeyword
            }
        };
    }

    private static CustomThemeDefinition ToDomain(CustomThemeDocument doc)
    {
        CustomThemeColorsDocument colors = doc.Colors ?? new CustomThemeColorsDocument();
        string baseMode = string.Equals(doc.BaseMode, "light", StringComparison.OrdinalIgnoreCase)
            ? "light"
            : "dark";

        return new CustomThemeDefinition(
            doc.Id.Trim(),
            doc.Name.Trim(),
            baseMode,
            new CustomThemeColors
            {
                Background = colors.Background,
                Surface = colors.Surface,
                SurfaceElevated = colors.SurfaceElevated,
                Border = colors.Border,
                Text = colors.Text,
                TextMuted = colors.TextMuted,
                Accent = colors.Accent,
                AccentHover = colors.AccentHover,
                EditorBackground = colors.EditorBackground,
                EditorGutter = colors.EditorGutter,
                SyntaxKey = colors.SyntaxKey,
                SyntaxString = colors.SyntaxString,
                SyntaxNumber = colors.SyntaxNumber,
                SyntaxBoolean = colors.SyntaxBoolean,
                SyntaxKeyword = colors.SyntaxKeyword
            });
    }

    private static VariableEntryDocument ToRequestVariableDocument(VariableDefinition variable)
    {
        return new VariableEntryDocument
        {
            Key = variable.Key,
            Value = variable.Value,
            IsSecret = false,
            Enabled = variable.Enabled,
            Description = variable.Description
        };
    }

    private static VariableDefinition[] ToDomainRequestVariables(IReadOnlyList<VariableEntryDocument>? documents)
    {
        if (documents is null || documents.Count == 0)
        {
            return [];
        }

        var result = new VariableDefinition[documents.Count];
        for (int i = 0; i < documents.Count; i++)
        {
            VariableEntryDocument doc = documents[i];
            result[i] = new VariableDefinition(
                doc.Key,
                doc.Value ?? string.Empty,
                IsSecret: false,
                doc.Enabled,
                doc.Description);
        }

        return result;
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

    public static LoadScenarioDocument ToDocument(LoadScenarioDefinition scenario)
    {
        ArgumentNullException.ThrowIfNull(scenario);

        return new LoadScenarioDocument
        {
            SchemaVersion = SchemaConstants.CurrentSchemaVersion,
            Id = scenario.Id,
            Name = scenario.Name,
            Description = scenario.Description,
            EnvironmentId = scenario.EnvironmentId,
            Profile = new LoadProfileDocument
            {
                Kind = ToCamelEnum(scenario.Profile.Kind),
                Vus = scenario.Profile.Vus,
                StartVus = scenario.Profile.StartVus,
                DurationSeconds = scenario.Profile.DurationSeconds,
                RampUpSeconds = scenario.Profile.RampUpSeconds,
                HoldSeconds = scenario.Profile.HoldSeconds,
                Stages = scenario.Profile.Stages
                    .Select(static s => new LoadStageDocument
                    {
                        DurationSeconds = s.DurationSeconds,
                        TargetVus = s.TargetVus
                    })
                    .ToArray(),
                TargetRps = scenario.Profile.TargetRps,
                MaxVusLimit = scenario.Profile.MaxVusLimit
            },
            Steps = scenario.Steps
                .Select(static step => new LoadScenarioStepDocument
                {
                    RequestId = step.RequestId,
                    TransportOverride = step.TransportOverride is null ? null : ToDocument(step.TransportOverride),
                    Assertions = step.Assertions
                        .Select(static a => new LoadAssertionDocument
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
                        .Select(static e => new LoadExtractionDocument
                        {
                            JsonPath = e.JsonPath,
                            VariableKey = e.VariableKey,
                            IsSecret = e.IsSecret,
                            FailIfMissing = e.FailIfMissing
                        })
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
                .Select(static t => new LoadThresholdDocument
                {
                    Id = t.Id,
                    Metric = ToCamelEnum(t.Metric),
                    Operator = ToCamelEnum(t.Operator),
                    Threshold = t.Threshold,
                    StepIndex = t.StepIndex,
                    Label = t.Label
                })
                .ToArray()
        };
    }

    public static LoadScenarioDefinition ToDomain(LoadScenarioDocument document)
    {
        ArgumentNullException.ThrowIfNull(document);

        if (string.IsNullOrWhiteSpace(document.Id))
        {
            throw new FormatException("Load scenario document is missing required 'id'.");
        }

        if (string.IsNullOrWhiteSpace(document.Name))
        {
            throw new FormatException("Load scenario document is missing required 'name'.");
        }

        LoadProfileDocument profileDoc = document.Profile ?? new LoadProfileDocument();
        LoadProfileKind profileKind = ParseEnumOrThrow<LoadProfileKind>(profileDoc.Kind, "profile.kind");
        DataDistributionMode distribution = string.IsNullOrWhiteSpace(document.DataDistribution)
            ? DataDistributionMode.RoundRobin
            : ParseEnumOrThrow<DataDistributionMode>(document.DataDistribution, "dataDistribution");

        return new LoadScenarioDefinition
        {
            Id = document.Id,
            Name = document.Name,
            Description = document.Description,
            EnvironmentId = document.EnvironmentId,
            Profile = new LoadProfileDefinition
            {
                Kind = profileKind,
                Vus = profileDoc.Vus,
                StartVus = profileDoc.StartVus,
                DurationSeconds = profileDoc.DurationSeconds,
                RampUpSeconds = profileDoc.RampUpSeconds,
                HoldSeconds = profileDoc.HoldSeconds,
                Stages = profileDoc.Stages?
                    .Select(static s => new LoadStageDefinition(s.DurationSeconds, s.TargetVus))
                    .ToArray() ?? [],
                TargetRps = profileDoc.TargetRps,
                MaxVusLimit = profileDoc.MaxVusLimit
            },
            Steps = document.Steps?
                .Select(static step => new LoadScenarioStepDefinition
                {
                    RequestId = step.RequestId,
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
                        .Select(static e => new LoadExtractionSpec(e.JsonPath, e.VariableKey, e.IsSecret, e.FailIfMissing))
                        .ToArray() ?? []
                })
                .ToArray() ?? [],
            DataFilePath = document.DataFilePath,
            DataDistribution = distribution,
            ThinkTimeMs = document.ThinkTimeMs,
            IterationDelayMs = document.IterationDelayMs,
            CookiesPerVu = document.CookiesPerVu,
            IncludeSessionRuntime = document.IncludeSessionRuntime,
            Thresholds = document.Thresholds?
                .Select(static t => new LoadThresholdDefinition(
                    t.Id,
                    ParseEnumOrThrow<LoadThresholdMetric>(t.Metric, "thresholds.metric"),
                    ParseEnumOrThrow<LoadThresholdOperator>(t.Operator, "thresholds.operator"),
                    t.Threshold,
                    t.StepIndex,
                    t.Label))
                .ToArray() ?? []
        };
    }

    private static AuthDocument? ToAuthDocument(AuthDefinition? auth, bool omitWhenNone)
    {
        if (auth is null || auth.Type == AuthType.Inherit)
        {
            return null;
        }

        if (omitWhenNone && auth.Type == AuthType.None)
        {
            return null;
        }

        return auth.Type switch
        {
            AuthType.None => new AuthDocument { Type = "none" },
            AuthType.Bearer => new AuthDocument
            {
                Type = "bearer",
                Token = auth.Token,
                Prefix = string.IsNullOrWhiteSpace(auth.Prefix) || string.Equals(auth.Prefix, "Bearer", StringComparison.Ordinal)
                    ? null
                    : auth.Prefix
            },
            AuthType.Basic => new AuthDocument(
                "basic",
                null,
                null,
                auth.Username,
                auth.Password,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null),
            AuthType.ApiKey => new AuthDocument
            {
                Type = "apiKey",
                Key = auth.Key,
                Value = auth.Value,
                Placement = ToCamelEnum(auth.Placement)
            },
            AuthType.OAuth2ClientCredentials => new AuthDocument
            {
                Type = "oauth2ClientCredentials",
                TokenUrl = auth.TokenUrl,
                ClientId = auth.ClientId,
                ClientSecret = auth.ClientSecret,
                Scope = auth.Scope,
                Audience = auth.Audience,
                ClientAuthMode = ToCamelEnum(auth.ClientAuthMode)
            },
            _ => null
        };
    }

    private static AuthDefinition ToDomain(AuthDocument document)
    {
        AuthType type = ParseEnumOrThrow<AuthType>(document.Type, "auth.type");
        return type switch
        {
            AuthType.Inherit => AuthDefinition.Inherit,
            AuthType.None => AuthDefinition.None,
            AuthType.Bearer => new AuthDefinition
            {
                Type = AuthType.Bearer,
                Token = document.Token,
                Prefix = string.IsNullOrWhiteSpace(document.Prefix) ? "Bearer" : document.Prefix
            },
            AuthType.Basic => AuthDefinition.CreateBasic(document.Username, document.Password),
            AuthType.ApiKey => new AuthDefinition
            {
                Type = AuthType.ApiKey,
                Key = document.Key,
                Value = document.Value,
                Placement = string.IsNullOrWhiteSpace(document.Placement)
                    ? ApiKeyPlacement.Header
                    : ParseEnumOrThrow<ApiKeyPlacement>(document.Placement, "auth.placement")
            },
            AuthType.OAuth2ClientCredentials => new AuthDefinition
            {
                Type = AuthType.OAuth2ClientCredentials,
                TokenUrl = document.TokenUrl,
                ClientId = document.ClientId,
                ClientSecret = document.ClientSecret,
                Scope = document.Scope,
                Audience = document.Audience,
                ClientAuthMode = string.IsNullOrWhiteSpace(document.ClientAuthMode)
                    ? OAuth2ClientAuthMode.Body
                    : ParseEnumOrThrow<OAuth2ClientAuthMode>(document.ClientAuthMode, "auth.clientAuthMode")
            },
            _ => AuthDefinition.Inherit
        };
    }

    private static string ToCamelEnum<TEnum>(TEnum value) where TEnum : struct, Enum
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
            throw new FormatException($"Unsupported value '{raw}' for '{fieldName}'.");
        }

        return parsed;
    }
}

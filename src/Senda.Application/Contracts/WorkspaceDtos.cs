namespace Senda.Application.Contracts;

public sealed record VariableItemDto(
    string Key,
    string? Value,
    bool IsSecret = false,
    bool HasValue = false,
    bool Enabled = true,
    string? Description = null);

public sealed record KeyValueEntryDto(
    string Key,
    string Value,
    bool Enabled = true,
    string? Description = null);

public sealed record TransportProfileDto(
    bool VerifySsl = true,
    bool FollowRedirects = true,
    int MaxRedirects = 10,
    int TimeoutMs = 30_000,
    string? ProxyUri = null,
    bool UseCookies = false);

public sealed record MultipartFieldDto(
    string Kind,
    string Name,
    string? Value = null,
    string? FilePath = null,
    string? FileName = null,
    bool Enabled = true,
    string? ContentType = null);

public sealed record RequestBodyDto(
    string Type = "none",
    string? Content = null,
    string? ContentType = null,
    IReadOnlyList<KeyValueEntryDto>? Fields = null,
    IReadOnlyList<MultipartFieldDto>? Parts = null);

public sealed record RequestDto
{
    public required string Id { get; init; }
    public required string Name { get; init; }
    public string Method { get; init; } = "GET";
    public required string UrlTemplate { get; init; }
    public IReadOnlyList<KeyValueEntryDto> PathParams { get; init; } = [];
    public IReadOnlyList<KeyValueEntryDto> QueryParams { get; init; } = [];
    public IReadOnlyList<KeyValueEntryDto> Headers { get; init; } = [];
    public IReadOnlyList<VariableItemDto> Variables { get; init; } = [];
    public RequestBodyDto Body { get; init; } = new();
    public TransportProfileDto? Transport { get; init; }
}

public sealed record PersistedRequestDto(
    string RelativePath,
    RequestDto Request);

public sealed record EnvironmentDto(
    string Id,
    string Name,
    IReadOnlyList<VariableItemDto> Variables);

public sealed record PersistedEnvironmentDto(
    string RelativePath,
    EnvironmentDto Environment);

public sealed record FolderDto(
    string Id,
    string Name,
    string RelativePath,
    IReadOnlyList<string> ItemOrder);

public sealed record PersistedFolderDto(
    string RelativePath,
    FolderDto Folder);

public sealed record WorkspaceConfigDto(
    string Id,
    string Name,
    TransportProfileDto? DefaultTransport,
    IReadOnlyList<VariableItemDto> Variables);

public sealed record DiagnosticDto(
    string RelativePath,
    string Kind,
    string Message);

public sealed record WorkspaceSnapshotDto
{
    public required string RootPath { get; init; }
    public required WorkspaceConfigDto Config { get; init; }
    public string? ActiveEnvironmentId { get; init; }
    public IReadOnlyList<PersistedEnvironmentDto> Environments { get; init; } = [];
    public IReadOnlyList<PersistedFolderDto> Folders { get; init; } = [];
    public IReadOnlyList<PersistedRequestDto> Requests { get; init; } = [];
    public IReadOnlyList<PersistedLoadScenarioDto> LoadScenarios { get; init; } = [];
    public IReadOnlyList<DiagnosticDto> Diagnostics { get; init; } = [];
}

public sealed record RecentWorkspaceDto(
    string Name,
    string RootPath,
    DateTimeOffset LastOpenedAtUtc);

public sealed record CustomThemeColorsDto(
    string Background,
    string Surface,
    string SurfaceElevated,
    string Border,
    string Text,
    string TextMuted,
    string Accent,
    string AccentHover,
    string EditorBackground,
    string EditorGutter,
    string SyntaxKey,
    string SyntaxString,
    string SyntaxNumber,
    string SyntaxBoolean,
    string SyntaxKeyword);

public sealed record CustomThemeDto(
    string Id,
    string Name,
    string BaseMode,
    CustomThemeColorsDto Colors);

public sealed record AppearanceSettingsDto(
    string ActiveThemeId = "postman-dark",
    int EditorFontSize = 12,
    IReadOnlyList<CustomThemeDto>? CustomThemes = null,
    string UiFontFamily = "inter",
    int UiFontSize = 15,
    string EditorFontFamily = "system-mono");

public sealed record GeneralSettingsDto(
    bool ReopenLastWorkspace = true,
    bool ConfirmUnsavedTabClose = true);

public sealed record EditorSettingsDto(
    bool WordWrap = true,
    int TabSize = 2,
    bool AutoFormatResponseJson = true);

public sealed record LoadTestSettingsDto(
    int VuWarningThreshold = 100,
    int RpsWarningThreshold = 1000,
    int MaxHistoryEntries = 50);

public sealed record AppSettingsDto(
    AppearanceSettingsDto Appearance,
    GeneralSettingsDto General,
    TransportProfileDto HttpDefaults,
    EditorSettingsDto Editor,
    LoadTestSettingsDto LoadTest);

public sealed record GlobalConfigDto(
    IReadOnlyList<VariableItemDto> Variables,
    IReadOnlyList<RecentWorkspaceDto> RecentWorkspaces,
    string? LastActiveWorkspacePath = null,
    AppSettingsDto? Settings = null);

public sealed record BootstrapDto(
    string Platform,
    GlobalConfigDto GlobalConfig,
    WorkspaceSnapshotDto? ActiveWorkspace,
    string? StartupWarning = null);

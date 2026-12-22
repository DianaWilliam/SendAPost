namespace Senda.Persistence.Documents;

public sealed record RecentWorkspaceDocument
{
    public string Name { get; init; } = string.Empty;
    public string RootPath { get; init; } = string.Empty;
    public DateTimeOffset LastOpenedAtUtc { get; init; }
    public string? LastActiveEnvironmentId { get; init; }
}

public sealed record CustomThemeColorsDocument
{
    public string Background { get; init; } = string.Empty;
    public string Surface { get; init; } = string.Empty;
    public string SurfaceElevated { get; init; } = string.Empty;
    public string Border { get; init; } = string.Empty;
    public string Text { get; init; } = string.Empty;
    public string TextMuted { get; init; } = string.Empty;
    public string Accent { get; init; } = string.Empty;
    public string AccentHover { get; init; } = string.Empty;
    public string EditorBackground { get; init; } = string.Empty;
    public string EditorGutter { get; init; } = string.Empty;
    public string SyntaxKey { get; init; } = string.Empty;
    public string SyntaxString { get; init; } = string.Empty;
    public string SyntaxNumber { get; init; } = string.Empty;
    public string SyntaxBoolean { get; init; } = string.Empty;
    public string SyntaxKeyword { get; init; } = string.Empty;
}

public sealed record CustomThemeDocument
{
    public string Id { get; init; } = string.Empty;
    public string Name { get; init; } = string.Empty;
    public string BaseMode { get; init; } = "dark";
    public CustomThemeColorsDocument? Colors { get; init; }
}

public sealed record AppearanceSettingsDocument
{
    public string ActiveThemeId { get; init; } = "postman-dark";
    public string UiFontFamily { get; init; } = "inter";
    public int UiFontSize { get; init; } = 15;
    public string EditorFontFamily { get; init; } = "system-mono";
    public int EditorFontSize { get; init; } = 12;
    public IReadOnlyList<CustomThemeDocument>? CustomThemes { get; init; }
}

public sealed record GeneralSettingsDocument
{
    public bool ReopenLastWorkspace { get; init; } = true;
    public bool ConfirmUnsavedTabClose { get; init; } = true;
}

public sealed record EditorSettingsDocument
{
    public bool WordWrap { get; init; } = true;
    public int TabSize { get; init; } = 2;
    public bool AutoFormatResponseJson { get; init; } = true;
}

public sealed record LoadTestSettingsDocument
{
    public int VuWarningThreshold { get; init; } = 100;
    public int RpsWarningThreshold { get; init; } = 1000;
    public int MaxHistoryEntries { get; init; } = 50;
}

public sealed record AppSettingsDocument
{
    public string? Language { get; init; }
    public AppearanceSettingsDocument? Appearance { get; init; }
    public GeneralSettingsDocument? General { get; init; }
    public TransportProfileDocument? HttpDefaults { get; init; }
    public EditorSettingsDocument? Editor { get; init; }
    public LoadTestSettingsDocument? LoadTest { get; init; }
}

public sealed record GlobalConfigDocument
{
    public int SchemaVersion { get; init; } = SchemaConstants.CurrentSchemaVersion;
    public IReadOnlyList<VariableEntryDocument>? Variables { get; init; }
    public IReadOnlyList<RecentWorkspaceDocument>? RecentWorkspaces { get; init; }
    public string? LastActiveWorkspacePath { get; init; }
    public AppSettingsDocument? Settings { get; init; }
}

namespace Senda.Core.Domain;

public sealed record CustomThemeColors
{
    public required string Background { get; init; }
    public required string Surface { get; init; }
    public required string SurfaceElevated { get; init; }
    public required string Border { get; init; }
    public required string Text { get; init; }
    public required string TextMuted { get; init; }
    public required string Accent { get; init; }
    public required string AccentHover { get; init; }
    public required string EditorBackground { get; init; }
    public required string EditorGutter { get; init; }
    public required string SyntaxKey { get; init; }
    public required string SyntaxString { get; init; }
    public required string SyntaxNumber { get; init; }
    public required string SyntaxBoolean { get; init; }
    public required string SyntaxKeyword { get; init; }
}

public sealed record CustomThemeDefinition(
    string Id,
    string Name,
    string BaseMode,
    CustomThemeColors Colors);

public sealed record AppearanceSettings
{
    public const string DefaultThemeId = "sendapost-dark";
    public const int DefaultEditorFontSize = 12;

    public string ActiveThemeId { get; init; } = DefaultThemeId;
    public int EditorFontSize { get; init; } = DefaultEditorFontSize;
    public IReadOnlyList<CustomThemeDefinition> CustomThemes { get; init; } = [];
}

public sealed record GeneralSettings
{
    public bool ReopenLastWorkspace { get; init; } = true;
    public bool ConfirmUnsavedTabClose { get; init; } = true;
}

public sealed record EditorSettings
{
    public bool WordWrap { get; init; } = true;
    public int TabSize { get; init; } = 2;
    public bool AutoFormatResponseJson { get; init; } = true;
}

public sealed record LoadTestSettings
{
    public const int DefaultVuWarningThreshold = 100;
    public const int DefaultRpsWarningThreshold = 1000;
    public const int DefaultMaxHistoryEntries = 50;

    public int VuWarningThreshold { get; init; } = DefaultVuWarningThreshold;
    public int RpsWarningThreshold { get; init; } = DefaultRpsWarningThreshold;
    public int MaxHistoryEntries { get; init; } = DefaultMaxHistoryEntries;
}

public sealed record AppSettings
{
    public static AppSettings Default { get; } = new();

    public AppearanceSettings Appearance { get; init; } = new();
    public GeneralSettings General { get; init; } = new();
    public TransportProfile HttpDefaults { get; init; } = TransportProfile.Default;
    public EditorSettings Editor { get; init; } = new();
    public LoadTestSettings LoadTest { get; init; } = new();
}

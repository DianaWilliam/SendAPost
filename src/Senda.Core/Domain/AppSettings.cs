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
    public const string DefaultThemeId = "postman-dark";
    public const string DefaultUiFontFamily = "inter";
    public const int DefaultUiFontSize = 15;
    public const string DefaultEditorFontFamily = "system-mono";
    public const int DefaultEditorFontSize = 12;

    public static IReadOnlySet<string> AllowedUiFontFamilies { get; } =
        new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "inter", "system", "segoe", "sans" };

    public static IReadOnlySet<string> AllowedEditorFontFamilies { get; } =
        new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "system-mono",
            "jetbrains-mono",
            "fira-code",
            "cascadia-code",
            "consolas"
        };

    public string ActiveThemeId { get; init; } = DefaultThemeId;
    public string UiFontFamily { get; init; } = DefaultUiFontFamily;
    public int UiFontSize { get; init; } = DefaultUiFontSize;
    public string EditorFontFamily { get; init; } = DefaultEditorFontFamily;
    public int EditorFontSize { get; init; } = DefaultEditorFontSize;
    public IReadOnlyList<CustomThemeDefinition> CustomThemes { get; init; } = [];

    public static bool IsValidUiFontFamily(string? value) =>
        !string.IsNullOrWhiteSpace(value) && AllowedUiFontFamilies.Contains(value.Trim());

    public static bool IsValidEditorFontFamily(string? value) =>
        !string.IsNullOrWhiteSpace(value) && AllowedEditorFontFamilies.Contains(value.Trim());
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
    public const string DefaultLanguage = "en";

    public static IReadOnlyList<string> AllowedLanguages { get; } = ["en", "pt-BR"];

    public static AppSettings Default { get; } = new();

    public string Language { get; init; } = DefaultLanguage;
    public AppearanceSettings Appearance { get; init; } = new();
    public GeneralSettings General { get; init; } = new();
    public TransportProfile HttpDefaults { get; init; } = TransportProfile.Default;
    public EditorSettings Editor { get; init; } = new();
    public LoadTestSettings LoadTest { get; init; } = new();

    public static string NormalizeLanguage(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return DefaultLanguage;
        }

        string trimmed = value.Trim();
        if (string.Equals(trimmed, "pt-BR", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(trimmed, "pt_BR", StringComparison.OrdinalIgnoreCase))
        {
            return "pt-BR";
        }

        if (string.Equals(trimmed, "en", StringComparison.OrdinalIgnoreCase))
        {
            return DefaultLanguage;
        }

        return DefaultLanguage;
    }
}

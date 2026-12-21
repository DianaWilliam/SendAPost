using Senda.Core.Domain;
using Senda.Persistence.Documents;
using Senda.Persistence.Repositories;
using Senda.Persistence.Serialization;

namespace Senda.Persistence.Tests;

public sealed class SettingsAndRequestVarsPersistenceTests
{
    [Fact]
    public void RequestDocument_RoundTripsPathParamsAndVariables()
    {
        var original = new RequestDefinition
        {
            Id = "req-path",
            Name = "Get Item",
            Method = "GET",
            UrlTemplate = "{{baseUrl}}/items/:id",
            PathParams = [new KeyValueEntry("id", "{{itemId}}", true, "Item ID")],
            Variables = [new VariableDefinition("itemId", "42", IsSecret: false, Enabled: true, Description: "Default")]
        };

        RequestDocument doc = DocumentMapper.ToDocument(original);
        var serializer = new DeterministicJsonSerializer();
        string json = serializer.Serialize(doc);
        RequestDocument? deserialized = serializer.Deserialize<RequestDocument>(json);

        Assert.NotNull(deserialized);
        RequestDefinition mapped = DocumentMapper.ToDomain(deserialized);

        Assert.Single(mapped.PathParams);
        Assert.Equal("id", mapped.PathParams[0].Key);
        Assert.Equal("{{itemId}}", mapped.PathParams[0].Value);
        Assert.Single(mapped.Variables);
        Assert.Equal("itemId", mapped.Variables[0].Key);
        Assert.Equal("42", mapped.Variables[0].Value);
        Assert.False(mapped.Variables[0].IsSecret);
    }

    [Fact]
    public async Task GlobalConfigStore_RoundTripsAppSettingsAndCustomThemes()
    {
        string tempRoot = Path.Combine(Path.GetTempPath(), $"senda-settings-{Guid.NewGuid():N}");
        Directory.CreateDirectory(tempRoot);
        try
        {
            using var store = new GlobalConfigStore(baseDirectory: tempRoot);
            var settings = new AppSettings
            {
                Appearance = new AppearanceSettings
                {
                    ActiveThemeId = "custom-ocean",
                    UiFontFamily = "segoe",
                    UiFontSize = 16,
                    EditorFontFamily = "jetbrains-mono",
                    EditorFontSize = 14,
                    CustomThemes =
                    [
                        new CustomThemeDefinition(
                            "custom-ocean",
                            "Ocean",
                            "dark",
                            new CustomThemeColors
                            {
                                Background = "#02101a",
                                Surface = "#061b2b",
                                SurfaceElevated = "#0c2b40",
                                Border = "#1d4560",
                                Text = "#e0f2fe",
                                TextMuted = "#7dd3fc",
                                Accent = "#0ea5e9",
                                AccentHover = "#38bdf8",
                                EditorBackground = "#010b12",
                                EditorGutter = "#041624",
                                SyntaxKey = "#7dd3fc",
                                SyntaxString = "#86efac",
                                SyntaxNumber = "#fdba74",
                                SyntaxBoolean = "#f9a8d4",
                                SyntaxKeyword = "#38bdf8"
                            })
                    ]
                },
                General = new GeneralSettings { ReopenLastWorkspace = false, ConfirmUnsavedTabClose = false },
                Editor = new EditorSettings { WordWrap = false, TabSize = 4, AutoFormatResponseJson = false },
                LoadTest = new LoadTestSettings { VuWarningThreshold = 150, RpsWarningThreshold = 1500, MaxHistoryEntries = 80 }
            };

            await store.SaveAsync(new GlobalConfig { Settings = settings });
            GlobalConfig loaded = await store.LoadAsync();

            Assert.Equal("custom-ocean", loaded.Settings.Appearance.ActiveThemeId);
            Assert.Equal("segoe", loaded.Settings.Appearance.UiFontFamily);
            Assert.Equal(16, loaded.Settings.Appearance.UiFontSize);
            Assert.Equal("jetbrains-mono", loaded.Settings.Appearance.EditorFontFamily);
            Assert.Equal(14, loaded.Settings.Appearance.EditorFontSize);
            Assert.Single(loaded.Settings.Appearance.CustomThemes);
            Assert.False(loaded.Settings.General.ReopenLastWorkspace);
            Assert.False(loaded.Settings.General.ConfirmUnsavedTabClose);
            Assert.False(loaded.Settings.Editor.WordWrap);
            Assert.Equal(4, loaded.Settings.Editor.TabSize);
            Assert.False(loaded.Settings.Editor.AutoFormatResponseJson);
            Assert.Equal(150, loaded.Settings.LoadTest.VuWarningThreshold);
            Assert.Equal(80, loaded.Settings.LoadTest.MaxHistoryEntries);

            // Verify defaults when Appearance is absent in legacy config.
            Assert.Equal("postman-dark", AppearanceSettings.DefaultThemeId);
            Assert.Equal("inter", AppearanceSettings.DefaultUiFontFamily);
            Assert.Equal(15, AppearanceSettings.DefaultUiFontSize);
            Assert.Equal("system-mono", AppearanceSettings.DefaultEditorFontFamily);
        }
        finally
        {
            Directory.Delete(tempRoot, recursive: true);
        }
    }
}

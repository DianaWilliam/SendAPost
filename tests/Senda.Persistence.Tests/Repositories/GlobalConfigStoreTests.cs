using Senda.Core.Domain;
using Senda.Persistence.Documents;
using Senda.Persistence.Repositories;

namespace Senda.Persistence.Tests.Repositories;

public sealed class GlobalConfigStoreTests
{
    [Fact]
    public async Task LoadAsync_WhenMissing_ShouldReturnEmpty()
    {
        using var temp = new TempDirectory();
        using var store = new GlobalConfigStore(baseDirectory: temp.FullPath);

        GlobalConfig loaded = await store.LoadAsync();

        Assert.Empty(loaded.Variables);
        Assert.Empty(loaded.RecentWorkspaces);
    }

    [Fact]
    public async Task SaveAndLoadAsync_ShouldIsolateGlobalSecretsAndRoundTripRecents()
    {
        using var temp = new TempDirectory();
        using var store = new GlobalConfigStore(baseDirectory: temp.FullPath);
        DateTimeOffset openedAt = new(2026, 12, 16, 18, 0, 0, TimeSpan.Zero);

        var config = new GlobalConfig
        {
            Variables =
            [
                new VariableDefinition("globalUrl", "https://global.senda.dev"),
                new VariableDefinition("masterToken", "global-secret-xyz", IsSecret: true)
            ],
            RecentWorkspaces =
            [
                new RecentWorkspaceEntry("Senda API", @"e:\workspaces\senda-api", openedAt)
            ]
        };

        await store.SaveAsync(config);

        string rawGlobalJson = await File.ReadAllTextAsync(Path.Combine(temp.FullPath, SchemaConstants.GlobalConfigFileName));
        string rawGlobalSecretsJson = await File.ReadAllTextAsync(Path.Combine(temp.FullPath, SchemaConstants.GlobalSecretsFileName));

        Assert.DoesNotContain("global-secret-xyz", rawGlobalJson, StringComparison.Ordinal);
        Assert.Contains("global-secret-xyz", rawGlobalSecretsJson, StringComparison.Ordinal);

        GlobalConfig loaded = await store.LoadAsync();
        Assert.Equal("global-secret-xyz", loaded.Variables.Single(v => v.Key == "masterToken").Value);
        RecentWorkspaceEntry recent = Assert.Single(loaded.RecentWorkspaces);
        Assert.Equal("Senda API", recent.Name);
        Assert.Equal(openedAt, recent.LastOpenedAtUtc);
    }

    [Fact]
    public async Task SaveAsync_UnderConcurrentCalls_ShouldRemainConsistent()
    {
        using var temp = new TempDirectory();
        using var store = new GlobalConfigStore(baseDirectory: temp.FullPath);

        Task[] tasks = Enumerable.Range(0, 10)
            .Select(i => Task.Run(() => store.SaveAsync(new GlobalConfig
            {
                Variables =
                [
                    new VariableDefinition("publicTag", $"tag-{i}"),
                    new VariableDefinition("secretToken", $"secret-{i}", IsSecret: true)
                ]
            })))
            .ToArray();

        await Task.WhenAll(tasks);

        GlobalConfig loaded = await store.LoadAsync();
        string publicValue = loaded.Variables.Single(v => v.Key == "publicTag").Value;
        string secretValue = loaded.Variables.Single(v => v.Key == "secretToken").Value;

        Assert.StartsWith("tag-", publicValue, StringComparison.Ordinal);
        Assert.Equal(publicValue.Replace("tag-", "secret-", StringComparison.Ordinal), secretValue);
    }

    [Fact]
    public async Task SaveAndLoadAsync_ShouldRoundTripLastActiveWorkspacePathAndSupportLegacyJson()
    {
        using var temp = new TempDirectory();
        using var store = new GlobalConfigStore(baseDirectory: temp.FullPath);

        string legacyJson = """{"schemaVersion":1,"variables":[],"recentWorkspaces":[]}""";
        await File.WriteAllTextAsync(Path.Combine(temp.FullPath, SchemaConstants.GlobalConfigFileName), legacyJson);
        GlobalConfig fromLegacy = await store.LoadAsync();
        Assert.Null(fromLegacy.LastActiveWorkspacePath);

        await store.SaveAsync(fromLegacy with { LastActiveWorkspacePath = @"e:\workspaces\demo" });
        GlobalConfig loaded = await store.LoadAsync();
        Assert.Equal(@"e:\workspaces\demo", loaded.LastActiveWorkspacePath);

        await store.SaveAsync(loaded with { LastActiveWorkspacePath = null });
        GlobalConfig cleared = await store.LoadAsync();
        Assert.Null(cleared.LastActiveWorkspacePath);
    }
}

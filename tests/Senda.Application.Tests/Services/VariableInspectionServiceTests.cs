using Senda.Application.Caching;
using Senda.Application.Contracts;
using Senda.Application.Execution;
using Senda.Application.Services;
using Senda.Application.State;
using Senda.Core.Domain;
using Senda.Core.Variables;
using Senda.Persistence.Repositories;

namespace Senda.Application.Tests.Services;

public sealed class VariableInspectionServiceTests
{
    [Fact]
    public async Task Inspect_ShouldResolvePrecedenceLayersAndMaskSecretsIncludingComposedValues()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        using var repository = new WorkspaceRepository();
        using var globalStore = new GlobalConfigStore(baseDirectory: appDir.FullPath);
        var watcherFactory = new FakeWorkspaceWatcherFactory();
        using var tracker = new ExecutionTracker();
        using var session = new WorkspaceSession(
            repository,
            globalStore,
            watcherFactory,
            new InMemoryResponseStore(),
            tracker);

        await session.SaveGlobalConfigAsync(new GlobalConfig
        {
            Variables =
            [
                new VariableDefinition("baseUrl", "https://global.test"),
                new VariableDefinition("globalOnly", "g-val"),
                new VariableDefinition("disabledVar", "ignored", Enabled: false)
            ]
        });

        WorkspaceSnapshot snapshot = await session.InitializeWorkspaceAsync(wsDir.FullPath, "Inspect WS");
        await repository.SaveWorkspaceConfigAsync(wsDir.FullPath, snapshot.Config with
        {
            Variables =
            [
                new VariableDefinition("baseUrl", "https://workspace.test"),
                new VariableDefinition("apiKey", "super-secret-value", IsSecret: true)
            ]
        });

        await repository.SaveEnvironmentAsync(wsDir.FullPath, new EnvironmentDefinition
        {
            Id = "env-dev",
            Name = "Dev",
            Variables =
            [
                new VariableDefinition("baseUrl", "https://dev.test"),
                new VariableDefinition("authHeader", "Bearer {{apiKey}}", IsSecret: false)
            ]
        });

        await session.ReloadCurrentWorkspaceAsync();
        session.SetActiveEnvironment("env-dev");
        session.SetRuntimeVariable("runtimeVar", "rt-value");

        var service = new VariableInspectionService(session, new VariableResolver());
        InspectVariablesResultDto result = service.Inspect();

        Assert.Equal("env-dev", result.ActiveEnvironmentId);
        Assert.DoesNotContain(result.Variables, v => v.Key == "disabledVar");

        InspectedVariableDto baseUrl = result.Variables.Single(v => v.Key == "baseUrl");
        Assert.Equal("Environment", baseUrl.EffectiveLayer);
        Assert.Equal("https://dev.test", baseUrl.PreviewValue);
        Assert.Equal(3, baseUrl.Layers.Count);

        InspectedVariableDto apiKey = result.Variables.Single(v => v.Key == "apiKey");
        Assert.True(apiKey.IsSecret);
        Assert.Equal("***", apiKey.PreviewValue);

        InspectedVariableDto authHeader = result.Variables.Single(v => v.Key == "authHeader");
        Assert.True(authHeader.IsSecret);
        Assert.Equal("***", authHeader.PreviewValue);

        InspectedVariableDto runtimeVar = result.Variables.Single(v => v.Key == "runtimeVar");
        Assert.Equal("Runtime", runtimeVar.EffectiveLayer);
        Assert.Equal("rt-value", runtimeVar.PreviewValue);
    }
}

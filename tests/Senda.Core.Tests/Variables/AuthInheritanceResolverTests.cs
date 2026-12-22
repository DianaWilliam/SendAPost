using Senda.Core.Curl;
using Senda.Core.Domain;
using Senda.Core.Variables;

namespace Senda.Core.Tests.Variables;

public sealed class AuthInheritanceResolverTests
{
    [Fact]
    public void Resolve_ShouldWalkRequestFolderWorkspaceChain()
    {
        var workspace = new WorkspaceConfig
        {
            Id = "ws",
            Name = "WS",
            Auth = new AuthDefinition { Type = AuthType.Bearer, Token = "ws-token" }
        };
        var rootFolder = new FolderDefinition
        {
            Id = "f1",
            Name = "API",
            RelativePath = "collections/api",
            Auth = new AuthDefinition { Type = AuthType.ApiKey, Key = "X-Api-Key", Value = "folder-key" }
        };
        var subFolder = new FolderDefinition
        {
            Id = "f2",
            Name = "Users",
            RelativePath = "collections/api/users",
            Auth = AuthDefinition.Inherit
        };
        var request = new RequestDefinition
        {
            Id = "r1",
            Name = "List",
            UrlTemplate = "https://example.test/users",
            Auth = AuthDefinition.Inherit
        };

        EffectiveAuthResult effective = AuthInheritanceResolver.Resolve(workspace, [rootFolder, subFolder], request);
        Assert.Equal(AuthType.ApiKey, effective.Auth.Type);
        Assert.Equal("Folder:collections/api", effective.Source);
        Assert.Equal("folder-key", effective.Auth.Value);
    }

    [Fact]
    public void Resolve_WhenNoneInFolderOrRequest_ShouldStopInheritance()
    {
        var workspace = new WorkspaceConfig
        {
            Id = "ws",
            Name = "WS",
            Auth = new AuthDefinition { Type = AuthType.Bearer, Token = "ws-token" }
        };
        var folder = new FolderDefinition
        {
            Id = "f1",
            Name = "Public",
            RelativePath = "collections/public",
            Auth = AuthDefinition.None
        };
        var request = new RequestDefinition
        {
            Id = "r1",
            Name = "Health",
            UrlTemplate = "https://example.test/health",
            Auth = AuthDefinition.Inherit
        };

        EffectiveAuthResult effective = AuthInheritanceResolver.Resolve(workspace, [folder], request);
        Assert.Equal(AuthType.None, effective.Auth.Type);
        Assert.Equal("None", effective.Source);
    }

    [Fact]
    public void AuthApplier_ShouldRespectManualHeaderAndMaskLiteralSecrets()
    {
        var auth = new AuthDefinition { Type = AuthType.Bearer, Token = "super-secret-literal" };
        var resolver = new VariableResolver();

        AuthApplicationResult masked = AuthApplier.ApplyForPreview(
            auth,
            [],
            [],
            VariableScopeChain.Empty,
            resolver,
            maskSecrets: true);

        Assert.True(masked.HasMaskedSecrets);
        var authHeader = Assert.Single(masked.HeadersToAdd);
        Assert.Equal("Authorization", authHeader.Key);
        Assert.Equal("Bearer ***", authHeader.Value);
        Assert.DoesNotContain("super-secret-literal", authHeader.Value, StringComparison.Ordinal);

        AuthApplicationResult skipped = AuthApplier.ApplyForPreview(
            auth,
            [new KeyValuePair<string, string>("Authorization", "Custom manual")],
            [],
            VariableScopeChain.Empty,
            resolver,
            maskSecrets: false);
        Assert.Empty(skipped.HeadersToAdd);
    }

    [Fact]
    public void CurlExporter_ShouldIncludeEffectiveAuthMaskedByDefault()
    {
        var exporter = new CurlExporter();
        var request = new RequestDefinition
        {
            Id = "r1",
            Name = "Test",
            UrlTemplate = "https://example.test/data"
        };
        var effectiveAuth = new AuthDefinition { Type = AuthType.Bearer, Token = "literal-token-value" };

        CurlExportResult masked = exporter.Export(
            request,
            VariableScopeChain.Empty,
            new CurlExportOptions(CurlExportMode.Resolved, CurlShellFormat.Bash, RevealSecrets: false, EffectiveAuth: effectiveAuth));
        Assert.Contains("Authorization: Bearer ***", masked.Command, StringComparison.Ordinal);
        Assert.DoesNotContain("literal-token-value", masked.Command, StringComparison.Ordinal);

        CurlExportResult revealed = exporter.Export(
            request,
            VariableScopeChain.Empty,
            new CurlExportOptions(CurlExportMode.Resolved, CurlShellFormat.Bash, RevealSecrets: true, EffectiveAuth: effectiveAuth));
        Assert.Contains("Authorization: Bearer literal-token-value", revealed.Command, StringComparison.Ordinal);
    }
}

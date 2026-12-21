using Senda.Core.Curl;
using Senda.Core.Domain;
using Senda.Core.Variables;

namespace Senda.Core.Tests.Curl;

public sealed class CurlExporterTests
{
    private readonly CurlExporter _exporter = new();

    private static RequestDefinition CreateSampleRequest() => new()
    {
        Id = "req-1",
        Name = "Create User",
        Method = "POST",
        UrlTemplate = "{{baseUrl}}/users",
        QueryParams = [new KeyValueEntry("dryRun", "true")],
        Headers = [new KeyValueEntry("Authorization", "Bearer {{apiToken}}")],
        Body = new JsonBody("{\"name\":\"Ada O'Connor\"}"),
        Transport = new TransportProfile { VerifySsl = false, FollowRedirects = true }
    };

    private static VariableScopeChain CreateScopes() => VariableScopeChain.Empty
        .WithLayer(
            VariableLayer.Environment,
            new[]
            {
                new VariableDefinition("baseUrl", "https://api.senda.dev"),
                new VariableDefinition("apiToken", "super-secret-token", IsSecret: true)
            });

    [Fact]
    public void Export_ShouldMaskSecretsByDefaultInResolvedMode()
    {
        CurlExportResult result = _exporter.Export(
            CreateSampleRequest(),
            CreateScopes(),
            new CurlExportOptions(CurlExportMode.Resolved, CurlShellFormat.Bash, RevealSecrets: false));

        Assert.Contains("curl \\\n", result.Command, StringComparison.Ordinal);
        Assert.Contains("-X POST", result.Command, StringComparison.Ordinal);
        Assert.Contains("-k", result.Command, StringComparison.Ordinal);
        Assert.Contains("-L", result.Command, StringComparison.Ordinal);
        Assert.Contains("'Authorization: Bearer ***'", result.Command, StringComparison.Ordinal);
        Assert.DoesNotContain("super-secret-token", result.Command, StringComparison.Ordinal);
        Assert.Contains("'https://api.senda.dev/users?dryRun=true'", result.Command, StringComparison.Ordinal);
        Assert.Contains("Content-Type: application/json", result.Command, StringComparison.Ordinal);
        Assert.Contains("Ada O'\\''Connor", result.Command, StringComparison.Ordinal);
    }

    [Fact]
    public void Export_ShouldRevealSecretsWhenExplicitlyRequested()
    {
        CurlExportResult result = _exporter.Export(
            CreateSampleRequest(),
            CreateScopes(),
            new CurlExportOptions(CurlExportMode.Resolved, CurlShellFormat.Bash, RevealSecrets: true));

        Assert.Contains("'Authorization: Bearer super-secret-token'", result.Command, StringComparison.Ordinal);
    }

    [Fact]
    public void Export_ShouldKeepTemplatesAndUsePowerShellQuoting()
    {
        CurlExportResult result = _exporter.Export(
            CreateSampleRequest(),
            CreateScopes(),
            new CurlExportOptions(CurlExportMode.Template, CurlShellFormat.PowerShell));

        Assert.StartsWith("curl.exe `", result.Command, StringComparison.Ordinal);
        Assert.Contains("'Authorization: Bearer {{apiToken}}'", result.Command, StringComparison.Ordinal);
        Assert.Contains("'{{baseUrl}}/users?dryRun=true'", result.Command, StringComparison.Ordinal);
        Assert.Contains("Ada O''Connor", result.Command, StringComparison.Ordinal);
    }

    [Fact]
    public void Export_ShouldWarnOnUnresolvedVariablesWithoutFailing()
    {
        var req = new RequestDefinition
        {
            Id = "req-2",
            Name = "Unresolved",
            Method = "GET",
            UrlTemplate = "{{missingHost}}/items"
        };

        CurlExportResult result = _exporter.Export(req, VariableScopeChain.Empty);

        Assert.Contains("{{missingHost}}/items", result.Command, StringComparison.Ordinal);
        Assert.True(result.ResolutionReport.HasWarnings);
        Assert.Contains("missingHost", result.ResolutionReport.UnresolvedVariables);
        Assert.NotEmpty(result.Warnings);
    }
}

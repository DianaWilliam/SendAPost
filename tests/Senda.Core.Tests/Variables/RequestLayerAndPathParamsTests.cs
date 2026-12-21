using Senda.Core.Curl;
using Senda.Core.Domain;
using Senda.Core.Variables;

namespace Senda.Core.Tests.Variables;

public sealed class RequestLayerAndPathParamsTests
{
    [Fact]
    public void RequestResolver_AppliesSixLayerPrecedence_AndPathParams()
    {
        VariableScopeChain scopes = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Global, [new VariableDefinition("envKey", "global"), new VariableDefinition("baseUrl", "https://global.example.com")])
            .WithLayer(VariableLayer.Workspace, [new VariableDefinition("envKey", "workspace")])
            .WithLayer(VariableLayer.Environment, [new VariableDefinition("envKey", "environment"), new VariableDefinition("baseUrl", "https://api.example.com"), new VariableDefinition("dataKey", "env")])
            .WithLayer(VariableLayer.DataFile, [new VariableDefinition("dataKey", "datafile")])
            .WithLayer(VariableLayer.Runtime, [new VariableDefinition("runtimeKey", "runtime")]);

        var request = new RequestDefinition
        {
            Id = "req-1",
            Name = "Get Pokemon",
            Method = "GET",
            UrlTemplate = "{{baseUrl}}/pokemon/:id",
            PathParams =
            [
                new KeyValueEntry("id", "{{pokemonId}}", Enabled: true)
            ],
            QueryParams =
            [
                new KeyValueEntry("env", "{{envKey}}", Enabled: true),
                new KeyValueEntry("data", "{{dataKey}}", Enabled: true),
                new KeyValueEntry("rt", "{{runtimeKey}}", Enabled: true)
            ],
            Variables =
            [
                new VariableDefinition("envKey", "request"),
                new VariableDefinition("dataKey", "request"),
                new VariableDefinition("runtimeKey", "request"),
                new VariableDefinition("pokemonId", "pikachu")
            ]
        };

        RequestResolutionResult result = new RequestResolver().Resolve(request, scopes);
        RequestResolutionSuccess success = Assert.IsType<RequestResolutionSuccess>(result);

        Assert.Equal(
            "https://api.example.com/pokemon/pikachu?env=request&data=datafile&rt=runtime",
            success.Request.Url.AbsoluteUri);
    }

    [Fact]
    public void CurlExporter_ResolvesRequestVariablesAndPathParams_WhenResolvedMode()
    {
        var scopes = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Environment, [new VariableDefinition("baseUrl", "https://pokeapi.co/api/v2")]);

        var request = new RequestDefinition
        {
            Id = "req-curl",
            Name = "Get Pokemon",
            Method = "GET",
            UrlTemplate = "{{baseUrl}}/pokemon/:id",
            PathParams = [new KeyValueEntry("id", "{{pokeId}}", Enabled: true)],
            Variables = [new VariableDefinition("pokeId", "bulbasaur")]
        };

        CurlExportResult exported = new CurlExporter().Export(
            request,
            scopes,
            new CurlExportOptions { Mode = CurlExportMode.Resolved, Format = CurlShellFormat.Bash });

        Assert.Contains("https://pokeapi.co/api/v2/pokemon/bulbasaur", exported.Command, StringComparison.Ordinal);
    }
}

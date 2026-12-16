using Senda.Core.Domain;
using Senda.Core.Variables;

namespace Senda.Core.Tests.Variables;

public sealed class VariableResolverTests
{
    private readonly VariableResolver _resolver = new();

    [Fact]
    public void Resolve_ShouldRespectFiveLayerPrecedence()
    {
        var scopes = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Global, new Dictionary<string, VariableValue> { ["v"] = new("global") })
            .WithLayer(VariableLayer.Workspace, new Dictionary<string, VariableValue> { ["v"] = new("workspace") })
            .WithLayer(VariableLayer.Environment, new Dictionary<string, VariableValue> { ["v"] = new("env") })
            .WithLayer(VariableLayer.DataFile, new Dictionary<string, VariableValue> { ["v"] = new("data") })
            .WithLayer(VariableLayer.Runtime, new Dictionary<string, VariableValue> { ["v"] = new("runtime") });

        VariableResolutionResult result = _resolver.Resolve("{{v}}", scopes);

        Assert.Equal("runtime", result.Value);
        Assert.Equal(VariableLayer.Runtime, Assert.Single(result.Report.ResolvedVariables).SourceLayer);
    }

    [Fact]
    public void Resolve_ShouldTrimWhitespaceAndPreserveCaseSensitivity()
    {
        var scopes = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Environment, new Dictionary<string, VariableValue>
            {
                ["userId"] = new("42")
            });

        VariableResolutionResult result = _resolver.Resolve("{{  userId  }}-{{userid}}", scopes);

        Assert.Equal("42-{{userid}}", result.Value);
        Assert.Equal(["userid"], result.Report.UnresolvedVariables);
    }

    [Fact]
    public void Resolve_ShouldSupportNestedVariablesAndNotTreatSiblingsAsCycle()
    {
        var scopes = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Environment, new Dictionary<string, VariableValue>
            {
                ["protocol"] = new("https"),
                ["host"] = new("api.senda.dev"),
                ["baseUrl"] = new("{{protocol}}://{{host}}")
            });

        VariableResolutionResult result = _resolver.Resolve("{{baseUrl}}/v1/{{host}}", scopes);

        Assert.Equal("https://api.senda.dev/v1/api.senda.dev", result.Value);
        Assert.False(result.Report.HasWarnings);
    }

    [Fact]
    public void Resolve_ShouldDetectDirectAndIndirectCyclesWithoutOverflow()
    {
        var scopes = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Environment, new Dictionary<string, VariableValue>
            {
                ["a"] = new("{{b}}"),
                ["b"] = new("{{a}}")
            });

        VariableResolutionResult result = _resolver.Resolve("{{a}}", scopes);

        Assert.Equal("{{a}}", result.Value);
        Assert.True(result.Report.HasWarnings);
        Assert.Contains("a", result.Report.CyclicVariables);
    }

    [Fact]
    public void Resolve_ShouldDetectDirectSelfCycleWithoutMaxDepthWarning()
    {
        var scopes = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Environment, new Dictionary<string, VariableValue>
            {
                ["a"] = new("{{a}}")
            });

        VariableResolutionResult result = _resolver.Resolve("{{a}}", scopes);

        Assert.Equal("{{a}}", result.Value);
        Assert.Contains("a", result.Report.CyclicVariables);
        Assert.Empty(result.Report.MaxDepthExceededVariables);
    }

    [Fact]
    public void Resolve_ShouldReportMaxDepthExceededSeparatelyFromCycles()
    {
        var resolver = new VariableResolver(maxDepth: 2);
        var scopes = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Environment, new Dictionary<string, VariableValue>
            {
                ["v1"] = new("{{v2}}"),
                ["v2"] = new("{{v3}}"),
                ["v3"] = new("{{v4}}"),
                ["v4"] = new("final")
            });

        VariableResolutionResult result = resolver.Resolve("{{v1}}", scopes);

        Assert.Equal("{{v3}}", result.Value);
        Assert.True(result.Report.HasWarnings);
        Assert.Empty(result.Report.CyclicVariables);
        Assert.Contains("v3", result.Report.MaxDepthExceededVariables);
    }

    [Fact]
    public void Resolve_ShouldMaskSecretValuesInReport()
    {
        var scopes = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Environment, new Dictionary<string, VariableValue>
            {
                ["apiKey"] = new("super-secret-token", IsSecret: true)
            });

        VariableResolutionResult result = _resolver.Resolve("Bearer {{apiKey}}", scopes);

        Assert.Equal("Bearer super-secret-token", result.Value);
        ResolvedVariableInfo info = Assert.Single(result.Report.ResolvedVariables);
        Assert.True(info.IsSecret);
        Assert.Equal("***", info.ResolvedValuePreview);
    }

    [Fact]
    public void Resolve_ShouldPropagateSecretMaskingToCompositeVariables()
    {
        var scopes = VariableScopeChain.Empty
            .WithLayer(VariableLayer.Environment, new Dictionary<string, VariableValue>
            {
                ["apiKey"] = new("super-secret-token", IsSecret: true),
                ["authHeader"] = new("Bearer {{apiKey}}", IsSecret: false)
            });

        VariableResolutionResult result = _resolver.Resolve("{{authHeader}}", scopes);

        Assert.Equal("Bearer super-secret-token", result.Value);
        ResolvedVariableInfo authInfo = Assert.Single(result.Report.ResolvedVariables, v => v.Key == "authHeader");
        Assert.True(authInfo.IsSecret);
        Assert.Equal("***", authInfo.ResolvedValuePreview);
    }

    [Fact]
    public void WithLayer_ShouldPreserveParentScopeImmutability()
    {
        var sourceDict = new Dictionary<string, VariableValue>
        {
            ["token"] = new("initial")
        };

        VariableScopeChain parent = VariableScopeChain.Empty.WithLayer(VariableLayer.Environment, sourceDict);
        sourceDict["token"] = new("mutated-outside");

        VariableScopeChain child = parent.WithLayer(
            VariableLayer.Runtime,
            new Dictionary<string, VariableValue>
            {
                ["token"] = new("override")
            });

        Assert.Equal("initial", _resolver.Resolve("{{token}}", parent).Value);
        Assert.Equal("override", _resolver.Resolve("{{token}}", child).Value);
    }
}

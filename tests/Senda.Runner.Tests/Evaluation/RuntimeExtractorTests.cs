using System.Text.Json;
using Senda.Core.Inspection;
using Senda.Core.Variables;
using Senda.Runner.Evaluation;
using Senda.Runner.Models;

namespace Senda.Runner.Tests.Evaluation;

public sealed class RuntimeExtractorTests
{
    private readonly RuntimeExtractor _extractor = new(new JsonPathEvaluator());

    [Fact]
    public void Extract_ExtractsScalarsObjectsAndMasksSecrets()
    {
        using JsonDocument doc = JsonDocument.Parse("""{"token":"super-secret-value","user":{"id":7,"name":"Ana"}}""");
        var runtime = new Dictionary<string, VariableValue>(StringComparer.Ordinal);

        ExtractionRule[] rules =
        [
            new("$.token", "authToken", IsSecret: true, FailIfMissing: true),
            new("$.user.id", "userId"),
            new("$.user", "userObj"),
            new("$.missing", "missingKey", FailIfMissing: false)
        ];

        IReadOnlyList<ExtractionResult> results = _extractor.Extract(rules, doc, null, runtime, out bool anyExtracted);

        Assert.True(anyExtracted);
        Assert.Equal(4, results.Count);

        Assert.True(results[0].Succeeded);
        Assert.True(results[0].IsSecret);
        Assert.Equal(RuntimeExtractor.SecretMask, results[0].ValuePreview);
        Assert.Equal("super-secret-value", runtime["authToken"].Value);
        Assert.True(runtime["authToken"].IsSecret);

        Assert.True(results[1].Succeeded);
        Assert.Equal("7", results[1].ValuePreview);
        Assert.Equal("7", runtime["userId"].Value);

        Assert.True(results[2].Succeeded);
        Assert.Contains("\"name\":\"Ana\"", runtime["userObj"].Value, StringComparison.Ordinal);

        Assert.False(results[3].Succeeded);
        Assert.False(runtime.ContainsKey("missingKey"));
    }

    [Fact]
    public void Extract_HandlesInvalidJsonGracefully()
    {
        var runtime = new Dictionary<string, VariableValue>(StringComparer.Ordinal);
        IReadOnlyList<ExtractionResult> results = _extractor.Extract(
            [new("$.token", "authToken", FailIfMissing: true)],
            parsedJson: null,
            jsonParseError: "Not JSON.",
            runtime,
            out bool anyExtracted);

        Assert.False(anyExtracted);
        Assert.False(results[0].Succeeded);
        Assert.Equal("Not JSON.", results[0].ErrorMessage);
    }
}

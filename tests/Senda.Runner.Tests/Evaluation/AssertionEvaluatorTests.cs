using System.Text;
using System.Text.Json;
using Senda.Core.Domain;
using Senda.Core.Inspection;
using Senda.Runner.Evaluation;
using Senda.Runner.Models;

namespace Senda.Runner.Tests.Evaluation;

public sealed class AssertionEvaluatorTests
{
    private readonly AssertionEvaluator _evaluator = new(new JsonPathEvaluator());

    [Fact]
    public void Evaluate_ValidatesAllSupportedAssertionKinds()
    {
        const string body = """{"status":"Ok","user":{"id":42,"email":"alice@senda.dev"}}""";
        HttpResponseSnapshot response = CreateSnapshot(201, body, TimeSpan.FromMilliseconds(120),
            new KeyValuePair<string, string>("X-Request-Id", "abc-123"),
            new KeyValuePair<string, string>("Content-Type", "application/json"));

        using JsonDocument doc = JsonDocument.Parse(body);
        var lazyText = new Lazy<string>(response.DecodeBodyAsText);

        AssertionRule[] rules =
        [
            new() { Kind = AssertionKind.StatusCodeEquals, ExpectedInt = 201 },
            new() { Kind = AssertionKind.StatusCodeEquals, ExpectedInt = 200 },
            new() { Kind = AssertionKind.StatusCodeRange, MinInt = 200, MaxInt = 299 },
            new() { Kind = AssertionKind.StatusCodeRange, MinInt = 400, MaxInt = 499 },
            new() { Kind = AssertionKind.MaxDurationMs, MaxDurationMs = 200 },
            new() { Kind = AssertionKind.MaxDurationMs, MaxDurationMs = 50 },
            new() { Kind = AssertionKind.HeaderExists, Target = "x-request-id" },
            new() { Kind = AssertionKind.HeaderExists, Target = "x-missing" },
            new() { Kind = AssertionKind.HeaderEquals, Target = "X-Request-Id", ExpectedValue = "ABC-123", IgnoreCase = true },
            new() { Kind = AssertionKind.HeaderEquals, Target = "X-Request-Id", ExpectedValue = "ABC-123", IgnoreCase = false },
            new() { Kind = AssertionKind.BodyContains, ExpectedValue = "alice@senda.dev" },
            new() { Kind = AssertionKind.BodyContains, ExpectedValue = "bob@senda.dev" },
            new() { Kind = AssertionKind.JsonPathExists, Target = "$.user.id" },
            new() { Kind = AssertionKind.JsonPathExists, Target = "$.user.missing" },
            new() { Kind = AssertionKind.JsonPathEquals, Target = "$.status", ExpectedValue = "ok", IgnoreCase = true },
            new() { Kind = AssertionKind.JsonPathEquals, Target = "$.user.id", ExpectedValue = "99" },
            new() { Kind = AssertionKind.JsonPathContains, Target = "$.user.email", ExpectedValue = "@senda.dev" },
            new() { Kind = AssertionKind.JsonPathContains, Target = "$.user.email", ExpectedValue = "@other.dev" }
        ];

        IReadOnlyList<AssertionResult> results = _evaluator.Evaluate(response, rules, doc, null, lazyText);

        Assert.Equal(rules.Length, results.Count);
        for (int i = 0; i < rules.Length; i += 2)
        {
            Assert.True(results[i].Passed, $"Expected rule {i} ({rules[i].Kind}) to pass.");
            Assert.False(results[i + 1].Passed, $"Expected rule {i + 1} ({rules[i + 1].Kind}) to fail.");
        }
    }

    [Fact]
    public void Evaluate_JsonPathFailsCleanlyOnInvalidJsonOrInvalidExpression()
    {
        HttpResponseSnapshot response = CreateSnapshot(200, "plain text", TimeSpan.FromMilliseconds(10));
        var lazyText = new Lazy<string>(response.DecodeBodyAsText);

        IReadOnlyList<AssertionResult> invalidJsonResults = _evaluator.Evaluate(
            response,
            [new() { Kind = AssertionKind.JsonPathExists, Target = "$.id" }],
            parsedJson: null,
            jsonParseError: "Invalid JSON payload.",
            lazyText);

        Assert.False(invalidJsonResults[0].Passed);
        Assert.Equal("Invalid JSON payload.", invalidJsonResults[0].ErrorMessage);

        using JsonDocument doc = JsonDocument.Parse("""{"id":1}""");
        IReadOnlyList<AssertionResult> invalidPathResults = _evaluator.Evaluate(
            response,
            [new() { Kind = AssertionKind.JsonPathEquals, Target = "$[unclosed", ExpectedValue = "1" }],
            doc,
            jsonParseError: null,
            lazyText);

        Assert.False(invalidPathResults[0].Passed);
        Assert.False(string.IsNullOrWhiteSpace(invalidPathResults[0].ErrorMessage));
    }

    private static HttpResponseSnapshot CreateSnapshot(
        int statusCode,
        string body,
        TimeSpan duration,
        params KeyValuePair<string, string>[] headers)
    {
        byte[] bytes = Encoding.UTF8.GetBytes(body);
        return new HttpResponseSnapshot
        {
            StatusCode = statusCode,
            ReasonPhrase = "OK",
            HttpVersion = new Version(1, 1),
            Headers = headers,
            Body = bytes,
            Metrics = new ResponseMetrics(
                DateTimeOffset.UtcNow,
                duration,
                duration,
                bytes.LongLength,
                0)
        };
    }
}

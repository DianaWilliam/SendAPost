using System.Text.Json;
using Senda.Core.Inspection;

namespace Senda.Core.Tests.Inspection;

public sealed class JsonPathEvaluatorTests
{
    private const string SampleJson = """
    {
      "store": {
        "name": "Senda Books",
        "content-type": "application/json",
        "a.b": "dotted",
        "quote\"key": "quoted",
        "books": [
          { "id": 1, "title": "Clean Architecture", "price": 39.9, "inStock": true, "tags": ["arch", "design"] },
          { "id": 2, "title": "Designing Data-Intensive", "price": 45.0, "inStock": false, "email": "data@books.test" },
          { "id": 3, "title": "Domain-Driven Design", "price": 52.5, "inStock": true },
          { "id": 4, "title": "Refactoring", "price": 29.0, "inStock": true, "email": "ref@books.test" }
        ]
      }
    }
    """;

    private readonly JsonPathEvaluator _evaluator = new();

    [Fact]
    public void Evaluate_ShouldSupportRootSimpleAndBracketProperties()
    {
        using JsonDocument doc = JsonDocument.Parse(SampleJson);

        JsonPathEvaluationResult rootResult = _evaluator.Evaluate(doc.RootElement, "$");
        Assert.True(rootResult.IsSuccess);
        Assert.Single(rootResult.Matches);
        Assert.Equal("$", rootResult.Matches[0].NormalizedPath);
        Assert.Equal(JsonValueCategory.Object, rootResult.Matches[0].Kind);

        JsonPathEvaluationResult hyphenResult = _evaluator.Evaluate(doc.RootElement, "$.store.content-type");
        Assert.True(hyphenResult.IsSuccess);
        Assert.Single(hyphenResult.Matches);
        Assert.Equal("application/json", hyphenResult.Matches[0].DisplayValue);
        Assert.Equal("$.store['content-type']", hyphenResult.Matches[0].NormalizedPath);

        JsonPathEvaluationResult dottedResult = _evaluator.Evaluate(doc.RootElement, "$.store['a.b']");
        Assert.True(dottedResult.IsSuccess);
        Assert.Single(dottedResult.Matches);
        Assert.Equal("dotted", dottedResult.Matches[0].DisplayValue);
        Assert.Equal("$.store['a.b']", dottedResult.Matches[0].NormalizedPath);

        JsonPathEvaluationResult quotedResult = _evaluator.Evaluate(doc.RootElement, "$.store[\"quote\\\"key\"]");
        Assert.True(quotedResult.IsSuccess);
        Assert.Single(quotedResult.Matches);
        Assert.Equal("quoted", quotedResult.Matches[0].DisplayValue);
        Assert.Equal("$.store['quote\"key']", quotedResult.Matches[0].NormalizedPath);
    }

    [Fact]
    public void Evaluate_ShouldSupportArrayIndicesAndOutOfBounds()
    {
        using JsonDocument doc = JsonDocument.Parse(SampleJson);

        JsonPathEvaluationResult first = _evaluator.Evaluate(doc.RootElement, "$.store.books[0].title");
        Assert.True(first.IsSuccess);
        Assert.Single(first.Matches);
        Assert.Equal("Clean Architecture", first.Matches[0].DisplayValue);
        Assert.Equal("$.store.books[0].title", first.Matches[0].NormalizedPath);

        JsonPathEvaluationResult last = _evaluator.Evaluate(doc.RootElement, "$.store.books[-1].id");
        Assert.True(last.IsSuccess);
        Assert.Single(last.Matches);
        Assert.Equal("4", last.Matches[0].DisplayValue);
        Assert.Equal("$.store.books[3].id", last.Matches[0].NormalizedPath);

        JsonPathEvaluationResult outOfRange = _evaluator.Evaluate(doc.RootElement, "$.store.books[99]");
        Assert.True(outOfRange.IsSuccess);
        Assert.Empty(outOfRange.Matches);
        Assert.Equal(0, outOfRange.TotalMatches);
    }

    [Fact]
    public void Evaluate_ShouldSupportWildcardsAndUnions()
    {
        using JsonDocument doc = JsonDocument.Parse(SampleJson);

        JsonPathEvaluationResult wildcard = _evaluator.Evaluate(doc.RootElement, "$.store.books[*].id");
        Assert.True(wildcard.IsSuccess);
        Assert.Equal(["1", "2", "3", "4"], wildcard.Matches.Select(m => m.DisplayValue));

        JsonPathEvaluationResult objectWildcard = _evaluator.Evaluate(doc.RootElement, "$.store.books[0].*");
        Assert.True(objectWildcard.IsSuccess);
        Assert.Equal(5, objectWildcard.Matches.Count);

        JsonPathEvaluationResult indexUnion = _evaluator.Evaluate(doc.RootElement, "$.store.books[0,2].id");
        Assert.True(indexUnion.IsSuccess);
        Assert.Equal(["1", "3"], indexUnion.Matches.Select(m => m.DisplayValue));

        JsonPathEvaluationResult nameUnion = _evaluator.Evaluate(doc.RootElement, "$.store.books[1]['id','title']");
        Assert.True(nameUnion.IsSuccess);
        Assert.Equal(["2", "Designing Data-Intensive"], nameUnion.Matches.Select(m => m.DisplayValue));
    }

    [Fact]
    public void Evaluate_ShouldSupportSlicesAndRejectZeroStep()
    {
        using JsonDocument doc = JsonDocument.Parse(SampleJson);

        JsonPathEvaluationResult range = _evaluator.Evaluate(doc.RootElement, "$.store.books[1:3].id");
        Assert.True(range.IsSuccess);
        Assert.Equal(["2", "3"], range.Matches.Select(m => m.DisplayValue));

        JsonPathEvaluationResult stepped = _evaluator.Evaluate(doc.RootElement, "$.store.books[::2].id");
        Assert.True(stepped.IsSuccess);
        Assert.Equal(["1", "3"], stepped.Matches.Select(m => m.DisplayValue));

        JsonPathEvaluationResult reversed = _evaluator.Evaluate(doc.RootElement, "$.store.books[::-1].id");
        Assert.True(reversed.IsSuccess);
        Assert.Equal(["4", "3", "2", "1"], reversed.Matches.Select(m => m.DisplayValue));

        JsonPathEvaluationResult tail = _evaluator.Evaluate(doc.RootElement, "$.store.books[-2:].id");
        Assert.True(tail.IsSuccess);
        Assert.Equal(["3", "4"], tail.Matches.Select(m => m.DisplayValue));

        JsonPathEvaluationResult hugeStep = _evaluator.Evaluate(doc.RootElement, "$.store.books[1:4:2147483647].id");
        Assert.True(hugeStep.IsSuccess);
        Assert.Equal(["2"], hugeStep.Matches.Select(m => m.DisplayValue));

        JsonPathEvaluationResult hugeNegativeStart = _evaluator.Evaluate(doc.RootElement, "$.store.books[-2147483648:2].id");
        Assert.True(hugeNegativeStart.IsSuccess);
        Assert.Equal(["1", "2"], hugeNegativeStart.Matches.Select(m => m.DisplayValue));

        JsonPathEvaluationResult zeroStep = _evaluator.Evaluate(doc.RootElement, "$.store.books[0:2:0]");
        Assert.False(zeroStep.IsSuccess);
        Assert.NotNull(zeroStep.ErrorPosition);
    }

    [Fact]
    public void Evaluate_ShouldSupportRecursiveDescendant()
    {
        using JsonDocument doc = JsonDocument.Parse(SampleJson);

        JsonPathEvaluationResult allIds = _evaluator.Evaluate(doc.RootElement, "$..id");
        Assert.True(allIds.IsSuccess);
        Assert.Equal(["1", "2", "3", "4"], allIds.Matches.Select(m => m.DisplayValue));
        Assert.Equal("$.store.books[2].id", allIds.Matches[2].NormalizedPath);

        JsonPathEvaluationResult allTagged = _evaluator.Evaluate(doc.RootElement, "$.store.books[0]..[*]");
        Assert.True(allTagged.IsSuccess);
        Assert.Contains(allTagged.Matches, m => m.NormalizedPath == "$.store.books[0].tags[1]" && m.DisplayValue == "design");
    }

    [Fact]
    public void Evaluate_ShouldSupportFiltersAndLogicalOperators()
    {
        using JsonDocument doc = JsonDocument.Parse(SampleJson);

        JsonPathEvaluationResult comparison = _evaluator.Evaluate(
            doc.RootElement,
            "$.store.books[?(@.inStock == true && @.price < 40)].id");
        Assert.True(comparison.IsSuccess);
        Assert.Equal(["1", "4"], comparison.Matches.Select(m => m.DisplayValue));

        JsonPathEvaluationResult withoutOuterParens = _evaluator.Evaluate(
            doc.RootElement,
            "$.store.books[?@.price >= 45 || (@.id != 1 && @.inStock == false)].id");
        Assert.True(withoutOuterParens.IsSuccess);
        Assert.Equal(["2", "3"], withoutOuterParens.Matches.Select(m => m.DisplayValue));

        JsonPathEvaluationResult missingProperty = _evaluator.Evaluate(
            doc.RootElement,
            "$.store.books[?(!@.email)].id");
        Assert.True(missingProperty.IsSuccess);
        Assert.Equal(["1", "3"], missingProperty.Matches.Select(m => m.DisplayValue));

        JsonPathEvaluationResult falseBool = _evaluator.Evaluate(
            doc.RootElement,
            "$.store.books[?(@.inStock == false)].id");
        Assert.True(falseBool.IsSuccess);
        Assert.Equal(["2"], falseBool.Matches.Select(m => m.DisplayValue));

        JsonPathEvaluationResult existence = _evaluator.Evaluate(
            doc.RootElement,
            "$.store.books[?(@.email)].id");
        Assert.True(existence.IsSuccess);
        Assert.Equal(["2", "4"], existence.Matches.Select(m => m.DisplayValue));

        JsonPathEvaluationResult lessOrEqualGreater = _evaluator.Evaluate(
            doc.RootElement,
            "$.store.books[?(@.price <= 45.0 && @.price > 39.9)].id");
        Assert.True(lessOrEqualGreater.IsSuccess);
        Assert.Equal(["2"], lessOrEqualGreater.Matches.Select(m => m.DisplayValue));
    }

    [Fact]
    public void Evaluate_ShouldRespectMaxMatchesAndReportTruncatedTotalCount()
    {
        using JsonDocument doc = JsonDocument.Parse(SampleJson);

        JsonPathEvaluationResult result = _evaluator.Evaluate(doc.RootElement, "$.store.books[*].id", maxMatches: 2);
        Assert.True(result.IsSuccess);
        Assert.True(result.Truncated);
        Assert.Equal(4, result.TotalMatches);
        Assert.Equal(2, result.Matches.Count);
        Assert.Equal(["1", "2"], result.Matches.Select(m => m.DisplayValue));
    }

    [Theory]
    [InlineData("", 0)]
    [InlineData("store.books", 0)]
    [InlineData("$.store.", 8)]
    [InlineData("$.store.books[", 13)]
    [InlineData("$.store['unterminated]", 8)]
    [InlineData("$.store.books[?(@.id == )]", 24)]
    public void Evaluate_ShouldReturnErrorPositionForInvalidSyntax(string expression, int expectedPosition)
    {
        using JsonDocument doc = JsonDocument.Parse(SampleJson);

        JsonPathEvaluationResult result = _evaluator.Evaluate(doc.RootElement, expression);
        Assert.False(result.IsSuccess);
        Assert.False(string.IsNullOrWhiteSpace(result.ErrorMessage));
        Assert.Equal(expectedPosition, result.ErrorPosition);
    }
}

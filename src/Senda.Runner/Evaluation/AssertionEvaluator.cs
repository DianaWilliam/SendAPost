using System.Globalization;
using System.Text.Json;
using Senda.Core.Domain;
using Senda.Core.Inspection;
using Senda.Runner.Models;

namespace Senda.Runner.Evaluation;

public interface IAssertionEvaluator
{
    IReadOnlyList<AssertionResult> Evaluate(
        HttpResponseSnapshot response,
        IReadOnlyList<AssertionRule> rules,
        JsonDocument? parsedJson,
        string? jsonParseError,
        Lazy<string> lazyBodyText);
}

public sealed class AssertionEvaluator(IJsonPathEvaluator jsonPathEvaluator) : IAssertionEvaluator
{
    private readonly IJsonPathEvaluator _jsonPathEvaluator =
        jsonPathEvaluator ?? throw new ArgumentNullException(nameof(jsonPathEvaluator));

    public IReadOnlyList<AssertionResult> Evaluate(
        HttpResponseSnapshot response,
        IReadOnlyList<AssertionRule> rules,
        JsonDocument? parsedJson,
        string? jsonParseError,
        Lazy<string> lazyBodyText)
    {
        ArgumentNullException.ThrowIfNull(response);
        ArgumentNullException.ThrowIfNull(rules);
        ArgumentNullException.ThrowIfNull(lazyBodyText);

        if (rules.Count == 0)
        {
            return [];
        }

        var results = new AssertionResult[rules.Count];
        for (int i = 0; i < rules.Count; i++)
        {
            results[i] = EvaluateSingle(response, rules[i], parsedJson, jsonParseError, lazyBodyText);
        }

        return results;
    }

    private AssertionResult EvaluateSingle(
        HttpResponseSnapshot response,
        AssertionRule rule,
        JsonDocument? parsedJson,
        string? jsonParseError,
        Lazy<string> lazyBodyText)
    {
        string label = BuildLabel(rule);

        return rule.Kind switch
        {
            AssertionKind.StatusCodeEquals => EvaluateStatusCodeEquals(response, rule, label),
            AssertionKind.StatusCodeRange => EvaluateStatusCodeRange(response, rule, label),
            AssertionKind.MaxDurationMs => EvaluateMaxDurationMs(response, rule, label),
            AssertionKind.HeaderExists => EvaluateHeaderExists(response, rule, label),
            AssertionKind.HeaderEquals => EvaluateHeaderEquals(response, rule, label),
            AssertionKind.BodyContains => EvaluateBodyContains(rule, lazyBodyText, label),
            AssertionKind.JsonPathExists => EvaluateJsonPath(rule, parsedJson, jsonParseError, label, mode: JsonPathMode.Exists),
            AssertionKind.JsonPathEquals => EvaluateJsonPath(rule, parsedJson, jsonParseError, label, mode: JsonPathMode.Equals),
            AssertionKind.JsonPathContains => EvaluateJsonPath(rule, parsedJson, jsonParseError, label, mode: JsonPathMode.Contains),
            _ => new AssertionResult(label, rule.Kind, false, null, null, $"Unsupported assertion kind '{rule.Kind}'.")
        };
    }

    private static AssertionResult EvaluateStatusCodeEquals(HttpResponseSnapshot response, AssertionRule rule, string label)
    {
        int? expected = rule.ExpectedInt;
        if (!expected.HasValue &&
            int.TryParse(rule.ExpectedValue, NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsed))
        {
            expected = parsed;
        }

        if (!expected.HasValue)
        {
            return new AssertionResult(label, rule.Kind, false, rule.ExpectedValue, response.StatusCode.ToString(CultureInfo.InvariantCulture), "Expected status code is missing or invalid.");
        }

        bool passed = response.StatusCode == expected.Value;
        string expectedText = expected.Value.ToString(CultureInfo.InvariantCulture);
        string actualText = response.StatusCode.ToString(CultureInfo.InvariantCulture);
        return new AssertionResult(
            label,
            rule.Kind,
            passed,
            expectedText,
            actualText,
            passed ? null : $"Expected status {expectedText}, got {actualText}.");
    }

    private static AssertionResult EvaluateStatusCodeRange(HttpResponseSnapshot response, AssertionRule rule, string label)
    {
        int min = rule.MinInt ?? 200;
        int max = rule.MaxInt ?? 299;
        string expectedText = string.Create(CultureInfo.InvariantCulture, $"{min}..{max}");
        string actualText = response.StatusCode.ToString(CultureInfo.InvariantCulture);

        if (min > max)
        {
            return new AssertionResult(label, rule.Kind, false, expectedText, actualText, "Status code range minimum cannot exceed maximum.");
        }

        bool passed = response.StatusCode >= min && response.StatusCode <= max;
        return new AssertionResult(
            label,
            rule.Kind,
            passed,
            expectedText,
            actualText,
            passed ? null : $"Expected status in {expectedText}, got {actualText}.");
    }

    private static AssertionResult EvaluateMaxDurationMs(HttpResponseSnapshot response, AssertionRule rule, string label)
    {
        double? maxMs = rule.MaxDurationMs;
        if (!maxMs.HasValue &&
            double.TryParse(rule.ExpectedValue, NumberStyles.Float, CultureInfo.InvariantCulture, out double parsed))
        {
            maxMs = parsed;
        }

        double actualMs = response.Metrics.TotalDuration.TotalMilliseconds;
        string actualText = actualMs.ToString("0.##", CultureInfo.InvariantCulture);

        if (!maxMs.HasValue || maxMs.Value < 0 || double.IsNaN(maxMs.Value) || double.IsInfinity(maxMs.Value))
        {
            return new AssertionResult(label, rule.Kind, false, rule.ExpectedValue, actualText, "Max duration threshold is missing or invalid.");
        }

        string expectedText = string.Create(CultureInfo.InvariantCulture, $"<= {maxMs.Value:0.##} ms");
        bool passed = actualMs <= maxMs.Value;
        return new AssertionResult(
            label,
            rule.Kind,
            passed,
            expectedText,
            string.Create(CultureInfo.InvariantCulture, $"{actualText} ms"),
            passed ? null : $"Expected duration {expectedText}, got {actualText} ms.");
    }

    private static AssertionResult EvaluateHeaderExists(HttpResponseSnapshot response, AssertionRule rule, string label)
    {
        if (string.IsNullOrWhiteSpace(rule.Target))
        {
            return new AssertionResult(label, rule.Kind, false, "exists", null, "Header name target is required.");
        }

        string target = rule.Target.Trim();
        string[] values = FindHeaders(response, target);
        bool found = values.Length > 0;

        return new AssertionResult(
            label,
            rule.Kind,
            found,
            "exists",
            found ? values[0] : null,
            found ? null : $"Header '{target}' was not found.");
    }

    private static AssertionResult EvaluateHeaderEquals(HttpResponseSnapshot response, AssertionRule rule, string label)
    {
        if (string.IsNullOrWhiteSpace(rule.Target))
        {
            return new AssertionResult(label, rule.Kind, false, rule.ExpectedValue, null, "Header name target is required.");
        }

        string target = rule.Target.Trim();
        string expected = rule.ExpectedValue ?? string.Empty;
        StringComparison comparison = rule.IgnoreCase ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;

        string[] values = FindHeaders(response, target);
        if (values.Length == 0)
        {
            return new AssertionResult(label, rule.Kind, false, expected, null, $"Header '{target}' was not found.");
        }

        bool passed = values.Any(v => string.Equals(v, expected, comparison));
        string actual = string.Join(", ", values);

        return new AssertionResult(
            label,
            rule.Kind,
            passed,
            expected,
            actual,
            passed ? null : $"Expected header '{target}' to equal '{expected}', got '{actual}'.");
    }

    private static AssertionResult EvaluateBodyContains(AssertionRule rule, Lazy<string> lazyBodyText, string label)
    {
        string expected = rule.ExpectedValue ?? string.Empty;
        StringComparison comparison = rule.IgnoreCase ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        string bodyText = lazyBodyText.Value;
        bool passed = bodyText.Contains(expected, comparison);

        return new AssertionResult(
            label,
            rule.Kind,
            passed,
            expected,
            passed ? expected : null,
            passed ? null : $"Response body does not contain '{expected}'.");
    }

    private AssertionResult EvaluateJsonPath(
        AssertionRule rule,
        JsonDocument? parsedJson,
        string? jsonParseError,
        string label,
        JsonPathMode mode)
    {
        if (string.IsNullOrWhiteSpace(rule.Target))
        {
            return new AssertionResult(label, rule.Kind, false, rule.ExpectedValue, null, "JSONPath target expression is required.");
        }

        if (parsedJson is null)
        {
            return new AssertionResult(
                label,
                rule.Kind,
                false,
                rule.ExpectedValue,
                null,
                jsonParseError ?? "Response body is not valid JSON.");
        }

        JsonPathNodeEvaluationResult evaluation = _jsonPathEvaluator.EvaluateElements(
            parsedJson.RootElement,
            rule.Target,
            maxMatches: 1);

        if (!evaluation.IsSuccess)
        {
            return new AssertionResult(
                label,
                rule.Kind,
                false,
                rule.ExpectedValue,
                null,
                evaluation.ErrorMessage ?? "JSONPath evaluation failed.");
        }

        if (evaluation.Matches.Count == 0)
        {
            return new AssertionResult(
                label,
                rule.Kind,
                false,
                mode == JsonPathMode.Exists ? "exists" : rule.ExpectedValue,
                null,
                $"JSONPath '{rule.Target}' did not match any value.");
        }

        string actual = JsonInspectionFormatting.ExtractRuntimeStringValue(evaluation.Matches[0].Element);
        string expected = rule.ExpectedValue ?? string.Empty;
        StringComparison comparison = rule.IgnoreCase ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;

        return mode switch
        {
            JsonPathMode.Exists => new AssertionResult(label, rule.Kind, true, "exists", actual, null),
            JsonPathMode.Equals => new AssertionResult(
                label,
                rule.Kind,
                string.Equals(actual, expected, comparison),
                expected,
                actual,
                string.Equals(actual, expected, comparison)
                    ? null
                    : $"Expected JSONPath '{rule.Target}' to equal '{expected}', got '{actual}'."),
            JsonPathMode.Contains => new AssertionResult(
                label,
                rule.Kind,
                actual.Contains(expected, comparison),
                expected,
                actual,
                actual.Contains(expected, comparison)
                    ? null
                    : $"Expected JSONPath '{rule.Target}' to contain '{expected}', got '{actual}'."),
            _ => new AssertionResult(label, rule.Kind, false, expected, actual, "Unsupported JSONPath assertion mode.")
        };
    }

    private static string[] FindHeaders(HttpResponseSnapshot response, string headerName)
    {
        var matches = new List<string>();
        foreach ((string key, string value) in response.Headers)
        {
            if (string.Equals(key, headerName, StringComparison.OrdinalIgnoreCase))
            {
                matches.Add(value);
            }
        }

        return matches.ToArray();
    }

    private static string BuildLabel(AssertionRule rule)
    {
        if (!string.IsNullOrWhiteSpace(rule.Name))
        {
            return rule.Name.Trim();
        }

        return rule.Kind switch
        {
            AssertionKind.StatusCodeEquals => string.Create(
                CultureInfo.InvariantCulture,
                $"Status == {rule.ExpectedInt?.ToString(CultureInfo.InvariantCulture) ?? rule.ExpectedValue ?? "?"}"),
            AssertionKind.StatusCodeRange => string.Create(
                CultureInfo.InvariantCulture,
                $"Status in {rule.MinInt ?? 200}..{rule.MaxInt ?? 299}"),
            AssertionKind.MaxDurationMs => string.Create(
                CultureInfo.InvariantCulture,
                $"Duration <= {rule.MaxDurationMs?.ToString("0.##", CultureInfo.InvariantCulture) ?? rule.ExpectedValue ?? "?"} ms"),
            AssertionKind.HeaderExists => $"Header '{rule.Target}' exists",
            AssertionKind.HeaderEquals => $"Header '{rule.Target}' == '{rule.ExpectedValue}'",
            AssertionKind.BodyContains => $"Body contains '{rule.ExpectedValue}'",
            AssertionKind.JsonPathExists => $"JSONPath '{rule.Target}' exists",
            AssertionKind.JsonPathEquals => $"JSONPath '{rule.Target}' == '{rule.ExpectedValue}'",
            AssertionKind.JsonPathContains => $"JSONPath '{rule.Target}' contains '{rule.ExpectedValue}'",
            _ => rule.Kind.ToString()
        };
    }

    private enum JsonPathMode
    {
        Exists,
        Equals,
        Contains
    }
}

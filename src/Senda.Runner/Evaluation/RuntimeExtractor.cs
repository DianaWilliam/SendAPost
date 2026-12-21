using System.Text.Json;
using Senda.Core.Inspection;
using Senda.Core.Variables;
using Senda.Runner.Models;

namespace Senda.Runner.Evaluation;

public interface IRuntimeExtractor
{
    IReadOnlyList<ExtractionResult> Extract(
        IReadOnlyList<ExtractionRule> rules,
        JsonDocument? parsedJson,
        string? jsonParseError,
        IDictionary<string, VariableValue> targetRuntime,
        out bool anyExtracted);
}

public sealed class RuntimeExtractor(IJsonPathEvaluator jsonPathEvaluator) : IRuntimeExtractor
{
    public const string SecretMask = "***";
    private const int MaxPreviewLength = 200;

    private readonly IJsonPathEvaluator _jsonPathEvaluator =
        jsonPathEvaluator ?? throw new ArgumentNullException(nameof(jsonPathEvaluator));

    public IReadOnlyList<ExtractionResult> Extract(
        IReadOnlyList<ExtractionRule> rules,
        JsonDocument? parsedJson,
        string? jsonParseError,
        IDictionary<string, VariableValue> targetRuntime,
        out bool anyExtracted)
    {
        ArgumentNullException.ThrowIfNull(rules);
        ArgumentNullException.ThrowIfNull(targetRuntime);

        anyExtracted = false;
        if (rules.Count == 0)
        {
            return [];
        }

        var results = new ExtractionResult[rules.Count];
        for (int i = 0; i < rules.Count; i++)
        {
            ExtractionRule rule = rules[i];
            if (string.IsNullOrWhiteSpace(rule.VariableKey) || string.IsNullOrWhiteSpace(rule.JsonPath))
            {
                results[i] = new ExtractionResult(
                    rule.VariableKey,
                    rule.JsonPath,
                    Succeeded: false,
                    rule.IsSecret,
                    ValuePreview: null,
                    ErrorMessage: "Both 'variableKey' and 'jsonPath' are required.");
                continue;
            }

            if (parsedJson is null)
            {
                results[i] = new ExtractionResult(
                    rule.VariableKey,
                    rule.JsonPath,
                    Succeeded: false,
                    rule.IsSecret,
                    ValuePreview: null,
                    ErrorMessage: jsonParseError ?? "Response body is not valid JSON.");
                continue;
            }

            JsonPathNodeEvaluationResult evaluation = _jsonPathEvaluator.EvaluateElements(
                parsedJson.RootElement,
                rule.JsonPath,
                maxMatches: 1);

            if (!evaluation.IsSuccess)
            {
                results[i] = new ExtractionResult(
                    rule.VariableKey,
                    rule.JsonPath,
                    Succeeded: false,
                    rule.IsSecret,
                    ValuePreview: null,
                    ErrorMessage: evaluation.ErrorMessage ?? "JSONPath evaluation failed.");
                continue;
            }

            if (evaluation.Matches.Count == 0)
            {
                results[i] = new ExtractionResult(
                    rule.VariableKey,
                    rule.JsonPath,
                    Succeeded: false,
                    rule.IsSecret,
                    ValuePreview: null,
                    ErrorMessage: $"JSONPath '{rule.JsonPath}' did not match any value.");
                continue;
            }

            string extracted = JsonInspectionFormatting.ExtractRuntimeStringValue(evaluation.Matches[0].Element);
            targetRuntime[rule.VariableKey.Trim()] = new VariableValue(extracted, rule.IsSecret);
            anyExtracted = true;

            string preview = rule.IsSecret ? SecretMask : Truncate(extracted, MaxPreviewLength);
            results[i] = new ExtractionResult(
                rule.VariableKey.Trim(),
                rule.JsonPath,
                Succeeded: true,
                rule.IsSecret,
                ValuePreview: preview,
                ErrorMessage: null);
        }

        return results;
    }

    private static string Truncate(string value, int maxLength)
    {
        if (value.Length <= maxLength)
        {
            return value;
        }

        return string.Concat(value.AsSpan(0, maxLength), "...");
    }
}

using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Text;
using System.Text.Json;

namespace Senda.Core.Inspection;

[SuppressMessage("Naming", "CA1720:Identifier contains type name", Justification = "Represents standard JSON value categories.")]
public enum JsonValueCategory
{
    Null,
    Boolean,
    Number,
    String,
    Array,
    Object
}

public static class TabularSourceKinds
{
    public const string ObjectArray = "objectArray";
    public const string PrimitiveArray = "primitiveArray";
    public const string SingleObject = "singleObject";
}

public sealed record JsonPathMatch(
    string NormalizedPath,
    JsonValueCategory Kind,
    string DisplayValue,
    string RawJson);

/// <summary>
/// Represents a matched JSON node.
/// <para>
/// <see cref="Element"/> is backed by the originating <see cref="JsonDocument"/> and is only valid while that document remains alive and undisposed.
/// </para>
/// </summary>
public readonly record struct JsonPathNodeMatch(string NormalizedPath, JsonElement Element);

public sealed record JsonPathNodeEvaluationResult(
    bool IsSuccess,
    string? ErrorMessage,
    int? ErrorPosition,
    int TotalMatches,
    bool Truncated,
    IReadOnlyList<JsonPathNodeMatch> Matches)
{
    public static JsonPathNodeEvaluationResult Success(
        IReadOnlyList<JsonPathNodeMatch> matches,
        int totalMatches,
        bool truncated)
    {
        return new JsonPathNodeEvaluationResult(
            true,
            null,
            null,
            totalMatches,
            truncated,
            matches);
    }

    public static JsonPathNodeEvaluationResult Failure(string errorMessage, int? errorPosition = null)
    {
        return new JsonPathNodeEvaluationResult(
            false,
            errorMessage,
            errorPosition,
            0,
            false,
            []);
    }
}

public sealed record JsonPathEvaluationResult(
    bool IsSuccess,
    string? ErrorMessage,
    int? ErrorPosition,
    int TotalMatches,
    bool Truncated,
    IReadOnlyList<JsonPathMatch> Matches)
{
    public static JsonPathEvaluationResult Success(
        IReadOnlyList<JsonPathMatch> matches,
        int totalMatches,
        bool truncated)
    {
        return new JsonPathEvaluationResult(
            true,
            null,
            null,
            totalMatches,
            truncated,
            matches);
    }

    public static JsonPathEvaluationResult Failure(string errorMessage, int? errorPosition = null)
    {
        return new JsonPathEvaluationResult(
            false,
            errorMessage,
            errorPosition,
            0,
            false,
            []);
    }
}

public sealed record TabularSourceCandidate(
    string Path,
    string Kind,
    int RowCount,
    int EstimatedColumns);

public sealed record ResponseJsonStructure(
    bool IsValidJson,
    JsonValueCategory? RootKind,
    string? ErrorMessage,
    string? DefaultTablePath,
    IReadOnlyList<TabularSourceCandidate> TableCandidates);

public sealed record TabularProjectionOptions
{
    public string? SourcePath { get; init; }
    public int MaxFlattenDepth { get; init; } = 2;
    public int MaxColumns { get; init; } = 200;
    public int MaxRows { get; init; } = 100_000;
}

public sealed record TabularColumn(
    string Key,
    string Label,
    string RelativeJsonPath,
    JsonValueCategory DominantKind);

public sealed record TabularCell(
    JsonValueCategory Kind,
    string DisplayValue,
    string? RawJson,
    decimal? SortNumber,
    bool? SortBool)
{
    public static TabularCell Empty { get; } = new(JsonValueCategory.Null, string.Empty, null, null, null);
}

public sealed record TabularRow(
    int RowIndex,
    string RowJsonPath,
    IReadOnlyList<TabularCell> Cells);

public sealed record TabularProjection(
    string SourcePath,
    int MaxFlattenDepth,
    bool TruncatedRows,
    bool TruncatedColumns,
    IReadOnlyList<TabularColumn> Columns,
    IReadOnlyList<TabularRow> Rows);

public sealed record TabularProjectionResult(
    bool IsSuccess,
    string? ErrorMessage,
    int? ErrorPosition,
    TabularProjection? Projection)
{
    public static TabularProjectionResult Success(TabularProjection projection)
    {
        ArgumentNullException.ThrowIfNull(projection);
        return new TabularProjectionResult(true, null, null, projection);
    }

    public static TabularProjectionResult Failure(string errorMessage, int? errorPosition = null)
    {
        return new TabularProjectionResult(false, errorMessage, errorPosition, null);
    }
}

public static class JsonInspectionFormatting
{
    public const int DefaultMaxRawJsonPreviewLength = 32 * 1024;
    private const string TruncatedPreviewSuffix = "... [truncated]";

    public static string TruncateRawJsonPreview(string rawJson, int maxLength = DefaultMaxRawJsonPreviewLength)
    {
        ArgumentNullException.ThrowIfNull(rawJson);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxLength, 1);

        if (rawJson.Length <= maxLength)
        {
            return rawJson;
        }

        return string.Concat(rawJson.AsSpan(0, maxLength), TruncatedPreviewSuffix);
    }

    public static JsonValueCategory GetCategory(JsonElement element)
    {
        return element.ValueKind switch
        {
            JsonValueKind.Object => JsonValueCategory.Object,
            JsonValueKind.Array => JsonValueCategory.Array,
            JsonValueKind.String => JsonValueCategory.String,
            JsonValueKind.Number => JsonValueCategory.Number,
            JsonValueKind.True or JsonValueKind.False => JsonValueCategory.Boolean,
            _ => JsonValueCategory.Null
        };
    }

    public static string ToCategoryName(JsonValueCategory category)
    {
        return category switch
        {
            JsonValueCategory.Null => "null",
            JsonValueCategory.Boolean => "boolean",
            JsonValueCategory.Number => "number",
            JsonValueCategory.String => "string",
            JsonValueCategory.Array => "array",
            JsonValueCategory.Object => "object",
            _ => "null"
        };
    }

    public static string FormatNormalizedPropertySegment(string propertyName)
    {
        ArgumentNullException.ThrowIfNull(propertyName);

        if (IsSimpleIdentifier(propertyName))
        {
            return $".{propertyName}";
        }

        var builder = new StringBuilder(propertyName.Length + 4);
        builder.Append("['");
        foreach (char c in propertyName)
        {
            switch (c)
            {
                case '\\':
                    builder.Append("\\\\");
                    break;
                case '\'':
                    builder.Append("\\'");
                    break;
                case '\n':
                    builder.Append("\\n");
                    break;
                case '\r':
                    builder.Append("\\r");
                    break;
                case '\t':
                    builder.Append("\\t");
                    break;
                case '\b':
                    builder.Append("\\b");
                    break;
                case '\f':
                    builder.Append("\\f");
                    break;
                default:
                    builder.Append(c);
                    break;
            }
        }

        builder.Append("']");
        return builder.ToString();
    }

    public static string ExtractRuntimeStringValue(JsonElement element)
    {
        return element.ValueKind switch
        {
            JsonValueKind.String => element.GetString() ?? string.Empty,
            JsonValueKind.Null or JsonValueKind.Undefined => string.Empty,
            JsonValueKind.True => "true",
            JsonValueKind.False => "false",
            _ => element.GetRawText()
        };
    }

    public static string FormatDisplayValue(JsonElement element, bool nullAsEmpty = false)
    {
        switch (element.ValueKind)
        {
            case JsonValueKind.Null:
            case JsonValueKind.Undefined:
                return nullAsEmpty ? string.Empty : "null";

            case JsonValueKind.String:
                return element.GetString() ?? string.Empty;

            case JsonValueKind.True:
                return "true";

            case JsonValueKind.False:
                return "false";

            case JsonValueKind.Number:
                return element.GetRawText();

            case JsonValueKind.Array:
                {
                    int count = element.GetArrayLength();
                    return count == 1
                        ? "[1 item]"
                        : string.Create(CultureInfo.InvariantCulture, $"[{count} items]");
                }

            case JsonValueKind.Object:
                {
                    int count = 0;
                    foreach (JsonProperty _ in element.EnumerateObject())
                    {
                        count++;
                    }

                    return count == 1
                        ? "{1 key}"
                        : string.Create(CultureInfo.InvariantCulture, $"{{{count} keys}}");
                }

            default:
                return string.Empty;
        }
    }

    private static bool IsSimpleIdentifier(string name)
    {
        if (string.IsNullOrEmpty(name))
        {
            return false;
        }

        char first = name[0];
        if (!char.IsLetter(first) && first != '_')
        {
            return false;
        }

        for (int i = 1; i < name.Length; i++)
        {
            char c = name[i];
            if (!char.IsLetterOrDigit(c) && c != '_')
            {
                return false;
            }
        }

        return true;
    }
}

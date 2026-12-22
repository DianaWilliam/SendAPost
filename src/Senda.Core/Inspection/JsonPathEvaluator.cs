using System.Globalization;
using System.Text.Json;

namespace Senda.Core.Inspection;

public interface IJsonPathEvaluator
{
    JsonPathEvaluationResult Evaluate(JsonElement root, string expression, int maxMatches = 1000);
    JsonPathNodeEvaluationResult EvaluateElements(JsonElement root, string expression, int maxMatches = 100_000);
}

public sealed class JsonPathEvaluator : IJsonPathEvaluator
{
    private const int MaxVisitedNodes = 500_000;
    private const int MaxDescendantDepth = 64;

    public JsonPathEvaluationResult Evaluate(JsonElement root, string expression, int maxMatches = 1000)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(maxMatches, 1);

        JsonPathNodeEvaluationResult nodeResult = EvaluateElements(root, expression, maxMatches);
        if (!nodeResult.IsSuccess)
        {
            return JsonPathEvaluationResult.Failure(
                nodeResult.ErrorMessage ?? "JSONPath evaluation failed.",
                nodeResult.ErrorPosition);
        }

        var matches = new JsonPathMatch[nodeResult.Matches.Count];
        for (int i = 0; i < nodeResult.Matches.Count; i++)
        {
            JsonPathNodeMatch item = nodeResult.Matches[i];
            JsonValueCategory kind = JsonInspectionFormatting.GetCategory(item.Element);
            string displayValue = JsonInspectionFormatting.FormatDisplayValue(item.Element);
            string rawJson = item.Element.GetRawText();
            matches[i] = new JsonPathMatch(item.NormalizedPath, kind, displayValue, rawJson);
        }

        return JsonPathEvaluationResult.Success(matches, nodeResult.TotalMatches, nodeResult.Truncated);
    }

    public JsonPathNodeEvaluationResult EvaluateElements(
        JsonElement root,
        string expression,
        int maxMatches = 100_000)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(maxMatches, 1);

        JsonPathParseResult parseResult = JsonPathParser.Parse(expression);
        if (!parseResult.IsSuccess || parseResult.Path is null)
        {
            return JsonPathNodeEvaluationResult.Failure(
                parseResult.ErrorMessage ?? "Invalid JSONPath expression.",
                parseResult.ErrorPosition);
        }

        var context = new EvaluationContext(root);

        try
        {
            if (parseResult.Path.Segments.Count == 0)
            {
                context.TrackVisit();
                var single = new JsonPathNodeMatch("$", root);
                return JsonPathNodeEvaluationResult.Success([single], 1, false);
            }

            List<JsonPathNodeMatch> currentNodes = [new JsonPathNodeMatch("$", root)];

            int lastSegmentIndex = parseResult.Path.Segments.Count - 1;
            for (int i = 0; i < lastSegmentIndex; i++)
            {
                JsonPathSegment segment = parseResult.Path.Segments[i];
                var nextNodes = new List<JsonPathNodeMatch>();

                foreach (JsonPathNodeMatch node in currentNodes)
                {
                    EvaluateSegment(
                        context,
                        node,
                        segment,
                        match => nextNodes.Add(match));
                }

                currentNodes = nextNodes;
                if (currentNodes.Count == 0)
                {
                    return JsonPathNodeEvaluationResult.Success([], 0, false);
                }
            }

            JsonPathSegment finalSegment = parseResult.Path.Segments[lastSegmentIndex];
            var boundedMatches = new List<JsonPathNodeMatch>();
            int totalMatches = 0;

            foreach (JsonPathNodeMatch node in currentNodes)
            {
                EvaluateSegment(
                    context,
                    node,
                    finalSegment,
                    match =>
                    {
                        totalMatches++;
                        if (boundedMatches.Count < maxMatches)
                        {
                            boundedMatches.Add(match);
                        }
                    });
            }

            bool truncated = totalMatches > maxMatches;
            return JsonPathNodeEvaluationResult.Success(boundedMatches, totalMatches, truncated);
        }
        catch (EvaluationGuardException ex)
        {
            return JsonPathNodeEvaluationResult.Failure(ex.Message);
        }
    }

    private static List<JsonPathNodeMatch> EvaluateSegmentsInternal(
        EvaluationContext context,
        JsonPathNodeMatch startNode,
        IReadOnlyList<JsonPathSegment> segments)
    {
        List<JsonPathNodeMatch> currentNodes = [startNode];

        foreach (JsonPathSegment segment in segments)
        {
            var nextNodes = new List<JsonPathNodeMatch>();
            foreach (JsonPathNodeMatch node in currentNodes)
            {
                EvaluateSegment(
                    context,
                    node,
                    segment,
                    match => nextNodes.Add(match));
            }

            currentNodes = nextNodes;
            if (currentNodes.Count == 0)
            {
                break;
            }
        }

        return currentNodes;
    }

    private static void EvaluateSegment(
        EvaluationContext context,
        JsonPathNodeMatch node,
        JsonPathSegment segment,
        Action<JsonPathNodeMatch> emit)
    {
        switch (segment)
        {
            case ChildSegment child:
                EvaluateSelectors(context, node, child.Selectors, emit);
                break;

            case DescendantSegment descendant:
                EvaluateDescendant(context, node, descendant.Selectors, depth: 0, emit);
                break;
        }
    }

    private static void EvaluateDescendant(
        EvaluationContext context,
        JsonPathNodeMatch node,
        IReadOnlyList<JsonPathSelector> selectors,
        int depth,
        Action<JsonPathNodeMatch> emit)
    {
        if (depth > MaxDescendantDepth)
        {
            throw new EvaluationGuardException(
                string.Create(
                    CultureInfo.InvariantCulture,
                    $"JSONPath descendant traversal exceeded maximum depth of {MaxDescendantDepth}."));
        }

        context.TrackVisit();
        EvaluateSelectors(context, node, selectors, emit);

        if (node.Element.ValueKind == JsonValueKind.Object)
        {
            foreach (JsonProperty prop in node.Element.EnumerateObject())
            {
                string childPath = node.NormalizedPath + JsonInspectionFormatting.FormatNormalizedPropertySegment(prop.Name);
                EvaluateDescendant(context, new JsonPathNodeMatch(childPath, prop.Value), selectors, depth + 1, emit);
            }
        }
        else if (node.Element.ValueKind == JsonValueKind.Array)
        {
            int idx = 0;
            foreach (JsonElement item in node.Element.EnumerateArray())
            {
                string childPath = string.Create(CultureInfo.InvariantCulture, $"{node.NormalizedPath}[{idx}]");
                EvaluateDescendant(context, new JsonPathNodeMatch(childPath, item), selectors, depth + 1, emit);
                idx++;
            }
        }
    }

    private static void EvaluateSelectors(
        EvaluationContext context,
        JsonPathNodeMatch node,
        IReadOnlyList<JsonPathSelector> selectors,
        Action<JsonPathNodeMatch> emit)
    {
        foreach (JsonPathSelector selector in selectors)
        {
            EvaluateSingleSelector(context, node, selector, emit);
        }
    }

    private static void EvaluateSingleSelector(
        EvaluationContext context,
        JsonPathNodeMatch node,
        JsonPathSelector selector,
        Action<JsonPathNodeMatch> emit)
    {
        context.TrackVisit();

        switch (selector)
        {
            case NameSelector nameSelector:
                if (node.Element.ValueKind == JsonValueKind.Object &&
                    node.Element.TryGetProperty(nameSelector.Name, out JsonElement propValue))
                {
                    string path = node.NormalizedPath +
                        JsonInspectionFormatting.FormatNormalizedPropertySegment(nameSelector.Name);
                    emit(new JsonPathNodeMatch(path, propValue));
                }

                break;

            case WildcardSelector:
                if (node.Element.ValueKind == JsonValueKind.Object)
                {
                    foreach (JsonProperty prop in node.Element.EnumerateObject())
                    {
                        context.TrackVisit();
                        string path = node.NormalizedPath +
                            JsonInspectionFormatting.FormatNormalizedPropertySegment(prop.Name);
                        emit(new JsonPathNodeMatch(path, prop.Value));
                    }
                }
                else if (node.Element.ValueKind == JsonValueKind.Array)
                {
                    int idx = 0;
                    foreach (JsonElement item in node.Element.EnumerateArray())
                    {
                        context.TrackVisit();
                        string path = string.Create(CultureInfo.InvariantCulture, $"{node.NormalizedPath}[{idx}]");
                        emit(new JsonPathNodeMatch(path, item));
                        idx++;
                    }
                }

                break;

            case IndexSelector indexSelector:
                if (node.Element.ValueKind == JsonValueKind.Array)
                {
                    int len = node.Element.GetArrayLength();
                    int normalized = indexSelector.Index >= 0
                        ? indexSelector.Index
                        : len + indexSelector.Index;

                    if (normalized >= 0 && normalized < len)
                    {
                        string path = string.Create(CultureInfo.InvariantCulture, $"{node.NormalizedPath}[{normalized}]");
                        emit(new JsonPathNodeMatch(path, node.Element[normalized]));
                    }
                }

                break;

            case SliceSelector sliceSelector:
                if (node.Element.ValueKind == JsonValueKind.Array)
                {
                    EvaluateSlice(context, node, sliceSelector, emit);
                }

                break;

            case FilterSelector filterSelector:
                EvaluateFilter(context, node, filterSelector.Expression, emit);
                break;
        }
    }

    private static void EvaluateSlice(
        EvaluationContext context,
        JsonPathNodeMatch node,
        SliceSelector slice,
        Action<JsonPathNodeMatch> emit)
    {
        long len = node.Element.GetArrayLength();
        if (len == 0 || slice.Step == 0)
        {
            return;
        }

        long step = slice.Step;
        long rawStart = slice.Start ?? (step >= 0 ? 0 : len - 1);
        long rawEnd = slice.End ?? (step >= 0 ? len : -len - 1);

        long nStart = rawStart >= 0 ? rawStart : len + rawStart;
        long nEnd = rawEnd >= 0 ? rawEnd : len + rawEnd;

        if (step > 0)
        {
            long lower = Math.Clamp(nStart, 0, len);
            long upper = Math.Clamp(nEnd, 0, len);
            for (long i = lower; i < upper; i += step)
            {
                context.TrackVisit();
                string path = string.Create(CultureInfo.InvariantCulture, $"{node.NormalizedPath}[{i}]");
                emit(new JsonPathNodeMatch(path, node.Element[(int)i]));
            }
        }
        else
        {
            long upper = Math.Clamp(nStart, -1, len - 1);
            long lower = Math.Clamp(nEnd, -1, len - 1);
            for (long i = upper; i > lower; i += step)
            {
                context.TrackVisit();
                string path = string.Create(CultureInfo.InvariantCulture, $"{node.NormalizedPath}[{i}]");
                emit(new JsonPathNodeMatch(path, node.Element[(int)i]));
            }
        }
    }

    private static void EvaluateFilter(
        EvaluationContext context,
        JsonPathNodeMatch node,
        FilterExpression expression,
        Action<JsonPathNodeMatch> emit)
    {
        if (node.Element.ValueKind == JsonValueKind.Array)
        {
            int idx = 0;
            foreach (JsonElement item in node.Element.EnumerateArray())
            {
                context.TrackVisit();
                if (EvaluateFilterExpression(context, item, expression))
                {
                    string path = string.Create(CultureInfo.InvariantCulture, $"{node.NormalizedPath}[{idx}]");
                    emit(new JsonPathNodeMatch(path, item));
                }

                idx++;
            }
        }
        else if (node.Element.ValueKind == JsonValueKind.Object)
        {
            foreach (JsonProperty prop in node.Element.EnumerateObject())
            {
                context.TrackVisit();
                if (EvaluateFilterExpression(context, prop.Value, expression))
                {
                    string path = node.NormalizedPath +
                        JsonInspectionFormatting.FormatNormalizedPropertySegment(prop.Name);
                    emit(new JsonPathNodeMatch(path, prop.Value));
                }
            }
        }
    }

    private static bool EvaluateFilterExpression(
        EvaluationContext context,
        JsonElement current,
        FilterExpression expression)
    {
        return expression switch
        {
            LogicalOrExpression orExpr =>
                EvaluateFilterExpression(context, current, orExpr.Left) ||
                EvaluateFilterExpression(context, current, orExpr.Right),

            LogicalAndExpression andExpr =>
                EvaluateFilterExpression(context, current, andExpr.Left) &&
                EvaluateFilterExpression(context, current, andExpr.Right),

            LogicalNotExpression notExpr =>
                !EvaluateFilterExpression(context, current, notExpr.Operand),

            ExistenceExpression existence =>
                EvaluateExistence(context, current, existence.Path),

            ComparisonExpression comparison =>
                EvaluateComparison(context, current, comparison),

            _ => false
        };
    }

    private static bool EvaluateExistence(
        EvaluationContext context,
        JsonElement current,
        FilterPathOperand pathOperand)
    {
        JsonPathNodeMatch start = pathOperand.FromRoot
            ? new JsonPathNodeMatch("$", context.Root)
            : new JsonPathNodeMatch("@", current);

        List<JsonPathNodeMatch> matches = EvaluateSegmentsInternal(context, start, pathOperand.Segments);
        return matches.Count > 0;
    }

    private static bool EvaluateComparison(
        EvaluationContext context,
        JsonElement current,
        ComparisonExpression comparison)
    {
        FilterValue left = ResolveOperand(context, current, comparison.Left);
        FilterValue right = ResolveOperand(context, current, comparison.Right);

        return comparison.Operator switch
        {
            ComparisonOperator.Equal => AreEqual(left, right),
            ComparisonOperator.NotEqual => !AreEqual(left, right),
            ComparisonOperator.LessThan => CompareOrdered(left, right) < 0,
            ComparisonOperator.LessThanOrEqual => CompareOrdered(left, right) <= 0,
            ComparisonOperator.GreaterThan => CompareOrdered(left, right) > 0,
            ComparisonOperator.GreaterThanOrEqual => CompareOrdered(left, right) >= 0,
            _ => false
        };
    }

    private static FilterValue ResolveOperand(
        EvaluationContext context,
        JsonElement current,
        FilterOperand operand)
    {
        switch (operand)
        {
            case FilterLiteralOperand literal:
                return literal.Kind switch
                {
                    JsonValueCategory.Null => FilterValue.NullValue,
                    JsonValueCategory.Boolean => FilterValue.FromBool(literal.BoolValue ?? false),
                    JsonValueCategory.Number => FilterValue.FromNumber(literal.NumberValue ?? 0m, (double)(literal.NumberValue ?? 0m)),
                    JsonValueCategory.String => FilterValue.FromString(literal.StringValue ?? string.Empty),
                    _ => FilterValue.Nothing
                };

            case FilterPathOperand pathOperand:
                {
                    JsonPathNodeMatch start = pathOperand.FromRoot
                        ? new JsonPathNodeMatch("$", context.Root)
                        : new JsonPathNodeMatch("@", current);

                    List<JsonPathNodeMatch> matches = EvaluateSegmentsInternal(context, start, pathOperand.Segments);
                    if (matches.Count != 1)
                    {
                        return FilterValue.Nothing;
                    }

                    return FilterValue.FromElement(matches[0].Element);
                }

            default:
                return FilterValue.Nothing;
        }
    }

    private static bool AreEqual(FilterValue left, FilterValue right)
    {
        if (left.Kind != right.Kind)
        {
            return false;
        }

        return left.Kind switch
        {
            FilterValueKind.Nothing => true,
            FilterValueKind.Null => true,
            FilterValueKind.Boolean => left.BoolValue == right.BoolValue,
            FilterValueKind.Number => CompareNumbers(left, right) == 0,
            FilterValueKind.String => string.Equals(left.StringValue, right.StringValue, StringComparison.Ordinal),
            FilterValueKind.Structured => JsonElement.DeepEquals(left.ElementValue, right.ElementValue),
            _ => false
        };
    }

    private static int? CompareOrdered(FilterValue left, FilterValue right)
    {
        if (left.Kind != right.Kind)
        {
            return null;
        }

        return left.Kind switch
        {
            FilterValueKind.Number => CompareNumbers(left, right),
            FilterValueKind.String => string.Compare(left.StringValue, right.StringValue, StringComparison.Ordinal),
            _ => null
        };
    }

    private static int CompareNumbers(FilterValue left, FilterValue right)
    {
        if (left.DecimalValue.HasValue && right.DecimalValue.HasValue)
        {
            return decimal.Compare(left.DecimalValue.Value, right.DecimalValue.Value);
        }

        return Comparer<double>.Default.Compare(left.DoubleValue, right.DoubleValue);
    }

    private enum FilterValueKind
    {
        Nothing,
        Null,
        Boolean,
        Number,
        String,
        Structured
    }

    private readonly record struct FilterValue(
        FilterValueKind Kind,
        bool BoolValue,
        decimal? DecimalValue,
        double DoubleValue,
        string? StringValue,
        JsonElement ElementValue)
    {
        public static FilterValue Nothing { get; } = new(FilterValueKind.Nothing, false, null, 0d, null, default);
        public static FilterValue NullValue { get; } = new(FilterValueKind.Null, false, null, 0d, null, default);

        public static FilterValue FromBool(bool value) =>
            new(FilterValueKind.Boolean, value, null, 0d, null, default);

        public static FilterValue FromNumber(decimal? dec, double dbl) =>
            new(FilterValueKind.Number, false, dec, dbl, null, default);

        public static FilterValue FromString(string value) =>
            new(FilterValueKind.String, false, null, 0d, value, default);

        public static FilterValue FromElement(JsonElement element)
        {
            return element.ValueKind switch
            {
                JsonValueKind.Null or JsonValueKind.Undefined => NullValue,
                JsonValueKind.True => FromBool(true),
                JsonValueKind.False => FromBool(false),
                JsonValueKind.String => FromString(element.GetString() ?? string.Empty),
                JsonValueKind.Number => FromNumber(
                    element.TryGetDecimal(out decimal dec) ? dec : null,
                    element.TryGetDouble(out double dbl) ? dbl : 0d),
                _ => new FilterValue(FilterValueKind.Structured, false, null, 0d, null, element)
            };
        }
    }

    private sealed class EvaluationContext(JsonElement root)
    {
        private int _visitedCount;

        public JsonElement Root { get; } = root;

        public void TrackVisit()
        {
            _visitedCount++;
            if (_visitedCount > MaxVisitedNodes)
            {
                throw new EvaluationGuardException(
                    string.Create(
                        CultureInfo.InvariantCulture,
                        $"JSONPath evaluation exceeded maximum visited node budget of {MaxVisitedNodes}."));
            }
        }
    }

    private sealed class EvaluationGuardException(string message) : Exception(message);
}

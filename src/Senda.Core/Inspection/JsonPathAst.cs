namespace Senda.Core.Inspection;

internal sealed record ParsedJsonPath(IReadOnlyList<JsonPathSegment> Segments);

internal abstract record JsonPathSegment;

internal sealed record ChildSegment(IReadOnlyList<JsonPathSelector> Selectors) : JsonPathSegment;

internal sealed record DescendantSegment(IReadOnlyList<JsonPathSelector> Selectors) : JsonPathSegment;

internal abstract record JsonPathSelector;

internal sealed record NameSelector(string Name) : JsonPathSelector;

internal sealed record WildcardSelector : JsonPathSelector
{
    public static WildcardSelector Instance { get; } = new();
}

internal sealed record IndexSelector(int Index) : JsonPathSelector;

internal sealed record SliceSelector(int? Start, int? End, int Step) : JsonPathSelector;

internal sealed record FilterSelector(FilterExpression Expression) : JsonPathSelector;

internal abstract record FilterExpression;

internal sealed record LogicalOrExpression(FilterExpression Left, FilterExpression Right) : FilterExpression;

internal sealed record LogicalAndExpression(FilterExpression Left, FilterExpression Right) : FilterExpression;

internal sealed record LogicalNotExpression(FilterExpression Operand) : FilterExpression;

internal sealed record ComparisonExpression(
    FilterOperand Left,
    ComparisonOperator Operator,
    FilterOperand Right) : FilterExpression;

internal sealed record ExistenceExpression(FilterPathOperand Path) : FilterExpression;

internal enum ComparisonOperator
{
    Equal,
    NotEqual,
    LessThan,
    LessThanOrEqual,
    GreaterThan,
    GreaterThanOrEqual
}

internal abstract record FilterOperand;

internal sealed record FilterPathOperand(bool FromRoot, IReadOnlyList<JsonPathSegment> Segments) : FilterOperand;

internal sealed record FilterLiteralOperand(
    JsonValueCategory Kind,
    string? StringValue,
    decimal? NumberValue,
    bool? BoolValue) : FilterOperand;

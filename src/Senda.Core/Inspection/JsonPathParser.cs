using System.Globalization;
using System.Text;

namespace Senda.Core.Inspection;

internal readonly record struct JsonPathParseResult(
    ParsedJsonPath? Path,
    string? ErrorMessage,
    int? ErrorPosition)
{
    public bool IsSuccess => Path is not null;

    public static JsonPathParseResult Success(ParsedJsonPath path) => new(path, null, null);

    public static JsonPathParseResult Failure(string errorMessage, int errorPosition) =>
        new(null, errorMessage, errorPosition);
}

internal static class JsonPathParser
{
    public const int MaxExpressionLength = 4096;
    private const int MaxFilterNestingDepth = 32;

    public static JsonPathParseResult Parse(string? expression)
    {
        if (string.IsNullOrWhiteSpace(expression))
        {
            return JsonPathParseResult.Failure("JSONPath expression cannot be empty.", 0);
        }

        if (expression.Length > MaxExpressionLength)
        {
            return JsonPathParseResult.Failure(
                string.Create(
                    CultureInfo.InvariantCulture,
                    $"JSONPath expression exceeds maximum length of {MaxExpressionLength} characters."),
                MaxExpressionLength);
        }

        var reader = new ParserState(expression);
        return reader.ParseRootPath();
    }

    private sealed class ParserState(string input)
    {
        private readonly string _input = input;
        private int _pos;
        private int _filterDepth;
        private string? _errorMessage;
        private int _errorPosition;

        public JsonPathParseResult ParseRootPath()
        {
            SkipWhitespace();

            if (!TryConsume('$'))
            {
                return Fail("JSONPath expression must start with '$'.", _pos);
            }

            if (!TryParseSegments(stopInFilter: false, out List<JsonPathSegment>? segments))
            {
                return JsonPathParseResult.Failure(_errorMessage!, _errorPosition);
            }

            SkipWhitespace();
            if (!IsAtEnd)
            {
                return Fail($"Unexpected character '{Current}' at position {_pos}.", _pos);
            }

            return JsonPathParseResult.Success(new ParsedJsonPath(segments));
        }

        private bool TryParseSegments(bool stopInFilter, out List<JsonPathSegment> segments)
        {
            segments = [];

            while (!IsAtEnd)
            {
                if (stopInFilter && IsFilterPathBoundary())
                {
                    break;
                }

                if (Current == '.')
                {
                    int dotPos = _pos;
                    _pos++;

                    if (TryConsume('.'))
                    {
                        if (!TryParseDescendantSegment(dotPos, out JsonPathSegment? descSegment))
                        {
                            return false;
                        }

                        segments.Add(descSegment!);
                    }
                    else
                    {
                        if (!TryParseChildDotSegment(dotPos, out JsonPathSegment? childSegment))
                        {
                            return false;
                        }

                        segments.Add(childSegment!);
                    }
                }
                else if (Current == '[')
                {
                    if (!TryParseBracketSegment(isDescendant: false, out JsonPathSegment? bracketSegment))
                    {
                        return false;
                    }

                    segments.Add(bracketSegment!);
                }
                else
                {
                    break;
                }
            }

            return true;
        }

        private bool TryParseChildDotSegment(int dotPos, out JsonPathSegment? segment)
        {
            segment = null;
            if (IsAtEnd)
            {
                return SetError("Expected property name or '*' after '.'.", _pos);
            }

            if (TryConsume('*'))
            {
                segment = new ChildSegment([WildcardSelector.Instance]);
                return true;
            }

            if (!TryParseMemberIdentifier(out string name))
            {
                return SetError($"Expected property name or '*' after '.' at position {dotPos + 1}.", _pos);
            }

            segment = new ChildSegment([new NameSelector(name)]);
            return true;
        }

        private bool TryParseDescendantSegment(int dotPos, out JsonPathSegment? segment)
        {
            segment = null;
            if (IsAtEnd)
            {
                return SetError("Expected selector after '..'.", _pos);
            }

            if (Current == '[')
            {
                return TryParseBracketSegment(isDescendant: true, out segment);
            }

            if (TryConsume('*'))
            {
                segment = new DescendantSegment([WildcardSelector.Instance]);
                return true;
            }

            if (!TryParseMemberIdentifier(out string name))
            {
                return SetError($"Expected property name, '*', or '[' after '..' at position {dotPos + 2}.", _pos);
            }

            segment = new DescendantSegment([new NameSelector(name)]);
            return true;
        }

        private bool TryParseBracketSegment(bool isDescendant, out JsonPathSegment? segment)
        {
            segment = null;
            int openPos = _pos;
            if (!TryConsume('['))
            {
                return SetError("Expected '['.", _pos);
            }

            var selectors = new List<JsonPathSelector>();
            SkipWhitespace();

            if (IsAtEnd)
            {
                return SetError("Unterminated '[' selector.", openPos);
            }

            if (Current == ']')
            {
                return SetError("Bracket selector '[]' cannot be empty.", _pos);
            }

            while (true)
            {
                SkipWhitespace();
                if (!TryParseSelector(out JsonPathSelector? selector))
                {
                    return false;
                }

                selectors.Add(selector!);
                SkipWhitespace();

                if (TryConsume(','))
                {
                    continue;
                }

                if (TryConsume(']'))
                {
                    break;
                }

                return SetError(
                    IsAtEnd
                        ? $"Expected ']' to close bracket started at position {openPos}."
                        : $"Expected ',' or ']' at position {_pos}.",
                    _pos);
            }

            segment = isDescendant
                ? new DescendantSegment(selectors)
                : new ChildSegment(selectors);
            return true;
        }

        private bool TryParseSelector(out JsonPathSelector? selector)
        {
            selector = null;
            if (IsAtEnd)
            {
                return SetError("Unexpected end of expression inside '['.", _pos);
            }

            char c = Current;
            if (c == '*')
            {
                _pos++;
                selector = WildcardSelector.Instance;
                return true;
            }

            if (c is '\'' or '"')
            {
                if (!TryParseStringLiteral(out string? strValue))
                {
                    return false;
                }

                selector = new NameSelector(strValue!);
                return true;
            }

            if (c == '?')
            {
                _pos++;
                if (!TryEnterFilter())
                {
                    return false;
                }

                try
                {
                    SkipWhitespace();
                    if (!TryParseFilterOr(out FilterExpression? expr))
                    {
                        return false;
                    }

                    selector = new FilterSelector(expr!);
                    return true;
                }
                finally
                {
                    _filterDepth--;
                }
            }

            if (c == ':' || c == '-' || char.IsAsciiDigit(c))
            {
                return TryParseIndexOrSlice(out selector);
            }

            return SetError($"Unexpected token '{c}' inside bracket selector at position {_pos}.", _pos);
        }

        private bool TryParseIndexOrSlice(out JsonPathSelector? selector)
        {
            selector = null;
            int startPos = _pos;

            int? start = null;
            if (Current != ':')
            {
                if (!TryParseInt32(out int parsedStart))
                {
                    return false;
                }

                start = parsedStart;
            }

            SkipWhitespace();
            if (!TryConsume(':'))
            {
                if (start is null)
                {
                    return SetError("Expected integer index or slice.", startPos);
                }

                selector = new IndexSelector(start.Value);
                return true;
            }

            SkipWhitespace();
            int? end = null;
            if (!IsAtEnd && (Current == '-' || char.IsAsciiDigit(Current)))
            {
                if (!TryParseInt32(out int parsedEnd))
                {
                    return false;
                }

                end = parsedEnd;
                SkipWhitespace();
            }

            int step = 1;
            if (TryConsume(':'))
            {
                SkipWhitespace();
                if (!IsAtEnd && (Current == '-' || char.IsAsciiDigit(Current)))
                {
                    int stepPos = _pos;
                    if (!TryParseInt32(out int parsedStep))
                    {
                        return false;
                    }

                    if (parsedStep == 0)
                    {
                        return SetError("Slice step cannot be zero.", stepPos);
                    }

                    step = parsedStep;
                }
            }

            selector = new SliceSelector(start, end, step);
            return true;
        }

        private bool TryParseFilterOr(out FilterExpression? expression)
        {
            if (!TryParseFilterAnd(out expression))
            {
                return false;
            }

            while (true)
            {
                SkipWhitespace();
                if (!TryConsumeTwo('|', '|'))
                {
                    return true;
                }

                SkipWhitespace();
                if (!TryParseFilterAnd(out FilterExpression? right))
                {
                    return false;
                }

                expression = new LogicalOrExpression(expression!, right!);
            }
        }

        private bool TryParseFilterAnd(out FilterExpression? expression)
        {
            if (!TryParseFilterNot(out expression))
            {
                return false;
            }

            while (true)
            {
                SkipWhitespace();
                if (!TryConsumeTwo('&', '&'))
                {
                    return true;
                }

                SkipWhitespace();
                if (!TryParseFilterNot(out FilterExpression? right))
                {
                    return false;
                }

                expression = new LogicalAndExpression(expression!, right!);
            }
        }

        private bool TryParseFilterNot(out FilterExpression? expression)
        {
            SkipWhitespace();
            if (TryConsume('!'))
            {
                if (!TryEnterFilter())
                {
                    expression = null;
                    return false;
                }

                try
                {
                    SkipWhitespace();
                    if (!TryParseFilterNot(out FilterExpression? inner))
                    {
                        expression = null;
                        return false;
                    }

                    expression = new LogicalNotExpression(inner!);
                    return true;
                }
                finally
                {
                    _filterDepth--;
                }
            }

            return TryParseFilterPrimary(out expression);
        }

        private bool TryParseFilterPrimary(out FilterExpression? expression)
        {
            expression = null;
            SkipWhitespace();

            if (IsAtEnd)
            {
                return SetError("Expected filter expression.", _pos);
            }

            if (Current == '(')
            {
                int parenPos = _pos;
                _pos++;
                if (!TryEnterFilter())
                {
                    return false;
                }

                try
                {
                    SkipWhitespace();
                    if (!TryParseFilterOr(out FilterExpression? inner))
                    {
                        return false;
                    }

                    SkipWhitespace();
                    if (!TryConsume(')'))
                    {
                        return SetError($"Expected ')' to match '(' at position {parenPos}.", _pos);
                    }

                    expression = inner;
                    return true;
                }
                finally
                {
                    _filterDepth--;
                }
            }

            int operandPos = _pos;
            if (!TryParseFilterOperand(out FilterOperand? left))
            {
                return false;
            }

            SkipWhitespace();
            if (TryParseComparisonOperator(out ComparisonOperator op))
            {
                SkipWhitespace();
                if (!TryParseFilterOperand(out FilterOperand? right))
                {
                    return false;
                }

                expression = new ComparisonExpression(left!, op, right!);
                return true;
            }

            if (left is FilterPathOperand pathOperand)
            {
                expression = new ExistenceExpression(pathOperand);
                return true;
            }

            return SetError($"Expected comparison operator after literal at position {operandPos}.", operandPos);
        }

        private bool TryParseFilterOperand(out FilterOperand? operand)
        {
            operand = null;
            SkipWhitespace();

            if (IsAtEnd)
            {
                return SetError("Expected filter operand.", _pos);
            }

            char c = Current;
            if (c is '@' or '$')
            {
                bool fromRoot = c == '$';
                _pos++;
                if (!TryParseSegments(stopInFilter: true, out List<JsonPathSegment>? segments))
                {
                    return false;
                }

                operand = new FilterPathOperand(fromRoot, segments);
                return true;
            }

            if (c is '\'' or '"')
            {
                if (!TryParseStringLiteral(out string? strValue))
                {
                    return false;
                }

                operand = new FilterLiteralOperand(JsonValueCategory.String, strValue, null, null);
                return true;
            }

            if (c == '-' || char.IsAsciiDigit(c))
            {
                if (!TryParseDecimalLiteral(out decimal numberValue))
                {
                    return false;
                }

                operand = new FilterLiteralOperand(JsonValueCategory.Number, null, numberValue, null);
                return true;
            }

            if (TryConsumeKeyword("true"))
            {
                operand = new FilterLiteralOperand(JsonValueCategory.Boolean, null, null, true);
                return true;
            }

            if (TryConsumeKeyword("false"))
            {
                operand = new FilterLiteralOperand(JsonValueCategory.Boolean, null, null, false);
                return true;
            }

            if (TryConsumeKeyword("null"))
            {
                operand = new FilterLiteralOperand(JsonValueCategory.Null, null, null, null);
                return true;
            }

            return SetError($"Unexpected token '{c}' in filter expression at position {_pos}.", _pos);
        }

        private bool TryParseComparisonOperator(out ComparisonOperator op)
        {
            if (TryConsumeTwo('=', '='))
            {
                op = ComparisonOperator.Equal;
                return true;
            }

            if (TryConsumeTwo('!', '='))
            {
                op = ComparisonOperator.NotEqual;
                return true;
            }

            if (TryConsumeTwo('<', '='))
            {
                op = ComparisonOperator.LessThanOrEqual;
                return true;
            }

            if (TryConsumeTwo('>', '='))
            {
                op = ComparisonOperator.GreaterThanOrEqual;
                return true;
            }

            if (TryConsume('<'))
            {
                op = ComparisonOperator.LessThan;
                return true;
            }

            if (TryConsume('>'))
            {
                op = ComparisonOperator.GreaterThan;
                return true;
            }

            op = default;
            return false;
        }

        private bool TryParseMemberIdentifier(out string name)
        {
            int start = _pos;
            if (IsAtEnd)
            {
                name = string.Empty;
                return false;
            }

            char first = Current;
            if (!char.IsLetter(first) && first != '_')
            {
                name = string.Empty;
                return false;
            }

            _pos++;
            while (!IsAtEnd)
            {
                char c = Current;
                if (char.IsLetterOrDigit(c) || c == '_' || c == '-')
                {
                    _pos++;
                }
                else
                {
                    break;
                }
            }

            name = _input[start.._pos];
            return true;
        }

        private bool TryParseStringLiteral(out string? value)
        {
            value = null;
            int quotePos = _pos;
            char quote = Current;
            _pos++;

            var builder = new StringBuilder();
            while (!IsAtEnd)
            {
                char c = Current;
                _pos++;

                if (c == quote)
                {
                    value = builder.ToString();
                    return true;
                }

                if (c == '\\')
                {
                    if (IsAtEnd)
                    {
                        return SetError("Unterminated escape sequence in string literal.", _pos - 1);
                    }

                    char esc = Current;
                    _pos++;
                    switch (esc)
                    {
                        case '\'':
                            builder.Append('\'');
                            break;
                        case '"':
                            builder.Append('"');
                            break;
                        case '\\':
                            builder.Append('\\');
                            break;
                        case '/':
                            builder.Append('/');
                            break;
                        case 'b':
                            builder.Append('\b');
                            break;
                        case 'f':
                            builder.Append('\f');
                            break;
                        case 'n':
                            builder.Append('\n');
                            break;
                        case 'r':
                            builder.Append('\r');
                            break;
                        case 't':
                            builder.Append('\t');
                            break;
                        case 'u':
                            if (_pos + 4 > _input.Length ||
                                !ushort.TryParse(
                                    _input.AsSpan(_pos, 4),
                                    NumberStyles.HexNumber,
                                    CultureInfo.InvariantCulture,
                                    out ushort codeUnit))
                            {
                                return SetError("Invalid unicode escape sequence.", _pos - 2);
                            }

                            builder.Append((char)codeUnit);
                            _pos += 4;
                            break;
                        default:
                            return SetError($"Unsupported escape sequence '\\{esc}'.", _pos - 2);
                    }
                }
                else
                {
                    builder.Append(c);
                }
            }

            return SetError($"Unterminated string literal starting at position {quotePos}.", quotePos);
        }

        private bool TryParseInt32(out int value)
        {
            int start = _pos;
            if (!IsAtEnd && Current == '-')
            {
                _pos++;
            }

            int digitsStart = _pos;
            while (!IsAtEnd && char.IsAsciiDigit(Current))
            {
                _pos++;
            }

            if (_pos == digitsStart)
            {
                value = 0;
                return SetError($"Expected integer at position {start}.", start);
            }

            ReadOnlySpan<char> span = _input.AsSpan(start, _pos - start);
            if (!int.TryParse(span, NumberStyles.Integer, CultureInfo.InvariantCulture, out value))
            {
                return SetError($"Integer value '{span.ToString()}' is out of range.", start);
            }

            return true;
        }

        private bool TryParseDecimalLiteral(out decimal value)
        {
            int start = _pos;
            if (!IsAtEnd && Current == '-')
            {
                _pos++;
            }

            int intDigitsStart = _pos;
            while (!IsAtEnd && char.IsAsciiDigit(Current))
            {
                _pos++;
            }

            if (_pos == intDigitsStart)
            {
                value = 0;
                return SetError($"Invalid number literal at position {start}.", start);
            }

            if (!IsAtEnd && Current == '.')
            {
                _pos++;
                int fracDigitsStart = _pos;
                while (!IsAtEnd && char.IsAsciiDigit(Current))
                {
                    _pos++;
                }

                if (_pos == fracDigitsStart)
                {
                    value = 0;
                    return SetError($"Expected fractional digits in number literal at position {_pos}.", _pos);
                }
            }

            if (!IsAtEnd && (Current is 'e' or 'E'))
            {
                _pos++;
                if (!IsAtEnd && (Current is '+' or '-'))
                {
                    _pos++;
                }

                int expDigitsStart = _pos;
                while (!IsAtEnd && char.IsAsciiDigit(Current))
                {
                    _pos++;
                }

                if (_pos == expDigitsStart)
                {
                    value = 0;
                    return SetError($"Expected exponent digits in number literal at position {_pos}.", _pos);
                }
            }

            ReadOnlySpan<char> span = _input.AsSpan(start, _pos - start);
            if (!decimal.TryParse(
                span,
                NumberStyles.Float,
                CultureInfo.InvariantCulture,
                out value))
            {
                return SetError($"Number literal '{span.ToString()}' is out of range.", start);
            }

            return true;
        }

        private bool TryConsumeKeyword(string keyword)
        {
            if (_pos + keyword.Length > _input.Length)
            {
                return false;
            }

            if (!_input.AsSpan(_pos, keyword.Length).SequenceEqual(keyword.AsSpan()))
            {
                return false;
            }

            int nextIndex = _pos + keyword.Length;
            if (nextIndex < _input.Length)
            {
                char next = _input[nextIndex];
                if (char.IsLetterOrDigit(next) || next == '_')
                {
                    return false;
                }
            }

            _pos += keyword.Length;
            return true;
        }

        private bool IsFilterPathBoundary()
        {
            char c = Current;
            return char.IsWhiteSpace(c) || c is ')' or ']' or ',' or '=' or '!' or '<' or '>' or '&' or '|';
        }

        private bool TryEnterFilter()
        {
            _filterDepth++;
            if (_filterDepth > MaxFilterNestingDepth)
            {
                return SetError(
                    string.Create(
                        CultureInfo.InvariantCulture,
                        $"Filter expression exceeds maximum nesting depth of {MaxFilterNestingDepth}."),
                    _pos);
            }

            return true;
        }

        private bool TryConsume(char expected)
        {
            if (IsAtEnd || Current != expected)
            {
                return false;
            }

            _pos++;
            return true;
        }

        private bool TryConsumeTwo(char first, char second)
        {
            if (_pos + 1 >= _input.Length || _input[_pos] != first || _input[_pos + 1] != second)
            {
                return false;
            }

            _pos += 2;
            return true;
        }

        private void SkipWhitespace()
        {
            while (!IsAtEnd && char.IsWhiteSpace(Current))
            {
                _pos++;
            }
        }

        private bool SetError(string message, int position)
        {
            _errorMessage = message;
            _errorPosition = position;
            return false;
        }

        private static JsonPathParseResult Fail(string message, int position) =>
            JsonPathParseResult.Failure(message, position);

        private bool IsAtEnd => _pos >= _input.Length;
        private char Current => _input[_pos];
    }
}

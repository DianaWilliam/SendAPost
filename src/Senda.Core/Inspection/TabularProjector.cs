using System.Globalization;
using System.Text.Json;

namespace Senda.Core.Inspection;

public interface ITabularProjector
{
    ResponseJsonStructure AnalyzeStructure(JsonElement root);
    TabularProjectionResult Project(JsonElement root, TabularProjectionOptions? options = null);
}

public sealed class TabularProjector : ITabularProjector
{
    private const int StructureSampleLimit = 50;
    private const int MaxAllowedFlattenDepth = 5;
    private const int MaxAllowedColumns = 1000;
    private const int MaxAllowedRows = 250_000;

    private static readonly string[] PreferredWrapperNames =
    [
        "data",
        "items",
        "results",
        "records",
        "value",
        "values",
        "rows",
        "entries",
        "content",
        "list"
    ];

    private readonly IJsonPathEvaluator _jsonPathEvaluator;

    public TabularProjector(IJsonPathEvaluator jsonPathEvaluator)
    {
        ArgumentNullException.ThrowIfNull(jsonPathEvaluator);
        _jsonPathEvaluator = jsonPathEvaluator;
    }

    public ResponseJsonStructure AnalyzeStructure(JsonElement root)
    {
        JsonValueCategory rootKind = JsonInspectionFormatting.GetCategory(root);

        if (root.ValueKind == JsonValueKind.Array)
        {
            TabularSourceCandidate candidate = InspectArrayCandidate("$", root);
            return new ResponseJsonStructure(
                IsValidJson: true,
                RootKind: rootKind,
                ErrorMessage: null,
                DefaultTablePath: candidate.Path,
                TableCandidates: [candidate]);
        }

        if (root.ValueKind == JsonValueKind.Object)
        {
            var candidates = new List<CandidateInfo>();
            CollectObjectArrayCandidates(root, "$", depth: 1, candidates);

            int rootKeyCount = CountObjectProperties(root);
            var orderedCandidates = new List<TabularSourceCandidate>(candidates.Count + 1);
            foreach (CandidateInfo info in candidates)
            {
                orderedCandidates.Add(info.Candidate);
            }

            orderedCandidates.Add(new TabularSourceCandidate(
                "$",
                TabularSourceKinds.SingleObject,
                RowCount: 1,
                EstimatedColumns: rootKeyCount));

            string defaultPath = SelectDefaultTablePath(candidates);
            return new ResponseJsonStructure(
                IsValidJson: true,
                RootKind: rootKind,
                ErrorMessage: null,
                DefaultTablePath: defaultPath,
                TableCandidates: orderedCandidates);
        }

        return new ResponseJsonStructure(
            IsValidJson: true,
            RootKind: rootKind,
            ErrorMessage: null,
            DefaultTablePath: null,
            TableCandidates: []);
    }

    public TabularProjectionResult Project(JsonElement root, TabularProjectionOptions? options = null)
    {
        TabularProjectionOptions effectiveOptions = options ?? new TabularProjectionOptions();

        int maxFlattenDepth = Math.Clamp(effectiveOptions.MaxFlattenDepth, 0, MaxAllowedFlattenDepth);
        int maxColumns = Math.Clamp(effectiveOptions.MaxColumns, 1, MaxAllowedColumns);
        int maxRows = Math.Clamp(effectiveOptions.MaxRows, 1, MaxAllowedRows);

        string sourcePath = string.IsNullOrWhiteSpace(effectiveOptions.SourcePath)
            ? AnalyzeStructure(root).DefaultTablePath ?? "$"
            : effectiveOptions.SourcePath.Trim();

        JsonPathNodeEvaluationResult evalResult = _jsonPathEvaluator.EvaluateElements(
            root,
            sourcePath,
            maxMatches: maxRows + 1);

        if (!evalResult.IsSuccess)
        {
            return TabularProjectionResult.Failure(
                evalResult.ErrorMessage ?? "Invalid source JSONPath.",
                evalResult.ErrorPosition);
        }

        var rowElements = new List<(string RowJsonPath, JsonElement Element)>();
        bool truncatedRows = false;

        if (evalResult.Matches.Count == 1 && evalResult.Matches[0].Element.ValueKind == JsonValueKind.Array)
        {
            JsonPathNodeMatch arrayMatch = evalResult.Matches[0];
            int idx = 0;
            foreach (JsonElement item in arrayMatch.Element.EnumerateArray())
            {
                if (rowElements.Count >= maxRows)
                {
                    truncatedRows = true;
                    break;
                }

                string itemPath = string.Create(CultureInfo.InvariantCulture, $"{arrayMatch.NormalizedPath}[{idx}]");
                rowElements.Add((itemPath, item));
                idx++;
            }
        }
        else
        {
            truncatedRows = evalResult.Truncated;
            int limit = Math.Min(evalResult.Matches.Count, maxRows);
            if (evalResult.Matches.Count > maxRows)
            {
                truncatedRows = true;
            }

            for (int i = 0; i < limit; i++)
            {
                JsonPathNodeMatch match = evalResult.Matches[i];
                rowElements.Add((match.NormalizedPath, match.Element));
            }
        }

        var columnRegistry = new ColumnRegistry(maxColumns);
        var rawRows = new List<(int RowIndex, string RowJsonPath, Dictionary<int, TabularCell> Cells)>(rowElements.Count);

        for (int i = 0; i < rowElements.Count; i++)
        {
            (string rowPath, JsonElement rowElement) = rowElements[i];
            var rowCells = new Dictionary<int, TabularCell>();

            if (rowElement.ValueKind == JsonValueKind.Object)
            {
                FlattenObjectIntoRow(
                    rowElement,
                    labelPrefix: string.Empty,
                    relativePathPrefix: string.Empty,
                    currentDepth: 0,
                    maxFlattenDepth,
                    columnRegistry,
                    rowCells);
            }
            else
            {
                if (columnRegistry.TryGetOrAdd("$value", "value", string.Empty, out int colIndex))
                {
                    TabularCell cell = CreateCell(rowElement);
                    columnRegistry.ObserveKind(colIndex, cell.Kind);
                    rowCells[colIndex] = cell;
                }
            }

            rawRows.Add((i, rowPath, rowCells));
        }

        TabularColumn[] columns = columnRegistry.BuildColumns();
        int colCount = columns.Length;
        var rows = new TabularRow[rawRows.Count];

        for (int i = 0; i < rawRows.Count; i++)
        {
            (int rowIndex, string rowPath, Dictionary<int, TabularCell> map) = rawRows[i];
            var cells = new TabularCell[colCount];
            for (int c = 0; c < colCount; c++)
            {
                cells[c] = map.TryGetValue(c, out TabularCell? cell) ? cell : TabularCell.Empty;
            }

            rows[i] = new TabularRow(rowIndex, rowPath, cells);
        }

        var projection = new TabularProjection(
            sourcePath,
            maxFlattenDepth,
            truncatedRows,
            columnRegistry.Truncated,
            columns,
            rows);

        return TabularProjectionResult.Success(projection);
    }

    private static void FlattenObjectIntoRow(
        JsonElement obj,
        string labelPrefix,
        string relativePathPrefix,
        int currentDepth,
        int maxFlattenDepth,
        ColumnRegistry columnRegistry,
        Dictionary<int, TabularCell> rowCells)
    {
        foreach (JsonProperty prop in obj.EnumerateObject())
        {
            string label = string.IsNullOrEmpty(labelPrefix)
                ? prop.Name
                : string.Concat(labelPrefix, ".", prop.Name);
            string relativePath = relativePathPrefix +
                JsonInspectionFormatting.FormatNormalizedPropertySegment(prop.Name);

            if (prop.Value.ValueKind == JsonValueKind.Object &&
                currentDepth < maxFlattenDepth &&
                HasAnyProperty(prop.Value))
            {
                FlattenObjectIntoRow(
                    prop.Value,
                    label,
                    relativePath,
                    currentDepth + 1,
                    maxFlattenDepth,
                    columnRegistry,
                    rowCells);
            }
            else if (columnRegistry.TryGetOrAdd(relativePath, label, relativePath, out int colIndex))
            {
                TabularCell cell = CreateCell(prop.Value);
                columnRegistry.ObserveKind(colIndex, cell.Kind);
                rowCells[colIndex] = cell;
            }
        }
    }

    private static TabularCell CreateCell(JsonElement element)
    {
        JsonValueCategory kind = JsonInspectionFormatting.GetCategory(element);
        string displayValue = JsonInspectionFormatting.FormatDisplayValue(element, nullAsEmpty: false);

        string? rawJson = element.ValueKind switch
        {
            JsonValueKind.Object or JsonValueKind.Array =>
                JsonInspectionFormatting.TruncateRawJsonPreview(element.GetRawText()),
            _ => null
        };

        decimal? sortNumber = element.ValueKind == JsonValueKind.Number && element.TryGetDecimal(out decimal dec)
            ? dec
            : null;

        bool? sortBool = element.ValueKind switch
        {
            JsonValueKind.True => true,
            JsonValueKind.False => false,
            _ => null
        };

        return new TabularCell(kind, displayValue, rawJson, sortNumber, sortBool);
    }

    private static void CollectObjectArrayCandidates(
        JsonElement obj,
        string parentPath,
        int depth,
        List<CandidateInfo> candidates)
    {
        if (depth > 2)
        {
            return;
        }

        int appearanceIndex = 0;
        foreach (JsonProperty prop in obj.EnumerateObject())
        {
            string propPath = parentPath + JsonInspectionFormatting.FormatNormalizedPropertySegment(prop.Name);
            if (prop.Value.ValueKind == JsonValueKind.Array)
            {
                TabularSourceCandidate candidate = InspectArrayCandidate(propPath, prop.Value);
                candidates.Add(new CandidateInfo(candidate, prop.Name, depth, appearanceIndex));
            }
            else if (prop.Value.ValueKind == JsonValueKind.Object && depth < 2)
            {
                CollectObjectArrayCandidates(prop.Value, propPath, depth + 1, candidates);
            }

            appearanceIndex++;
        }
    }

    private static TabularSourceCandidate InspectArrayCandidate(string path, JsonElement arrayElement)
    {
        int count = arrayElement.GetArrayLength();
        if (count == 0)
        {
            return new TabularSourceCandidate(path, TabularSourceKinds.ObjectArray, 0, 0);
        }

        int sampled = 0;
        int objectItems = 0;
        var uniqueKeys = new HashSet<string>(StringComparer.Ordinal);

        foreach (JsonElement item in arrayElement.EnumerateArray())
        {
            if (item.ValueKind == JsonValueKind.Object)
            {
                objectItems++;
                foreach (JsonProperty prop in item.EnumerateObject())
                {
                    uniqueKeys.Add(prop.Name);
                }
            }

            sampled++;
            if (sampled >= StructureSampleLimit)
            {
                break;
            }
        }

        if (objectItems > 0)
        {
            return new TabularSourceCandidate(
                path,
                TabularSourceKinds.ObjectArray,
                count,
                uniqueKeys.Count);
        }

        return new TabularSourceCandidate(
            path,
            TabularSourceKinds.PrimitiveArray,
            count,
            EstimatedColumns: 1);
    }

    private static string SelectDefaultTablePath(List<CandidateInfo> candidates)
    {
        if (candidates.Count == 0)
        {
            return "$";
        }

        CandidateInfo? bestDepth1NonEmptyObjArray = candidates
            .Where(c => c.Depth == 1 &&
                        c.Candidate.Kind == TabularSourceKinds.ObjectArray &&
                        c.Candidate.RowCount > 0)
            .OrderBy(c => GetPreferredWrapperRank(c.PropertyName))
            .ThenByDescending(c => c.Candidate.RowCount)
            .ThenBy(c => c.AppearanceIndex)
            .FirstOrDefault();

        if (bestDepth1NonEmptyObjArray is not null)
        {
            return bestDepth1NonEmptyObjArray.Candidate.Path;
        }

        CandidateInfo? bestDepth2NonEmptyObjArray = candidates
            .Where(c => c.Depth == 2 &&
                        c.Candidate.Kind == TabularSourceKinds.ObjectArray &&
                        c.Candidate.RowCount > 0)
            .OrderBy(c => GetPreferredWrapperRank(c.PropertyName))
            .ThenByDescending(c => c.Candidate.RowCount)
            .ThenBy(c => c.AppearanceIndex)
            .FirstOrDefault();

        if (bestDepth2NonEmptyObjArray is not null)
        {
            return bestDepth2NonEmptyObjArray.Candidate.Path;
        }

        CandidateInfo? depth1EmptyObjArray = candidates
            .Where(c => c.Depth == 1 && c.Candidate.Kind == TabularSourceKinds.ObjectArray)
            .OrderBy(c => GetPreferredWrapperRank(c.PropertyName))
            .ThenBy(c => c.AppearanceIndex)
            .FirstOrDefault();

        if (depth1EmptyObjArray is not null)
        {
            return depth1EmptyObjArray.Candidate.Path;
        }

        CandidateInfo? nonEmptyPrimitiveArray = candidates
            .Where(c => c.Candidate.Kind == TabularSourceKinds.PrimitiveArray && c.Candidate.RowCount > 0)
            .OrderBy(c => c.Depth)
            .ThenByDescending(c => c.Candidate.RowCount)
            .ThenBy(c => c.AppearanceIndex)
            .FirstOrDefault();

        if (nonEmptyPrimitiveArray is not null)
        {
            return nonEmptyPrimitiveArray.Candidate.Path;
        }

        return "$";
    }

    private static int GetPreferredWrapperRank(string propertyName)
    {
        for (int i = 0; i < PreferredWrapperNames.Length; i++)
        {
            if (string.Equals(propertyName, PreferredWrapperNames[i], StringComparison.OrdinalIgnoreCase))
            {
                return i;
            }
        }

        return int.MaxValue;
    }

    private static bool HasAnyProperty(JsonElement obj)
    {
        foreach (JsonProperty _ in obj.EnumerateObject())
        {
            return true;
        }

        return false;
    }

    private static int CountObjectProperties(JsonElement obj)
    {
        int count = 0;
        foreach (JsonProperty _ in obj.EnumerateObject())
        {
            count++;
        }

        return count;
    }

    private sealed record CandidateInfo(
        TabularSourceCandidate Candidate,
        string PropertyName,
        int Depth,
        int AppearanceIndex);

    private sealed class ColumnRegistry(int maxColumns)
    {
        private readonly int _maxColumns = maxColumns;
        private readonly Dictionary<string, int> _keyToIndex = new(StringComparer.Ordinal);
        private readonly List<ColumnBuilder> _columns = [];

        public bool Truncated { get; private set; }

        public bool TryGetOrAdd(string key, string label, string relativeJsonPath, out int index)
        {
            if (_keyToIndex.TryGetValue(key, out index))
            {
                return true;
            }

            if (_columns.Count >= _maxColumns)
            {
                Truncated = true;
                index = -1;
                return false;
            }

            index = _columns.Count;
            _keyToIndex[key] = index;
            _columns.Add(new ColumnBuilder(key, label, relativeJsonPath));
            return true;
        }

        public void ObserveKind(int columnIndex, JsonValueCategory kind)
        {
            _columns[columnIndex].Observe(kind);
        }

        public TabularColumn[] BuildColumns()
        {
            var result = new TabularColumn[_columns.Count];
            for (int i = 0; i < _columns.Count; i++)
            {
                result[i] = _columns[i].Build();
            }

            return result;
        }
    }

    private sealed class ColumnBuilder(string key, string label, string relativeJsonPath)
    {
        private readonly Dictionary<JsonValueCategory, int> _counts = [];

        public void Observe(JsonValueCategory kind)
        {
            if (kind == JsonValueCategory.Null)
            {
                return;
            }

            _counts.TryGetValue(kind, out int existing);
            _counts[kind] = existing + 1;
        }

        public TabularColumn Build()
        {
            JsonValueCategory dominant = JsonValueCategory.Null;
            int bestCount = 0;

            foreach (KeyValuePair<JsonValueCategory, int> pair in _counts)
            {
                if (pair.Value > bestCount)
                {
                    bestCount = pair.Value;
                    dominant = pair.Key;
                }
            }

            return new TabularColumn(key, label, relativeJsonPath, dominant);
        }
    }
}

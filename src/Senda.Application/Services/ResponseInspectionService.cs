using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Text.Json;
using Senda.Application.Caching;
using Senda.Application.Contracts;
using Senda.Application.Ipc;
using Senda.Application.State;
using Senda.Core.Domain;
using Senda.Core.Inspection;

namespace Senda.Application.Services;

public interface IResponseInspectionService
{
    InspectResponseResultDto Inspect(InspectResponseParams query);
    QueryJsonPathResultDto QueryJsonPath(QueryJsonPathParams query);
    ProjectTableResultDto ProjectTable(ProjectTableParams query);
    ExtractToRuntimeResultDto ExtractToRuntime(ExtractToRuntimeParams command);
}

public sealed class ResponseInspectionService : IResponseInspectionService, IDisposable
{
    private const int DefaultMaxCachedProjections = 5;
    private const int MaxDefaultTablePaths = 32;
    private const int MaxQueryMatchesLimit = 5000;
    private const int MaxTablePageLimit = 2000;
    private const int MaxFlattenDepthLimit = 5;
    private const int MaxPreviewLength = 200;

    private readonly IResponseStore _responseStore;
    private readonly IWorkspaceSession _session;
    private readonly IJsonPathEvaluator _jsonPathEvaluator;
    private readonly ITabularProjector _tabularProjector;
    private readonly int _maxCachedProjections;
    private readonly Lock _cacheSync = new();
    private readonly Dictionary<ProjectionCacheKey, LinkedListNode<ProjectionCacheEntry>> _projectionIndex = [];
    private readonly LinkedList<ProjectionCacheEntry> _projectionLru = [];
    private readonly Dictionary<string, LinkedListNode<DefaultPathEntry>> _defaultPathIndex = new(StringComparer.Ordinal);
    private readonly LinkedList<DefaultPathEntry> _defaultPathLru = [];

    public ResponseInspectionService(
        IResponseStore responseStore,
        IWorkspaceSession session,
        IJsonPathEvaluator jsonPathEvaluator,
        ITabularProjector tabularProjector,
        int maxCachedProjections = DefaultMaxCachedProjections)
    {
        ArgumentNullException.ThrowIfNull(responseStore);
        ArgumentNullException.ThrowIfNull(session);
        ArgumentNullException.ThrowIfNull(jsonPathEvaluator);
        ArgumentNullException.ThrowIfNull(tabularProjector);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxCachedProjections, 1);

        _responseStore = responseStore;
        _session = session;
        _jsonPathEvaluator = jsonPathEvaluator;
        _tabularProjector = tabularProjector;
        _maxCachedProjections = maxCachedProjections;

        _responseStore.Invalidated += OnResponseStoreInvalidated;
    }

    public void Dispose()
    {
        _responseStore.Invalidated -= OnResponseStoreInvalidated;
        ClearLocalCaches();
    }

    public InspectResponseResultDto Inspect(InspectResponseParams query)
    {
        ArgumentNullException.ThrowIfNull(query);
        string responseId = RequireResponseId(query.ResponseId);
        HttpResponseSnapshot snapshot = GetSnapshotOrThrow(responseId);

        if (!TryParseJsonDocument(snapshot, out JsonDocument? document, out string? parseError))
        {
            return new InspectResponseResultDto(
                responseId,
                IsValidJson: false,
                BodyTruncated: snapshot.BodyTruncated,
                RootKind: null,
                ErrorMessage: parseError,
                DefaultTablePath: null,
                TableCandidates: []);
        }

        using (document)
        {
            ResponseJsonStructure structure = _tabularProjector.AnalyzeStructure(document!.RootElement);
            if (!string.IsNullOrWhiteSpace(structure.DefaultTablePath))
            {
                CacheDefaultTablePath(responseId, structure.DefaultTablePath);
            }

            TabularSourceCandidateDto[] candidates = structure.TableCandidates
                .Select(c => new TabularSourceCandidateDto(c.Path, c.Kind, c.RowCount, c.EstimatedColumns))
                .ToArray();

            string? rootKind = structure.RootKind.HasValue
                ? JsonInspectionFormatting.ToCategoryName(structure.RootKind.Value)
                : null;

            return new InspectResponseResultDto(
                responseId,
                IsValidJson: true,
                BodyTruncated: snapshot.BodyTruncated,
                RootKind: rootKind,
                ErrorMessage: null,
                DefaultTablePath: structure.DefaultTablePath,
                TableCandidates: candidates);
        }
    }

    public QueryJsonPathResultDto QueryJsonPath(QueryJsonPathParams query)
    {
        ArgumentNullException.ThrowIfNull(query);
        string responseId = RequireResponseId(query.ResponseId);

        if (string.IsNullOrWhiteSpace(query.Expression))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'expression' is required.");
        }

        if (query.MaxMatches < 1 || query.MaxMatches > MaxQueryMatchesLimit)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                string.Create(
                    CultureInfo.InvariantCulture,
                    $"Parameter 'maxMatches' must be between 1 and {MaxQueryMatchesLimit}."));
        }

        HttpResponseSnapshot snapshot = GetSnapshotOrThrow(responseId);

        if (!TryParseJsonDocument(snapshot, out JsonDocument? document, out string? parseError))
        {
            return new QueryJsonPathResultDto(
                responseId,
                query.Expression,
                IsSuccess: false,
                ErrorMessage: parseError,
                ErrorPosition: null,
                TotalMatches: 0,
                Truncated: false,
                Matches: []);
        }

        using (document)
        {
            JsonPathEvaluationResult result = _jsonPathEvaluator.Evaluate(
                document!.RootElement,
                query.Expression,
                query.MaxMatches);

            if (!result.IsSuccess)
            {
                return new QueryJsonPathResultDto(
                    responseId,
                    query.Expression,
                    IsSuccess: false,
                    ErrorMessage: result.ErrorMessage,
                    ErrorPosition: result.ErrorPosition,
                    TotalMatches: 0,
                    Truncated: false,
                    Matches: []);
            }

            JsonPathMatchDto[] matches = result.Matches
                .Select(m => new JsonPathMatchDto(
                    m.NormalizedPath,
                    JsonInspectionFormatting.ToCategoryName(m.Kind),
                    m.DisplayValue,
                    JsonInspectionFormatting.TruncateRawJsonPreview(m.RawJson)))
                .ToArray();

            return new QueryJsonPathResultDto(
                responseId,
                query.Expression,
                IsSuccess: true,
                ErrorMessage: null,
                ErrorPosition: null,
                TotalMatches: result.TotalMatches,
                Truncated: result.Truncated,
                Matches: matches);
        }
    }

    public ProjectTableResultDto ProjectTable(ProjectTableParams query)
    {
        ArgumentNullException.ThrowIfNull(query);
        string responseId = RequireResponseId(query.ResponseId);

        if (query.MaxFlattenDepth < 0 || query.MaxFlattenDepth > MaxFlattenDepthLimit)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                string.Create(
                    CultureInfo.InvariantCulture,
                    $"Parameter 'maxFlattenDepth' must be between 0 and {MaxFlattenDepthLimit}."));
        }

        if (query.Offset < 0)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                "Parameter 'offset' cannot be negative.");
        }

        if (query.Limit < 1 || query.Limit > MaxTablePageLimit)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                string.Create(
                    CultureInfo.InvariantCulture,
                    $"Parameter 'limit' must be between 1 and {MaxTablePageLimit}."));
        }

        bool descending = ParseSortDirection(query.SortDirection);
        HttpResponseSnapshot snapshot = GetSnapshotOrThrow(responseId);

        TabularProjection projection = GetOrBuildProjection(
            responseId,
            snapshot,
            query.SourcePath,
            query.MaxFlattenDepth);

        IReadOnlyList<TabularRow> filtered = FilterRows(projection.Rows, query.Search);
        IReadOnlyList<TabularRow> sorted = SortRows(
            filtered,
            projection.Columns,
            query.SortColumnKey,
            descending);

        int totalRows = projection.Rows.Count;
        int filteredRows = sorted.Count;
        int start = Math.Min(query.Offset, filteredRows);
        int count = Math.Min(query.Limit, filteredRows - start);
        bool hasMore = start + count < filteredRows;

        var pageRows = new TabularRowDto[count];
        for (int i = 0; i < count; i++)
        {
            TabularRow row = sorted[start + i];
            var cellDtos = new TabularCellDto[row.Cells.Count];
            for (int c = 0; c < row.Cells.Count; c++)
            {
                TabularCell cell = row.Cells[c];
                cellDtos[c] = new TabularCellDto(
                    JsonInspectionFormatting.ToCategoryName(cell.Kind),
                    cell.DisplayValue,
                    cell.RawJson);
            }

            pageRows[i] = new TabularRowDto(row.RowIndex, row.RowJsonPath, cellDtos);
        }

        TabularColumnDto[] columnDtos = projection.Columns
            .Select(col => new TabularColumnDto(
                col.Key,
                col.Label,
                col.RelativeJsonPath,
                JsonInspectionFormatting.ToCategoryName(col.DominantKind)))
            .ToArray();

        return new ProjectTableResultDto(
            responseId,
            projection.SourcePath,
            projection.MaxFlattenDepth,
            totalRows,
            filteredRows,
            query.Offset,
            query.Limit,
            hasMore,
            projection.TruncatedRows,
            projection.TruncatedColumns,
            columnDtos,
            pageRows);
    }

    public ExtractToRuntimeResultDto ExtractToRuntime(ExtractToRuntimeParams command)
    {
        ArgumentNullException.ThrowIfNull(command);
        string responseId = RequireResponseId(command.ResponseId);

        if (string.IsNullOrWhiteSpace(command.JsonPath))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'jsonPath' is required.");
        }

        if (string.IsNullOrWhiteSpace(command.VariableKey))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'variableKey' is required.");
        }

        if (command.MatchIndex < 0)
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                "Parameter 'matchIndex' cannot be negative.");
        }

        HttpResponseSnapshot snapshot = GetSnapshotOrThrow(responseId);
        if (!TryParseJsonDocument(snapshot, out JsonDocument? document, out string? parseError))
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                parseError ?? "Response body is not valid JSON.");
        }

        using (document)
        {
            JsonPathNodeEvaluationResult evalResult = _jsonPathEvaluator.EvaluateElements(
                document!.RootElement,
                command.JsonPath,
                maxMatches: command.MatchIndex + 1);

            if (!evalResult.IsSuccess)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.InvalidParams,
                    evalResult.ErrorMessage ?? "Invalid JSONPath expression.");
            }

            if (command.MatchIndex >= evalResult.Matches.Count)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.NotFound,
                    string.Create(
                        CultureInfo.InvariantCulture,
                        $"No JSONPath match found at index {command.MatchIndex} for '{command.JsonPath}'."));
            }

            JsonPathNodeMatch match = evalResult.Matches[command.MatchIndex];
            string variableKey = command.VariableKey.Trim();
            string extractedValue = JsonInspectionFormatting.ExtractRuntimeStringValue(match.Element);
            JsonValueCategory category = JsonInspectionFormatting.GetCategory(match.Element);

            _session.SetRuntimeVariable(variableKey, extractedValue, command.IsSecret);

            string preview = command.IsSecret
                ? "***"
                : BuildPreview(extractedValue);

            return new ExtractToRuntimeResultDto(
                variableKey,
                match.NormalizedPath,
                JsonInspectionFormatting.ToCategoryName(category),
                preview,
                command.IsSecret);
        }
    }

    private TabularProjection GetOrBuildProjection(
        string responseId,
        HttpResponseSnapshot snapshot,
        string? requestedSourcePath,
        int maxFlattenDepth)
    {
        string? resolvedSourcePath = string.IsNullOrWhiteSpace(requestedSourcePath)
            ? TryGetCachedDefaultPath(responseId)
            : requestedSourcePath.Trim();

        if (!string.IsNullOrEmpty(resolvedSourcePath))
        {
            var fastKey = new ProjectionCacheKey(responseId, resolvedSourcePath, maxFlattenDepth);
            if (TryGetCachedProjection(fastKey, out TabularProjection? cachedProjection) && cachedProjection is not null)
            {
                return cachedProjection;
            }
        }

        if (!TryParseJsonDocument(snapshot, out JsonDocument? document, out string? parseError))
        {
            throw new ApplicationErrorException(
                IpcErrorCodes.InvalidParams,
                parseError ?? "Response body is not valid JSON.");
        }

        using (document)
        {
            if (string.IsNullOrEmpty(resolvedSourcePath))
            {
                ResponseJsonStructure structure = _tabularProjector.AnalyzeStructure(document!.RootElement);
                resolvedSourcePath = structure.DefaultTablePath ?? "$";
                if (!string.IsNullOrWhiteSpace(structure.DefaultTablePath))
                {
                    CacheDefaultTablePath(responseId, structure.DefaultTablePath);
                }

                var resolvedKey = new ProjectionCacheKey(responseId, resolvedSourcePath, maxFlattenDepth);
                if (TryGetCachedProjection(resolvedKey, out TabularProjection? cachedAfterInspect) &&
                    cachedAfterInspect is not null)
                {
                    return cachedAfterInspect;
                }
            }

            TabularProjectionResult result = _tabularProjector.Project(
                document!.RootElement,
                new TabularProjectionOptions
                {
                    SourcePath = resolvedSourcePath,
                    MaxFlattenDepth = maxFlattenDepth
                });

            if (!result.IsSuccess || result.Projection is null)
            {
                throw new ApplicationErrorException(
                    IpcErrorCodes.InvalidParams,
                    result.ErrorMessage ?? "Failed to project response into table.");
            }

            var cacheKey = new ProjectionCacheKey(responseId, result.Projection.SourcePath, maxFlattenDepth);
            StoreProjection(cacheKey, result.Projection);
            return result.Projection;
        }
    }

    private HttpResponseSnapshot GetSnapshotOrThrow(string responseId)
    {
        if (_responseStore.TryGet(responseId, out HttpResponseSnapshot? snapshot) && snapshot is not null)
        {
            return snapshot;
        }

        EvictResponseFromLocalCaches(responseId);
        throw new ApplicationErrorException(
            IpcErrorCodes.NotFound,
            $"Response '{responseId}' was not found or was evicted from cache.");
    }

    private string? TryGetCachedDefaultPath(string responseId)
    {
        lock (_cacheSync)
        {
            if (!_defaultPathIndex.TryGetValue(responseId, out LinkedListNode<DefaultPathEntry>? node))
            {
                return null;
            }

            if (node != _defaultPathLru.First)
            {
                _defaultPathLru.Remove(node);
                _defaultPathLru.AddFirst(node);
            }

            return node.Value.DefaultPath;
        }
    }

    private void CacheDefaultTablePath(string responseId, string defaultPath)
    {
        lock (_cacheSync)
        {
            if (_defaultPathIndex.TryGetValue(responseId, out LinkedListNode<DefaultPathEntry>? existing))
            {
                _defaultPathLru.Remove(existing);
                _defaultPathIndex.Remove(responseId);
            }

            LinkedListNode<DefaultPathEntry> newNode = _defaultPathLru.AddFirst(
                new DefaultPathEntry(responseId, defaultPath));
            _defaultPathIndex[responseId] = newNode;

            while (_defaultPathIndex.Count > MaxDefaultTablePaths)
            {
                LinkedListNode<DefaultPathEntry>? oldest = _defaultPathLru.Last;
                if (oldest is null)
                {
                    break;
                }

                _defaultPathLru.RemoveLast();
                _defaultPathIndex.Remove(oldest.Value.ResponseId);
            }
        }
    }

    private bool TryGetCachedProjection(ProjectionCacheKey key, out TabularProjection? projection)
    {
        lock (_cacheSync)
        {
            if (!_projectionIndex.TryGetValue(key, out LinkedListNode<ProjectionCacheEntry>? node))
            {
                projection = null;
                return false;
            }

            if (node != _projectionLru.First)
            {
                _projectionLru.Remove(node);
                _projectionLru.AddFirst(node);
            }

            projection = node.Value.Projection;
            return true;
        }
    }

    private void StoreProjection(ProjectionCacheKey key, TabularProjection projection)
    {
        lock (_cacheSync)
        {
            if (_projectionIndex.TryGetValue(key, out LinkedListNode<ProjectionCacheEntry>? existingNode))
            {
                _projectionLru.Remove(existingNode);
                _projectionIndex.Remove(key);
            }

            LinkedListNode<ProjectionCacheEntry> newNode = _projectionLru.AddFirst(
                new ProjectionCacheEntry(key, projection));
            _projectionIndex[key] = newNode;

            while (_projectionIndex.Count > _maxCachedProjections)
            {
                LinkedListNode<ProjectionCacheEntry>? oldest = _projectionLru.Last;
                if (oldest is null)
                {
                    break;
                }

                _projectionLru.RemoveLast();
                _projectionIndex.Remove(oldest.Value.Key);
            }
        }
    }

    private void OnResponseStoreInvalidated(object? sender, string? responseId)
    {
        if (responseId is null)
        {
            ClearLocalCaches();
        }
        else
        {
            EvictResponseFromLocalCaches(responseId);
        }
    }

    private void ClearLocalCaches()
    {
        lock (_cacheSync)
        {
            _defaultPathIndex.Clear();
            _defaultPathLru.Clear();
            _projectionIndex.Clear();
            _projectionLru.Clear();
        }
    }

    private void EvictResponseFromLocalCaches(string responseId)
    {
        lock (_cacheSync)
        {
            if (_defaultPathIndex.Remove(responseId, out LinkedListNode<DefaultPathEntry>? pathNode))
            {
                _defaultPathLru.Remove(pathNode);
            }

            LinkedListNode<ProjectionCacheEntry>? current = _projectionLru.First;
            while (current is not null)
            {
                LinkedListNode<ProjectionCacheEntry>? next = current.Next;
                if (string.Equals(current.Value.Key.ResponseId, responseId, StringComparison.Ordinal))
                {
                    _projectionLru.Remove(current);
                    _projectionIndex.Remove(current.Value.Key);
                }

                current = next;
            }
        }
    }

    private static string RequireResponseId(string? responseId)
    {
        if (string.IsNullOrWhiteSpace(responseId))
        {
            throw new ApplicationErrorException(IpcErrorCodes.InvalidParams, "Parameter 'responseId' is required.");
        }

        return responseId.Trim();
    }

    private static bool ParseSortDirection(string? sortDirection)
    {
        if (string.IsNullOrWhiteSpace(sortDirection) ||
            string.Equals(sortDirection.Trim(), "asc", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        if (string.Equals(sortDirection.Trim(), "desc", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        throw new ApplicationErrorException(
            IpcErrorCodes.InvalidParams,
            $"Invalid sortDirection '{sortDirection}'. Expected 'asc' or 'desc'.");
    }

    private static IReadOnlyList<TabularRow> FilterRows(IReadOnlyList<TabularRow> rows, string? search)
    {
        if (string.IsNullOrWhiteSpace(search))
        {
            return rows;
        }

        string term = search.Trim();
        var matches = new List<TabularRow>();

        foreach (TabularRow row in rows)
        {
            bool rowMatches = false;
            for (int c = 0; c < row.Cells.Count; c++)
            {
                TabularCell cell = row.Cells[c];
                if (cell.DisplayValue.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                    (cell.RawJson is not null && cell.RawJson.Contains(term, StringComparison.OrdinalIgnoreCase)))
                {
                    rowMatches = true;
                    break;
                }
            }

            if (rowMatches)
            {
                matches.Add(row);
            }
        }

        return matches;
    }

    private static IReadOnlyList<TabularRow> SortRows(
        IReadOnlyList<TabularRow> rows,
        IReadOnlyList<TabularColumn> columns,
        string? sortColumnKey,
        bool descending)
    {
        if (rows.Count <= 1 || string.IsNullOrWhiteSpace(sortColumnKey))
        {
            return rows;
        }

        int columnIndex = -1;
        for (int i = 0; i < columns.Count; i++)
        {
            if (string.Equals(columns[i].Key, sortColumnKey, StringComparison.Ordinal))
            {
                columnIndex = i;
                break;
            }
        }

        if (columnIndex < 0)
        {
            return rows;
        }

        TabularRow[] copy = [.. rows];
        Array.Sort(copy, (leftRow, rightRow) => CompareRows(leftRow, rightRow, columnIndex, descending));
        return copy;
    }

    private static int CompareRows(TabularRow leftRow, TabularRow rightRow, int columnIndex, bool descending)
    {
        TabularCell left = columnIndex < leftRow.Cells.Count ? leftRow.Cells[columnIndex] : TabularCell.Empty;
        TabularCell right = columnIndex < rightRow.Cells.Count ? rightRow.Cells[columnIndex] : TabularCell.Empty;

        bool leftNull = left.Kind == JsonValueCategory.Null;
        bool rightNull = right.Kind == JsonValueCategory.Null;

        if (leftNull && rightNull)
        {
            return leftRow.RowIndex.CompareTo(rightRow.RowIndex);
        }

        if (leftNull)
        {
            return 1;
        }

        if (rightNull)
        {
            return -1;
        }

        int rankCmp = GetSortCategoryRank(left.Kind).CompareTo(GetSortCategoryRank(right.Kind));
        if (rankCmp != 0)
        {
            return descending ? -rankCmp : rankCmp;
        }

        int cmp = left.Kind switch
        {
            JsonValueCategory.Boolean => Nullable.Compare(left.SortBool, right.SortBool),
            JsonValueCategory.Number => CompareNumberCells(left, right),
            _ => StringComparer.OrdinalIgnoreCase.Compare(left.DisplayValue, right.DisplayValue)
        };

        if (cmp != 0)
        {
            return descending ? -cmp : cmp;
        }

        return leftRow.RowIndex.CompareTo(rightRow.RowIndex);
    }

    private static int GetSortCategoryRank(JsonValueCategory category)
    {
        return category switch
        {
            JsonValueCategory.Boolean => 0,
            JsonValueCategory.Number => 1,
            JsonValueCategory.String => 2,
            JsonValueCategory.Array => 3,
            JsonValueCategory.Object => 4,
            _ => 5
        };
    }

    private static int CompareNumberCells(TabularCell left, TabularCell right)
    {
        double leftDouble = ToSortDouble(left);
        double rightDouble = ToSortDouble(right);

        int dblCmp = Comparer<double>.Default.Compare(leftDouble, rightDouble);
        if (dblCmp != 0)
        {
            return dblCmp;
        }

        if (left.SortNumber.HasValue && right.SortNumber.HasValue)
        {
            return decimal.Compare(left.SortNumber.Value, right.SortNumber.Value);
        }

        return 0;
    }

    private static double ToSortDouble(TabularCell cell)
    {
        if (cell.SortNumber.HasValue)
        {
            return (double)cell.SortNumber.Value;
        }

        return double.TryParse(
            cell.DisplayValue,
            NumberStyles.Float,
            CultureInfo.InvariantCulture,
            out double parsed)
            ? parsed
            : 0d;
    }

    private static bool TryParseJsonDocument(
        HttpResponseSnapshot snapshot,
        out JsonDocument? document,
        out string? errorMessage)
    {
        document = null;
        if (snapshot.Body.IsEmpty)
        {
            errorMessage = "Response body is empty.";
            return false;
        }

        try
        {
            if (IsUtf8OrUnspecified(snapshot.Charset))
            {
                ReadOnlyMemory<byte> utf8Body = StripUtf8Bom(snapshot.Body);
                if (utf8Body.IsEmpty)
                {
                    errorMessage = "Response body is empty.";
                    return false;
                }

                document = JsonDocument.Parse(utf8Body);
            }
            else
            {
                string decoded = snapshot.DecodeBodyAsText();
                if (decoded.Length > 0 && decoded[0] == '\uFEFF')
                {
                    decoded = decoded[1..];
                }

                if (decoded.Length == 0)
                {
                    errorMessage = "Response body is empty.";
                    return false;
                }

                document = JsonDocument.Parse(decoded);
            }

            errorMessage = null;
            return true;
        }
        catch (JsonException ex)
        {
            errorMessage = snapshot.BodyTruncated
                ? $"Response body was truncated at the capture limit and is not valid JSON: {ex.Message}"
                : $"Response body is not valid JSON: {ex.Message}";
            return false;
        }
    }

    private static ReadOnlyMemory<byte> StripUtf8Bom(ReadOnlyMemory<byte> body)
    {
        ReadOnlySpan<byte> span = body.Span;
        if (span.Length >= 3 && span[0] == 0xEF && span[1] == 0xBB && span[2] == 0xBF)
        {
            return body[3..];
        }

        return body;
    }

    [SuppressMessage("Globalization", "CA1308:Normalize strings to uppercase", Justification = "Charset names are compared cleanly against lowercase literals.")]
    private static bool IsUtf8OrUnspecified(string? charset)
    {
        if (string.IsNullOrWhiteSpace(charset))
        {
            return true;
        }

        string normalized = charset.Trim().Trim('"').ToLowerInvariant();
        return normalized is "utf-8" or "utf8";
    }

    private static string BuildPreview(string value)
    {
        if (value.Length <= MaxPreviewLength)
        {
            return value;
        }

        return string.Concat(value.AsSpan(0, MaxPreviewLength), "...");
    }

    private sealed record DefaultPathEntry(
        string ResponseId,
        string DefaultPath);

    private readonly record struct ProjectionCacheKey(
        string ResponseId,
        string SourcePath,
        int MaxFlattenDepth);

    private sealed record ProjectionCacheEntry(
        ProjectionCacheKey Key,
        TabularProjection Projection);
}

namespace Senda.Application.Contracts;

public sealed record InspectResponseParams(string ResponseId);

public sealed record TabularSourceCandidateDto(
    string Path,
    string Kind,
    int RowCount,
    int EstimatedColumns);

public sealed record InspectResponseResultDto(
    string ResponseId,
    bool IsValidJson,
    bool BodyTruncated,
    string? RootKind,
    string? ErrorMessage,
    string? DefaultTablePath,
    IReadOnlyList<TabularSourceCandidateDto> TableCandidates);

public sealed record QueryJsonPathParams(
    string ResponseId,
    string Expression,
    int MaxMatches = 200);

public sealed record JsonPathMatchDto(
    string NormalizedPath,
    string Kind,
    string DisplayValue,
    string RawJson);

public sealed record QueryJsonPathResultDto(
    string ResponseId,
    string Expression,
    bool IsSuccess,
    string? ErrorMessage,
    int? ErrorPosition,
    int TotalMatches,
    bool Truncated,
    IReadOnlyList<JsonPathMatchDto> Matches);

public sealed record ProjectTableParams(
    string ResponseId,
    string? SourcePath = null,
    int MaxFlattenDepth = 2,
    string? Search = null,
    string? SortColumnKey = null,
    string SortDirection = "asc",
    int Offset = 0,
    int Limit = 500);

public sealed record TabularColumnDto(
    string Key,
    string Label,
    string RelativeJsonPath,
    string DominantKind);

public sealed record TabularCellDto(
    string Kind,
    string DisplayValue,
    string? RawJson);

public sealed record TabularRowDto(
    int RowIndex,
    string RowJsonPath,
    IReadOnlyList<TabularCellDto> Cells);

public sealed record ProjectTableResultDto(
    string ResponseId,
    string SourcePath,
    int MaxFlattenDepth,
    int TotalRows,
    int FilteredRows,
    int Offset,
    int Limit,
    bool HasMore,
    bool TruncatedRows,
    bool TruncatedColumns,
    IReadOnlyList<TabularColumnDto> Columns,
    IReadOnlyList<TabularRowDto> Rows);

public sealed record ExtractToRuntimeParams(
    string ResponseId,
    string JsonPath,
    string VariableKey,
    bool IsSecret = false,
    int MatchIndex = 0);

public sealed record ExtractToRuntimeResultDto(
    string VariableKey,
    string ExtractedPath,
    string ValueKind,
    string ValuePreview,
    bool IsSecret);

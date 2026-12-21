using Senda.Core.Variables;

namespace Senda.Runner.Models;

public sealed record DataFileRow(
    int RowIndex,
    IReadOnlyDictionary<string, VariableValue> Variables);

public sealed record DataFileLoadResult(
    string FilePath,
    IReadOnlyList<string> Columns,
    IReadOnlyList<DataFileRow> Rows);

public sealed record DataFilePreview(
    string FilePath,
    int TotalRows,
    IReadOnlyList<string> Columns,
    IReadOnlyList<IReadOnlyDictionary<string, string>> SampleRows);

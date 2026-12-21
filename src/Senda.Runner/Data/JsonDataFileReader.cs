using System.Collections.ObjectModel;
using System.Text.Json;
using Senda.Core.Inspection;
using Senda.Core.Variables;
using Senda.Runner.Models;

namespace Senda.Runner.Data;

public interface IDataFileReader
{
    Task<DataFileLoadResult> LoadAsync(string filePath, CancellationToken cancellationToken = default);
    Task<DataFilePreview> PreviewAsync(string filePath, int maxPreviewRows = 50, CancellationToken cancellationToken = default);
}

public sealed class JsonDataFileReader : IDataFileReader
{
    public const long DefaultMaxFileSizeBytes = 20 * 1024 * 1024;
    public const int DefaultMaxRows = 50_000;
    public const int DefaultMaxFlattenDepth = 3;
    private const int MinPreviewRows = 1;
    private const int MaxAllowedPreviewRows = 200;
    private const int MaxPreviewValueLength = 200;

    private static readonly ReadOnlyMemory<byte> Utf8Bom = new byte[] { 0xEF, 0xBB, 0xBF };
    private static readonly JsonDocumentOptions ParseOptions = new()
    {
        CommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true
    };

    private readonly long _maxFileSizeBytes;
    private readonly int _maxRows;
    private readonly int _maxFlattenDepth;

    public JsonDataFileReader(
        long maxFileSizeBytes = DefaultMaxFileSizeBytes,
        int maxRows = DefaultMaxRows,
        int maxFlattenDepth = DefaultMaxFlattenDepth)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(maxFileSizeBytes, 1);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxRows, 1);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxFlattenDepth, 0);

        _maxFileSizeBytes = maxFileSizeBytes;
        _maxRows = maxRows;
        _maxFlattenDepth = maxFlattenDepth;
    }

    public async Task<DataFileLoadResult> LoadAsync(string filePath, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(filePath);

        string fullPath = Path.GetFullPath(filePath.Trim());
        var fileInfo = new FileInfo(fullPath);
        if (!fileInfo.Exists)
        {
            throw new FileNotFoundException($"Data file was not found: '{fullPath}'.", fullPath);
        }

        if (fileInfo.Length > _maxFileSizeBytes)
        {
            throw new InvalidDataException(
                $"Data file '{fullPath}' exceeds the maximum supported size of {_maxFileSizeBytes} bytes.");
        }

        byte[] rawBytes = await File.ReadAllBytesAsync(fullPath, cancellationToken).ConfigureAwait(false);
        ReadOnlyMemory<byte> utf8Payload = StripUtf8Bom(rawBytes);

        using JsonDocument document = JsonDocument.Parse(utf8Payload, ParseOptions);
        if (document.RootElement.ValueKind != JsonValueKind.Array)
        {
            throw new FormatException("Data file root element must be a JSON array of objects.");
        }

        int rowCount = document.RootElement.GetArrayLength();
        if (rowCount > _maxRows)
        {
            throw new InvalidDataException(
                $"Data file contains {rowCount} rows, exceeding the maximum supported limit of {_maxRows}.");
        }

        var columns = new List<string>();
        var columnSet = new HashSet<string>(StringComparer.Ordinal);
        var rows = new List<DataFileRow>(rowCount);

        int index = 0;
        foreach (JsonElement item in document.RootElement.EnumerateArray())
        {
            cancellationToken.ThrowIfCancellationRequested();

            if (item.ValueKind != JsonValueKind.Object)
            {
                throw new FormatException($"Row {index} must be a JSON object.");
            }

            var variables = new Dictionary<string, VariableValue>(StringComparer.Ordinal);

            // Insert top-level properties first so nested flattening never shadows explicit dotted keys.
            foreach (JsonProperty property in item.EnumerateObject())
            {
                string stringValue = JsonInspectionFormatting.ExtractRuntimeStringValue(property.Value);
                variables[property.Name] = new VariableValue(stringValue);
                TrackColumn(property.Name, columnSet, columns);
            }

            if (_maxFlattenDepth > 0)
            {
                foreach (JsonProperty property in item.EnumerateObject())
                {
                    if (property.Value.ValueKind == JsonValueKind.Object)
                    {
                        FlattenNestedObject(
                            property.Value,
                            property.Name,
                            depth: 1,
                            variables,
                            columnSet,
                            columns);
                    }
                }
            }

            rows.Add(new DataFileRow(index, new ReadOnlyDictionary<string, VariableValue>(variables)));
            index++;
        }

        return new DataFileLoadResult(fullPath, columns, rows);
    }

    public async Task<DataFilePreview> PreviewAsync(
        string filePath,
        int maxPreviewRows = 50,
        CancellationToken cancellationToken = default)
    {
        int clampedRows = Math.Clamp(maxPreviewRows, MinPreviewRows, MaxAllowedPreviewRows);
        DataFileLoadResult loaded = await LoadAsync(filePath, cancellationToken).ConfigureAwait(false);

        int sampleCount = Math.Min(clampedRows, loaded.Rows.Count);
        var sampleRows = new List<IReadOnlyDictionary<string, string>>(sampleCount);

        for (int i = 0; i < sampleCount; i++)
        {
            DataFileRow row = loaded.Rows[i];
            var previewRow = new Dictionary<string, string>(row.Variables.Count, StringComparer.Ordinal);
            foreach ((string key, VariableValue variable) in row.Variables)
            {
                previewRow[key] = Truncate(variable.Value, MaxPreviewValueLength);
            }

            sampleRows.Add(new ReadOnlyDictionary<string, string>(previewRow));
        }

        return new DataFilePreview(loaded.FilePath, loaded.Rows.Count, loaded.Columns, sampleRows);
    }

    private void FlattenNestedObject(
        JsonElement obj,
        string prefix,
        int depth,
        Dictionary<string, VariableValue> variables,
        HashSet<string> columnSet,
        List<string> columns)
    {
        if (depth > _maxFlattenDepth)
        {
            return;
        }

        foreach (JsonProperty property in obj.EnumerateObject())
        {
            string key = $"{prefix}.{property.Name}";
            string stringValue = JsonInspectionFormatting.ExtractRuntimeStringValue(property.Value);
            if (variables.TryAdd(key, new VariableValue(stringValue)))
            {
                TrackColumn(key, columnSet, columns);
            }

            if (property.Value.ValueKind == JsonValueKind.Object && depth < _maxFlattenDepth)
            {
                FlattenNestedObject(property.Value, key, depth + 1, variables, columnSet, columns);
            }
        }
    }

    private static void TrackColumn(string name, HashSet<string> columnSet, List<string> columns)
    {
        if (columnSet.Add(name))
        {
            columns.Add(name);
        }
    }

    private static ReadOnlyMemory<byte> StripUtf8Bom(byte[] bytes)
    {
        if (bytes.Length >= Utf8Bom.Length &&
            bytes.AsSpan(0, Utf8Bom.Length).SequenceEqual(Utf8Bom.Span))
        {
            return bytes.AsMemory(Utf8Bom.Length);
        }

        return bytes;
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

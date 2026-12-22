using System.Text;
using System.Text.Json;
using Senda.Application.Ipc;
using Senda.Application.State;

namespace Senda.Application.Services;

public static class ReportExportHelper
{
    public static readonly FileDialogFilter[] JsonFileFilters = [new("JSON Files", ["json"])];
    public static readonly FileDialogFilter[] CsvFileFilters = [new("CSV Files", ["csv"])];

    public static readonly JsonSerializerOptions IndentedJsonOptions =
        new(IpcJsonSerialization.Options) { WriteIndented = true };

    private static readonly Encoding Utf8NoBom = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);

    public static string NormalizeExportFormat(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return "json";
        }

        string trimmed = raw.Trim().ToLowerInvariant();
        if (trimmed is "json" or "csv")
        {
            return trimmed;
        }

        throw new ApplicationErrorException(
            IpcErrorCodes.InvalidParams,
            $"Unsupported export format '{raw}'. Supported formats: json, csv.");
    }

    public static string EscapeCsv(string? value)
    {
        if (string.IsNullOrEmpty(value))
        {
            return string.Empty;
        }

        bool needsQuoting = value.Contains(',', StringComparison.Ordinal) ||
            value.Contains('"', StringComparison.Ordinal) ||
            value.Contains('\n', StringComparison.Ordinal) ||
            value.Contains('\r', StringComparison.Ordinal);

        if (!needsQuoting)
        {
            return value;
        }

        return string.Concat("\"", value.Replace("\"", "\"\"", StringComparison.Ordinal), "\"");
    }

    public static async Task<string?> ResolveOutputPathAsync(
        INativeDialogService dialogService,
        string? requestedOutputPath,
        string format,
        string defaultFileName,
        string? workspaceRoot,
        string dialogTitle,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(dialogService);

        string? outputPath = string.IsNullOrWhiteSpace(requestedOutputPath) ? null : requestedOutputPath.Trim();
        if (outputPath is not null)
        {
            return outputPath;
        }

        FileDialogFilter[] filters = string.Equals(format, "csv", StringComparison.Ordinal)
            ? CsvFileFilters
            : JsonFileFilters;

        string defaultPath = !string.IsNullOrWhiteSpace(workspaceRoot)
            ? Path.Combine(workspaceRoot, defaultFileName)
            : defaultFileName;

        string? selected = await dialogService
            .SaveFileAsync(dialogTitle, defaultPath, filters, cancellationToken)
            .ConfigureAwait(false);

        return string.IsNullOrWhiteSpace(selected) ? null : selected;
    }

    public static async Task<string> WriteReportAsync(
        string outputPath,
        string content,
        CancellationToken cancellationToken)
    {
        string fullPath = Path.GetFullPath(outputPath);
        string? directory = Path.GetDirectoryName(fullPath);
        if (!string.IsNullOrWhiteSpace(directory))
        {
            Directory.CreateDirectory(directory);
        }

        await File.WriteAllTextAsync(fullPath, content, Utf8NoBom, cancellationToken)
            .ConfigureAwait(false);

        return fullPath;
    }
}

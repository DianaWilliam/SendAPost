using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Text;

namespace Senda.Desktop.Host;

public sealed class FileDiagnosticLogger
{
    private const int DefaultMaxLogFiles = 5;
    private const string LogFilePrefix = "senda-";
    private const string LogFileExtension = ".log";

    private readonly string _logsDirectory;
    private readonly int _maxLogFiles;
    private readonly Lock _writeLock = new();

    public FileDiagnosticLogger(string baseDirectory, int maxLogFiles = DefaultMaxLogFiles)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(baseDirectory);
        ArgumentOutOfRangeException.ThrowIfLessThan(maxLogFiles, 1);

        _logsDirectory = Path.Combine(baseDirectory, "logs");
        _maxLogFiles = maxLogFiles;
    }

    public string LogsDirectory => _logsDirectory;

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Diagnostic logging must never crash the host process if the disk is unavailable or read-only.")]
    public void Log(string level, string message, Exception? exception = null)
    {
        if (string.IsNullOrWhiteSpace(message) && exception is null)
        {
            return;
        }

        string safeLevel = string.IsNullOrWhiteSpace(level) ? "INFO" : level.Trim().ToUpperInvariant();
        DateTimeOffset now = DateTimeOffset.UtcNow;
        string fileName = string.Concat(
            LogFilePrefix,
            now.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            LogFileExtension);
        string logPath = Path.Combine(_logsDirectory, fileName);

        var lineBuilder = new StringBuilder();
        lineBuilder.Append('[');
        lineBuilder.Append(now.ToString("O", CultureInfo.InvariantCulture));
        lineBuilder.Append("] [");
        lineBuilder.Append(safeLevel);
        lineBuilder.Append("] ");
        if (!string.IsNullOrWhiteSpace(message))
        {
            lineBuilder.Append(message);
        }

        if (exception is not null)
        {
            if (!string.IsNullOrWhiteSpace(message))
            {
                lineBuilder.Append(" | ");
            }

            lineBuilder.Append(exception.GetType().FullName);
            lineBuilder.Append(": ");
            lineBuilder.Append(exception.Message);
            if (!string.IsNullOrWhiteSpace(exception.StackTrace))
            {
                lineBuilder.AppendLine();
                lineBuilder.Append(exception.StackTrace);
            }
        }

        lineBuilder.AppendLine();
        string formatted = lineBuilder.ToString();

        lock (_writeLock)
        {
            try
            {
                Directory.CreateDirectory(_logsDirectory);
                File.AppendAllText(logPath, formatted, Encoding.UTF8);
                RotateOldLogs();
            }
            catch
            {
                // Never throw from diagnostic logger.
            }
        }
    }

    public void LogError(string message, Exception? exception = null)
    {
        Log("ERROR", message, exception);
    }

    public void LogWarning(string message, Exception? exception = null)
    {
        Log("WARN", message, exception);
    }

    [SuppressMessage("Design", "CA1031:Do not catch general exception types", Justification = "Log rotation is best-effort and must not fail logging.")]
    private void RotateOldLogs()
    {
        try
        {
            if (!Directory.Exists(_logsDirectory))
            {
                return;
            }

            string[] files = Directory.GetFiles(_logsDirectory, $"{LogFilePrefix}*{LogFileExtension}");
            if (files.Length <= _maxLogFiles)
            {
                return;
            }

            Array.Sort(files, StringComparer.OrdinalIgnoreCase);
            int toDeleteCount = files.Length - _maxLogFiles;
            for (int i = 0; i < toDeleteCount; i++)
            {
                try
                {
                    File.Delete(files[i]);
                }
                catch
                {
                }
            }
        }
        catch
        {
        }
    }
}

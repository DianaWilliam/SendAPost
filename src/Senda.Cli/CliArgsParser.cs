namespace Senda.Cli;

public enum CliCommandKind
{
    Help,
    Version,
    Run,
    Load
}

public enum CliReportFormat
{
    Console,
    Json,
    JUnit,
    Markdown
}

public sealed record CliOptions
{
    public required CliCommandKind Command { get; init; }
    public string? WorkspacePath { get; init; }
    public string? EnvironmentName { get; init; }
    public string? Scenario { get; init; }
    public IReadOnlyList<string> Folders { get; init; } = [];
    public IReadOnlyList<string> Requests { get; init; } = [];
    public string? DataFilePath { get; init; }
    public int Iterations { get; init; } = 1;
    public int DelayMs { get; init; }
    public bool Bail { get; init; }
    public IReadOnlyDictionary<string, string> Variables { get; init; } = new Dictionary<string, string>(StringComparer.Ordinal);
    public CliReportFormat Format { get; init; } = CliReportFormat.Console;
    public string? OutputPath { get; init; }
    public bool NoColor { get; init; }
}

public static class CliArgsParser
{
    public static bool TryParse(string[] args, out CliOptions? options, out string? error)
    {
        options = null;
        error = null;

        if (args.Length == 0 || args[0] is "--help" or "-h" or "help")
        {
            options = new CliOptions { Command = CliCommandKind.Help };
            return true;
        }

        if (args[0] is "--version" or "-v" or "version")
        {
            options = new CliOptions { Command = CliCommandKind.Version };
            return true;
        }

        CliCommandKind command = args[0].ToLowerInvariant() switch
        {
            "run" => CliCommandKind.Run,
            "load" => CliCommandKind.Load,
            _ => CliCommandKind.Help
        };

        if (command == CliCommandKind.Help)
        {
            error = $"Unknown command '{args[0]}'. Expected 'run', 'load', '--help', or '--version'.";
            return false;
        }

        string? workspacePath = null;
        string? envName = null;
        string? scenario = null;
        var folders = new List<string>();
        var requests = new List<string>();
        string? dataFile = null;
        int iterations = 1;
        int delayMs = 0;
        bool bail = false;
        var vars = new Dictionary<string, string>(StringComparer.Ordinal);
        CliReportFormat format = CliReportFormat.Console;
        string? outputPath = null;
        bool noColor = false;

        for (int i = 1; i < args.Length; i++)
        {
            string arg = args[i];
            if (arg is "--help" or "-h")
            {
                options = new CliOptions { Command = CliCommandKind.Help };
                return true;
            }

            if (arg == "--bail")
            {
                bail = true;
                continue;
            }

            if (arg == "--no-color")
            {
                noColor = true;
                continue;
            }

            if (arg.StartsWith("--", StringComparison.Ordinal))
            {
                if (i + 1 >= args.Length)
                {
                    error = $"Option '{arg}' requires a value.";
                    return false;
                }

                string value = args[++i];
                switch (arg)
                {
                    case "--env":
                        envName = value;
                        break;
                    case "--scenario":
                        scenario = value;
                        break;
                    case "--folder":
                        folders.Add(value);
                        break;
                    case "--request":
                        requests.Add(value);
                        break;
                    case "--data":
                        dataFile = value;
                        break;
                    case "--iterations":
                        if (!int.TryParse(value, out iterations) || iterations < 1)
                        {
                            error = $"Invalid --iterations value '{value}'. Must be >= 1.";
                            return false;
                        }
                        break;
                    case "--delay-ms":
                        if (!int.TryParse(value, out delayMs) || delayMs < 0)
                        {
                            error = $"Invalid --delay-ms value '{value}'. Must be >= 0.";
                            return false;
                        }
                        break;
                    case "--var":
                        int eq = value.IndexOf('=');
                        if (eq <= 0)
                        {
                            error = $"Invalid --var value '{value}'. Expected key=value.";
                            return false;
                        }
                        vars[value[..eq]] = value[(eq + 1)..];
                        break;
                    case "--format":
                        if (!TryParseFormat(value, out format))
                        {
                            error = $"Invalid --format value '{value}'. Expected console, json, junit, or markdown.";
                            return false;
                        }
                        break;
                    case "--output":
                        outputPath = value;
                        break;
                    default:
                        error = $"Unknown option '{arg}'.";
                        return false;
                }
            }
            else if (workspacePath is null)
            {
                workspacePath = arg;
            }
            else
            {
                error = $"Unexpected positional argument '{arg}'.";
                return false;
            }
        }

        if (string.IsNullOrWhiteSpace(workspacePath))
        {
            error = $"Command '{args[0]}' requires <workspacePath>.";
            return false;
        }

        if (command == CliCommandKind.Load && string.IsNullOrWhiteSpace(scenario))
        {
            error = "Command 'load' requires --scenario <idOrNameOrPath>.";
            return false;
        }

        options = new CliOptions
        {
            Command = command,
            WorkspacePath = workspacePath,
            EnvironmentName = envName,
            Scenario = scenario,
            Folders = folders,
            Requests = requests,
            DataFilePath = dataFile,
            Iterations = iterations,
            DelayMs = delayMs,
            Bail = bail,
            Variables = vars,
            Format = format,
            OutputPath = outputPath,
            NoColor = noColor
        };
        return true;
    }

    private static bool TryParseFormat(string raw, out CliReportFormat format)
    {
        switch (raw.Trim().ToLowerInvariant())
        {
            case "console":
                format = CliReportFormat.Console;
                return true;
            case "json":
                format = CliReportFormat.Json;
                return true;
            case "junit":
                format = CliReportFormat.JUnit;
                return true;
            case "markdown":
            case "md":
                format = CliReportFormat.Markdown;
                return true;
            default:
                format = CliReportFormat.Console;
                return false;
        }
    }
}

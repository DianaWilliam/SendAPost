using Senda.Core.Domain;

namespace Senda.Core.Curl;

public enum CurlShellFormat
{
    Bash,
    PowerShell
}

public enum CurlExportMode
{
    Resolved,
    Template
}

public sealed record CurlImportResult(
    bool IsSuccess,
    RequestDefinition? Request,
    IReadOnlyList<string> Warnings,
    string? ErrorMessage);

public sealed record CurlExportOptions(
    CurlExportMode Mode = CurlExportMode.Resolved,
    CurlShellFormat Format = CurlShellFormat.Bash,
    bool RevealSecrets = false,
    AuthDefinition? EffectiveAuth = null);

public sealed record CurlExportResult(
    string Command,
    VariableResolutionReport ResolutionReport,
    IReadOnlyList<string> Warnings);

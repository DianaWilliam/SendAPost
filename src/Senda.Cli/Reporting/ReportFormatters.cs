using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Xml.Linq;
using Senda.Runner.Load;
using Senda.Runner.Models;

namespace Senda.Cli.Reporting;

public sealed record CliRunReport(
    string WorkspaceName,
    string? EnvironmentName,
    RunnerSummary Summary,
    IReadOnlyList<StepExecutionOutcome> Outcomes);

public sealed record CliLoadReport(
    string WorkspaceName,
    string ScenarioName,
    string? EnvironmentName,
    LoadTestSummary Summary);

public static class ReportFormatters
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    public static string FormatRun(CliRunReport report, CliReportFormat format) => format switch
    {
        CliReportFormat.Json => JsonSerializer.Serialize(report, JsonOptions),
        CliReportFormat.JUnit => FormatRunJUnit(report),
        CliReportFormat.Markdown => FormatRunMarkdown(report),
        _ => FormatRunConsole(report)
    };

    public static string FormatLoad(CliLoadReport report, CliReportFormat format) => format switch
    {
        CliReportFormat.Json => JsonSerializer.Serialize(report, JsonOptions),
        CliReportFormat.JUnit => FormatLoadJUnit(report),
        CliReportFormat.Markdown => FormatLoadMarkdown(report),
        _ => FormatLoadConsole(report)
    };

    public static string FormatRunConsole(CliRunReport report)
    {
        RunnerSummary s = report.Summary;
        var sb = new StringBuilder();
        sb.AppendLine(CultureInfo.InvariantCulture, $"Senda Run — {report.WorkspaceName}{(report.EnvironmentName is null ? "" : $" [{report.EnvironmentName}]")}");
        sb.AppendLine(CultureInfo.InvariantCulture, $"Steps: {s.PassedSteps}/{s.TotalSteps} passed, {s.FailedSteps} failed, {s.SkippedSteps} skipped");
        sb.AppendLine(CultureInfo.InvariantCulture, $"Assertions: {s.PassedAssertions}/{s.TotalAssertions} passed, {s.FailedAssertions} failed");
        sb.AppendLine(CultureInfo.InvariantCulture, $"Duration: {s.TotalDurationMs:0.##} ms");

        foreach (StepExecutionOutcome outcome in report.Outcomes)
        {
            string tag = outcome.Status == StepStatus.Passed ? "PASS" : "FAIL";
            string status = outcome.StatusCode?.ToString(CultureInfo.InvariantCulture) ?? "ERR";
            sb.AppendLine(CultureInfo.InvariantCulture, $"  [{tag}] {outcome.Method} {outcome.RequestName} ({status}, {outcome.TotalDurationMs:0.#} ms)");
            if (!string.IsNullOrWhiteSpace(outcome.ErrorMessage))
            {
                sb.AppendLine(CultureInfo.InvariantCulture, $"         Error: {outcome.ErrorMessage}");
            }
        }

        return sb.ToString();
    }

    public static string FormatLoadConsole(CliLoadReport report)
    {
        LoadTestSummary s = report.Summary;
        var sb = new StringBuilder();
        sb.AppendLine(CultureInfo.InvariantCulture, $"Senda Load — {report.ScenarioName} ({report.WorkspaceName})");
        sb.AppendLine(CultureInfo.InvariantCulture, $"Requests: {s.TotalRequests} total, {s.FailedRequests} failed ({s.ErrorRatePct:0.##}% error rate)");
        sb.AppendLine(CultureInfo.InvariantCulture, $"Throughput: {s.AvgRps:0.##} req/s (peak {s.PeakRps:0.##}) | p50={s.P50Ms:0.##}ms p95={s.P95Ms:0.##}ms p99={s.P99Ms:0.##}ms");
        foreach (LoadThresholdResult t in s.Thresholds)
        {
            string tag = t.Passed ? "PASS" : "FAIL";
            sb.AppendLine(CultureInfo.InvariantCulture, $"  [{tag}] {t.Label}: actual={t.ActualValue:0.##} vs {t.Operator} {t.Threshold:0.##}");
        }

        return sb.ToString();
    }

    private static string FormatRunJUnit(CliRunReport report)
    {
        var suite = new XElement(
            "testsuite",
            new XAttribute("name", report.WorkspaceName),
            new XAttribute("tests", report.Outcomes.Count),
            new XAttribute("failures", report.Outcomes.Count(o => o.Status != StepStatus.Passed)),
            new XAttribute("time", (report.Summary.TotalDurationMs / 1000.0).ToString("0.###", CultureInfo.InvariantCulture)));

        foreach (StepExecutionOutcome outcome in report.Outcomes)
        {
            var testCase = new XElement(
                "testcase",
                new XAttribute("classname", report.EnvironmentName ?? "default"),
                new XAttribute("name", $"{outcome.Method} {outcome.RequestName} [iter {outcome.IterationIndex + 1}]"),
                new XAttribute("time", (outcome.TotalDurationMs / 1000.0).ToString("0.###", CultureInfo.InvariantCulture)));

            if (outcome.Status != StepStatus.Passed)
            {
                string message = outcome.ErrorMessage
                    ?? string.Join("; ", outcome.Assertions.Where(a => !a.Passed).Select(a => a.Label))
                    ?? $"HTTP {outcome.StatusCode}";
                testCase.Add(new XElement("failure", new XAttribute("message", message), message));
            }

            suite.Add(testCase);
        }

        var doc = new XDocument(new XDeclaration("1.0", "utf-8", null), new XElement("testsuites", suite));
        return doc.ToString();
    }

    private static string FormatLoadJUnit(CliLoadReport report)
    {
        LoadTestSummary s = report.Summary;
        int failures = s.Thresholds.Count(t => !t.Passed);
        var suite = new XElement(
            "testsuite",
            new XAttribute("name", report.ScenarioName),
            new XAttribute("tests", s.Thresholds.Count),
            new XAttribute("failures", failures),
            new XAttribute("time", (s.TotalDurationMs / 1000.0).ToString("0.###", CultureInfo.InvariantCulture)));

        foreach (LoadThresholdResult t in s.Thresholds)
        {
            var testCase = new XElement(
                "testcase",
                new XAttribute("classname", report.WorkspaceName),
                new XAttribute("name", t.Label));

            if (!t.Passed)
            {
                string msg = $"Threshold failed: actual {t.ActualValue:0.##} did not satisfy {t.Operator} {t.Threshold:0.##}";
                testCase.Add(new XElement("failure", new XAttribute("message", msg), msg));
            }

            suite.Add(testCase);
        }

        var doc = new XDocument(new XDeclaration("1.0", "utf-8", null), new XElement("testsuites", suite));
        return doc.ToString();
    }

    private static string FormatRunMarkdown(CliRunReport report)
    {
        RunnerSummary s = report.Summary;
        var sb = new StringBuilder();
        sb.AppendLine(CultureInfo.InvariantCulture, $"## Senda Run Report — {report.WorkspaceName}");
        sb.AppendLine();
        sb.AppendLine(CultureInfo.InvariantCulture, $"| Metric | Value |");
        sb.AppendLine("| --- | --- |");
        sb.AppendLine(CultureInfo.InvariantCulture, $"| Passed Steps | {s.PassedSteps}/{s.TotalSteps} |");
        sb.AppendLine(CultureInfo.InvariantCulture, $"| Failed Steps | {s.FailedSteps} |");
        sb.AppendLine(CultureInfo.InvariantCulture, $"| Assertions | {s.PassedAssertions}/{s.TotalAssertions} |");
        sb.AppendLine(CultureInfo.InvariantCulture, $"| Duration | {s.TotalDurationMs:0.##} ms |");
        sb.AppendLine();
        sb.AppendLine("| Status | Method | Request | HTTP | Time (ms) |");
        sb.AppendLine("| --- | --- | --- | --- | --- |");
        foreach (StepExecutionOutcome o in report.Outcomes)
        {
            string icon = o.Status == StepStatus.Passed ? "PASS" : "FAIL";
            string code = o.StatusCode?.ToString(CultureInfo.InvariantCulture) ?? "ERR";
            sb.AppendLine(CultureInfo.InvariantCulture, $"| {icon} | `{o.Method}` | {o.RequestName} | {code} | {o.TotalDurationMs:0.#} |");
        }

        return sb.ToString();
    }

    private static string FormatLoadMarkdown(CliLoadReport report)
    {
        LoadTestSummary s = report.Summary;
        var sb = new StringBuilder();
        sb.AppendLine(CultureInfo.InvariantCulture, $"## Senda Load Report — {report.ScenarioName}");
        sb.AppendLine();
        sb.AppendLine("| Metric | Value |");
        sb.AppendLine("| --- | --- |");
        sb.AppendLine(CultureInfo.InvariantCulture, $"| Total Requests | {s.TotalRequests} |");
        sb.AppendLine(CultureInfo.InvariantCulture, $"| Error Rate | {s.ErrorRatePct:0.##}% |");
        sb.AppendLine(CultureInfo.InvariantCulture, $"| Avg RPS | {s.AvgRps:0.##} |");
        sb.AppendLine(CultureInfo.InvariantCulture, $"| p50 / p95 / p99 (ms) | {s.P50Ms:0.##} / {s.P95Ms:0.##} / {s.P99Ms:0.##} |");
        if (s.Thresholds.Count > 0)
        {
            sb.AppendLine();
            sb.AppendLine("| Threshold | Actual | Target | Status |");
            sb.AppendLine("| --- | --- | --- | --- |");
            foreach (LoadThresholdResult t in s.Thresholds)
            {
                sb.AppendLine(CultureInfo.InvariantCulture, $"| {t.Label} | {t.ActualValue:0.##} | {t.Operator} {t.Threshold:0.##} | {(t.Passed ? "PASS" : "FAIL")} |");
            }
        }

        return sb.ToString();
    }
}

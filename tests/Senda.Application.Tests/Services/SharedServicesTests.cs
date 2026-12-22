using Senda.Application.Contracts;
using Senda.Application.Ipc;
using Senda.Application.Services;
using Senda.Core.Domain;
using Senda.Persistence.Repositories;
using Senda.Runner.Models;

namespace Senda.Application.Tests.Services;

public sealed class SharedServicesTests
{
    [Fact]
    public void WorkspaceMultipartPathResolver_ShouldResolveRelativeFileFieldsAndLeaveOthersUntouched()
    {
        using var temp = new TempDirectory();
        string fullFilePath = Path.Combine(temp.FullPath, "uploads", "sample.txt");
        Directory.CreateDirectory(Path.GetDirectoryName(fullFilePath)!);
        File.WriteAllText(fullFilePath, "hello");

        string absolutePath = Path.GetFullPath(Path.Combine(temp.FullPath, "other.bin"));

        var request = new ResolvedHttpRequest
        {
            Method = "POST",
            Url = new Uri("https://example.test/upload"),
            Headers = [],
            Body = new MultipartFormDataBody(
            [
                new MultipartTextField("note", "hi"),
                new MultipartFileField("relative", "uploads/sample.txt"),
                new MultipartFileField("absolute", absolutePath)
            ])
        };

        ResolvedHttpRequest resolved = WorkspaceMultipartPathResolver.Resolve(request, temp.FullPath);

        var body = Assert.IsType<MultipartFormDataBody>(resolved.Body);
        Assert.Equal("hi", Assert.IsType<MultipartTextField>(body.Fields[0]).Value);
        Assert.Equal(Path.GetFullPath(fullFilePath), Assert.IsType<MultipartFileField>(body.Fields[1]).FilePath);
        Assert.Equal(absolutePath, Assert.IsType<MultipartFileField>(body.Fields[2]).FilePath);
    }

    [Fact]
    public void WorkspaceMultipartPathResolver_ShouldReturnSameInstanceForNonMultipartBody()
    {
        var request = new ResolvedHttpRequest
        {
            Method = "GET",
            Url = new Uri("https://example.test"),
            Headers = [],
            Body = new NoneBody()
        };

        ResolvedHttpRequest resolved = WorkspaceMultipartPathResolver.Resolve(request, Path.GetTempPath());
        Assert.Same(request, resolved);
    }

    [Fact]
    public void RunnerStepRuleParser_ShouldParseValidRulesAndRejectInvalidOrNullEntries()
    {
        AssertionRule[] assertions = RunnerStepRuleParser.ParseAssertions(
        [
            new RunnerAssertionRuleDto { Kind = "statusCodeEquals", ExpectedInt = 200, Name = "ok" }
        ], 0);
        Assert.Single(assertions);
        Assert.Equal(AssertionKind.StatusCodeEquals, assertions[0].Kind);
        Assert.Equal(200, assertions[0].ExpectedInt);

        var badAssertion = Assert.Throws<ApplicationErrorException>(() =>
            RunnerStepRuleParser.ParseAssertions([new RunnerAssertionRuleDto { Kind = "unknownKind" }], 1));
        Assert.Equal(IpcErrorCodes.InvalidParams, badAssertion.Code);

        var nullAssertion = Assert.Throws<ApplicationErrorException>(() =>
            RunnerStepRuleParser.ParseAssertions([null!], 2));
        Assert.Equal(IpcErrorCodes.InvalidParams, nullAssertion.Code);

        ExtractionRule[] extractions = RunnerStepRuleParser.ParseExtractions(
        [
            new RunnerExtractionRuleDto(" $.token ", " authToken ", IsSecret: true)
        ], 0);
        Assert.Single(extractions);
        Assert.Equal("$.token", extractions[0].JsonPath);
        Assert.Equal("authToken", extractions[0].VariableKey);
        Assert.True(extractions[0].IsSecret);

        var badExtraction = Assert.Throws<ApplicationErrorException>(() =>
            RunnerStepRuleParser.ParseExtractions([new RunnerExtractionRuleDto("", "k")], 0));
        Assert.Equal(IpcErrorCodes.InvalidParams, badExtraction.Code);

        Assert.Equal("completed", RunnerStepRuleParser.ToStatusName(RunStatus.Completed));
        Assert.Equal("canceled", RunnerStepRuleParser.ToStatusName(RunStatus.Canceled));
        Assert.Equal("failed", RunnerStepRuleParser.ToStatusName(RunStatus.Failed));
    }

    [Fact]
    public void RunnerStepRuleParser_FindRequestOrThrow_ShouldHandleMissingAndFound()
    {
        var req = new RequestDefinition
        {
            Id = "req-1",
            Name = "Health",
            Method = "GET",
            UrlTemplate = "https://example.test/health"
        };
        var workspace = new WorkspaceSnapshot
        {
            RootPath = Path.GetTempPath(),
            Config = new WorkspaceConfig { Id = "ws", Name = "Test" },
            Requests = [new PersistedItem<RequestDefinition>("collections/health.request.json", req)],
            Environments = [],
            Folders = []
        };

        Assert.Same(req, RunnerStepRuleParser.FindRequestOrThrow(workspace, "req-1"));
        Assert.Equal(IpcErrorCodes.InvalidParams, Assert.Throws<ApplicationErrorException>(() =>
            RunnerStepRuleParser.FindRequestOrThrow(workspace, " ")).Code);
        Assert.Equal(IpcErrorCodes.NotFound, Assert.Throws<ApplicationErrorException>(() =>
            RunnerStepRuleParser.FindRequestOrThrow(workspace, "missing")).Code);
    }

    [Fact]
    public void ReportExportHelper_ShouldNormalizeFormatAndEscapeCsv()
    {
        Assert.Equal("json", ReportExportHelper.NormalizeExportFormat(null));
        Assert.Equal("json", ReportExportHelper.NormalizeExportFormat("  JSON "));
        Assert.Equal("csv", ReportExportHelper.NormalizeExportFormat("CSV"));
        Assert.Equal(IpcErrorCodes.InvalidParams, Assert.Throws<ApplicationErrorException>(() =>
            ReportExportHelper.NormalizeExportFormat("xml")).Code);

        Assert.Equal(string.Empty, ReportExportHelper.EscapeCsv(null));
        Assert.Equal("plain", ReportExportHelper.EscapeCsv("plain"));
        Assert.Equal("\"a,b\"", ReportExportHelper.EscapeCsv("a,b"));
        Assert.Equal("\"say \"\"hi\"\"\"", ReportExportHelper.EscapeCsv("say \"hi\""));
        Assert.Equal("\"line1\nline2\"", ReportExportHelper.EscapeCsv("line1\nline2"));
    }

    [Fact]
    public void BoundedRunStore_ShouldEvictOldestCompletedRunsWhilePreservingActiveRun()
    {
        var store = new BoundedRunStore<string>(maxRetainedRuns: 2);

        store.Add("r1", "one", activeRunId: "r1");
        store.Add("r2", "two", activeRunId: "r1");
        store.Add("r3", "three", activeRunId: "r1");

        // r1 ainda está ativo, então r2 (mais antigo concluído) deve ser removido
        Assert.True(store.TryGet("r1", out string? v1));
        Assert.Equal("one", v1);
        Assert.False(store.TryGet("r2", out _));
        Assert.True(store.TryGet("r3", out string? v3));
        Assert.Equal("three", v3);
        Assert.Equal(2, store.Count);

        // Quando r4 chega sem r1 ativo, r1 é removido primeiro (FIFO)
        store.Add("r4", "four", activeRunId: null);
        Assert.False(store.TryGet("r1", out _));
        Assert.True(store.TryGet("r3", out _));
        Assert.True(store.TryGet("r4", out _));
    }
}

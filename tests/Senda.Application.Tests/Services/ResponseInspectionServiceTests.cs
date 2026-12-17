using System.Text;
using Senda.Application.Caching;
using Senda.Application.Contracts;
using Senda.Application.Execution;
using Senda.Application.Ipc;
using Senda.Application.Services;
using Senda.Application.State;
using Senda.Core.Domain;
using Senda.Core.Inspection;
using Senda.Persistence.Repositories;

namespace Senda.Application.Tests.Services;

public sealed class ResponseInspectionServiceTests
{
    [Fact]
    public void Inspect_ShouldHandleValidJsonNonJsonTruncatedMissingAndNonUtf8Responses()
    {
        using var appDir = new TempDirectory();
        using TestHost host = CreateHost(appDir.FullPath);

        string jsonId = host.ResponseStore.Store(CreateSnapshot(
            """{"data":[{"id":1,"name":"Senda"}]}""",
            charset: "utf-8"));

        InspectResponseResultDto jsonInspect = host.Service.Inspect(new InspectResponseParams(jsonId));
        Assert.True(jsonInspect.IsValidJson);
        Assert.False(jsonInspect.BodyTruncated);
        Assert.Equal("object", jsonInspect.RootKind);
        Assert.Equal("$.data", jsonInspect.DefaultTablePath);
        Assert.NotEmpty(jsonInspect.TableCandidates);

        string plainId = host.ResponseStore.Store(CreateSnapshot("hello plain text", charset: "utf-8"));
        InspectResponseResultDto plainInspect = host.Service.Inspect(new InspectResponseParams(plainId));
        Assert.False(plainInspect.IsValidJson);
        Assert.False(string.IsNullOrWhiteSpace(plainInspect.ErrorMessage));
        Assert.Null(plainInspect.DefaultTablePath);
        Assert.Empty(plainInspect.TableCandidates);

        string truncatedId = host.ResponseStore.Store(CreateSnapshot("{\"data\":[1,2", bodyTruncated: true));
        InspectResponseResultDto truncatedInspect = host.Service.Inspect(new InspectResponseParams(truncatedId));
        Assert.False(truncatedInspect.IsValidJson);
        Assert.True(truncatedInspect.BodyTruncated);
        Assert.Contains("truncated", truncatedInspect.ErrorMessage, StringComparison.OrdinalIgnoreCase);

        byte[] latin1Bytes = Encoding.Latin1.GetBytes("""{"city":"São Paulo"}""");
        string latin1Id = host.ResponseStore.Store(CreateSnapshotBytes(latin1Bytes, charset: "iso-8859-1"));
        InspectResponseResultDto latin1Inspect = host.Service.Inspect(new InspectResponseParams(latin1Id));
        Assert.True(latin1Inspect.IsValidJson);
        QueryJsonPathResultDto latin1Query = host.Service.QueryJsonPath(new QueryJsonPathParams(latin1Id, "$.city"));
        Assert.True(latin1Query.IsSuccess);
        Assert.Equal("São Paulo", latin1Query.Matches[0].DisplayValue);

        ApplicationErrorException notFound = Assert.Throws<ApplicationErrorException>(
            () => host.Service.Inspect(new InspectResponseParams("missing-id")));
        Assert.Equal(IpcErrorCodes.NotFound, notFound.Code);
    }

    [Fact]
    public void QueryJsonPath_ShouldHandleValidSyntaxInvalidSyntaxAndNonJson()
    {
        using var appDir = new TempDirectory();
        using TestHost host = CreateHost(appDir.FullPath);

        string jsonId = host.ResponseStore.Store(CreateSnapshot("""{"items":[{"id":1},{"id":2}]}"""));

        QueryJsonPathResultDto valid = host.Service.QueryJsonPath(new QueryJsonPathParams(jsonId, "$.items[*].id"));
        Assert.True(valid.IsSuccess);
        Assert.Equal(2, valid.TotalMatches);
        Assert.Equal(["1", "2"], valid.Matches.Select(m => m.DisplayValue));

        QueryJsonPathResultDto badSyntax = host.Service.QueryJsonPath(new QueryJsonPathParams(jsonId, "$.items["));
        Assert.False(badSyntax.IsSuccess);
        Assert.NotNull(badSyntax.ErrorPosition);

        string textId = host.ResponseStore.Store(CreateSnapshot("not-json"));
        QueryJsonPathResultDto nonJson = host.Service.QueryJsonPath(new QueryJsonPathParams(textId, "$"));
        Assert.False(nonJson.IsSuccess);
        Assert.False(string.IsNullOrWhiteSpace(nonJson.ErrorMessage));
    }

    [Fact]
    public void ProjectTable_ShouldFilterSortWithNullsLastPaginateAndRespectStoreEviction()
    {
        using var appDir = new TempDirectory();
        using TestHost host = CreateHost(appDir.FullPath);

        string jsonId = host.ResponseStore.Store(CreateSnapshot("""
        {
          "items": [
            { "id": 10, "name": "Charlie", "score": 10 },
            { "id": 2, "name": "Alice", "score": 2 },
            { "id": 3, "name": "Bob", "score": null },
            { "id": 4, "name": "Alicia", "score": 25 }
          ]
        }
        """));

        ProjectTableResultDto ascSort = host.Service.ProjectTable(new ProjectTableParams(
            jsonId,
            SortColumnKey: ".score",
            SortDirection: "asc"));

        Assert.Equal(4, ascSort.TotalRows);
        Assert.Equal(["2", "10", "25", "null"], ascSort.Rows.Select(r => r.Cells[2].DisplayValue));

        ProjectTableResultDto descSort = host.Service.ProjectTable(new ProjectTableParams(
            jsonId,
            SortColumnKey: ".score",
            SortDirection: "desc"));

        Assert.Equal(["25", "10", "2", "null"], descSort.Rows.Select(r => r.Cells[2].DisplayValue));

        ProjectTableResultDto filteredPaged = host.Service.ProjectTable(new ProjectTableParams(
            jsonId,
            Search: "ali",
            SortColumnKey: ".id",
            SortDirection: "asc",
            Offset: 0,
            Limit: 1));

        Assert.Equal(4, filteredPaged.TotalRows);
        Assert.Equal(2, filteredPaged.FilteredRows);
        Assert.True(filteredPaged.HasMore);
        Assert.Single(filteredPaged.Rows);
        Assert.Equal("Alice", filteredPaged.Rows[0].Cells[1].DisplayValue);

        ProjectTableResultDto secondPage = host.Service.ProjectTable(new ProjectTableParams(
            jsonId,
            Search: "ali",
            SortColumnKey: ".id",
            SortDirection: "asc",
            Offset: 1,
            Limit: 1));

        Assert.False(secondPage.HasMore);
        Assert.Single(secondPage.Rows);
        Assert.Equal("Alicia", secondPage.Rows[0].Cells[1].DisplayValue);

        Assert.True(host.ResponseStore.Remove(jsonId));
        ApplicationErrorException evicted = Assert.Throws<ApplicationErrorException>(
            () => host.Service.ProjectTable(new ProjectTableParams(jsonId)));
        Assert.Equal(IpcErrorCodes.NotFound, evicted.Code);
    }

    [Fact]
    public void ProjectTable_ShouldSortHeterogeneousColumnTransitivelyWithNullsLast()
    {
        using var appDir = new TempDirectory();
        using TestHost host = CreateHost(appDir.FullPath);

        string jsonId = host.ResponseStore.Store(CreateSnapshot("""
        [
          { "val": "10a" },
          { "val": 10 },
          { "val": null },
          { "val": true },
          { "val": 2 },
          { "val": "2" },
          { "val": { "nested": 1 } },
          { "val": [1, 2] },
          { "val": false }
        ]
        """));

        ProjectTableResultDto asc = host.Service.ProjectTable(new ProjectTableParams(
            jsonId,
            MaxFlattenDepth: 0,
            SortColumnKey: ".val",
            SortDirection: "asc"));

        Assert.Equal(
            ["false", "true", "2", "10", "10a", "2", "[2 items]", "{1 key}", "null"],
            asc.Rows.Select(r => r.Cells[0].DisplayValue));

        ProjectTableResultDto desc = host.Service.ProjectTable(new ProjectTableParams(
            jsonId,
            MaxFlattenDepth: 0,
            SortColumnKey: ".val",
            SortDirection: "desc"));

        Assert.Equal(
            ["{1 key}", "[2 items]", "2", "10a", "10", "2", "true", "false", "null"],
            desc.Rows.Select(r => r.Cells[0].DisplayValue));
    }

    [Fact]
    public void InspectAndQuery_ShouldStripUtf8BomAndTruncateLargeRawJsonPreviews()
    {
        using var appDir = new TempDirectory();
        using TestHost host = CreateHost(appDir.FullPath);

        string longValue = new('x', JsonInspectionFormatting.DefaultMaxRawJsonPreviewLength + 500);
        string bomPayload = $"{{\"large\":\"{longValue}\",\"nested\":{{\"payload\":\"{longValue}\"}}}}";
        byte[] bomBytes = [0xEF, 0xBB, 0xBF, .. Encoding.UTF8.GetBytes(bomPayload)];

        string bomId = host.ResponseStore.Store(CreateSnapshotBytes(bomBytes, charset: "utf-8"));

        InspectResponseResultDto inspect = host.Service.Inspect(new InspectResponseParams(bomId));
        Assert.True(inspect.IsValidJson);

        QueryJsonPathResultDto rootQuery = host.Service.QueryJsonPath(new QueryJsonPathParams(bomId, "$"));
        Assert.True(rootQuery.IsSuccess);
        Assert.EndsWith("... [truncated]", rootQuery.Matches[0].RawJson, StringComparison.Ordinal);
        Assert.True(rootQuery.Matches[0].RawJson.Length < bomPayload.Length);

        ProjectTableResultDto table = host.Service.ProjectTable(new ProjectTableParams(
            bomId,
            MaxFlattenDepth: 0));
        string? cellRaw = table.Rows[0].Cells[1].RawJson;
        Assert.NotNull(cellRaw);
        Assert.EndsWith("... [truncated]", cellRaw, StringComparison.Ordinal);

        ExtractToRuntimeResultDto extracted = host.Service.ExtractToRuntime(new ExtractToRuntimeParams(
            bomId,
            "$.large",
            "fullLarge"));
        Assert.Equal(longValue, host.Session.RuntimeVariables["fullLarge"].Value);
        Assert.EndsWith("...", extracted.ValuePreview, StringComparison.Ordinal);

        host.ResponseStore.Clear();
        ApplicationErrorException cleared = Assert.Throws<ApplicationErrorException>(
            () => host.Service.Inspect(new InspectResponseParams(bomId)));
        Assert.Equal(IpcErrorCodes.NotFound, cleared.Code);
    }

    [Fact]
    public void ExtractToRuntime_ShouldExtractExactValuesMaskSecretsAndValidateMatchIndex()
    {
        using var appDir = new TempDirectory();
        using TestHost host = CreateHost(appDir.FullPath);

        string jsonId = host.ResponseStore.Store(CreateSnapshot("""
        {
          "token": "abc123",
          "bigId": 9007199254740993,
          "meta": { "region": "sa-east-1" },
          "users": ["u1", "u2"]
        }
        """));

        ExtractToRuntimeResultDto tokenRes = host.Service.ExtractToRuntime(new ExtractToRuntimeParams(
            jsonId,
            "$.token",
            "authToken",
            IsSecret: true));

        Assert.Equal("authToken", tokenRes.VariableKey);
        Assert.Equal("$.token", tokenRes.ExtractedPath);
        Assert.Equal("string", tokenRes.ValueKind);
        Assert.Equal("***", tokenRes.ValuePreview);
        Assert.True(tokenRes.IsSecret);
        Assert.Equal("abc123", host.Session.RuntimeVariables["authToken"].Value);
        Assert.True(host.Session.RuntimeVariables["authToken"].IsSecret);

        ExtractToRuntimeResultDto bigIdRes = host.Service.ExtractToRuntime(new ExtractToRuntimeParams(
            jsonId,
            "$.bigId",
            "lastId"));

        Assert.Equal("9007199254740993", bigIdRes.ValuePreview);
        Assert.Equal("9007199254740993", host.Session.RuntimeVariables["lastId"].Value);

        ExtractToRuntimeResultDto metaRes = host.Service.ExtractToRuntime(new ExtractToRuntimeParams(
            jsonId,
            "$.meta",
            "metaJson"));

        Assert.Equal("object", metaRes.ValueKind);
        Assert.Equal("""{ "region": "sa-east-1" }""", host.Session.RuntimeVariables["metaJson"].Value);

        ExtractToRuntimeResultDto secondUser = host.Service.ExtractToRuntime(new ExtractToRuntimeParams(
            jsonId,
            "$.users[*]",
            "secondUser",
            MatchIndex: 1));

        Assert.Equal("$.users[1]", secondUser.ExtractedPath);
        Assert.Equal("u2", host.Session.RuntimeVariables["secondUser"].Value);

        ApplicationErrorException outOfRange = Assert.Throws<ApplicationErrorException>(
            () => host.Service.ExtractToRuntime(new ExtractToRuntimeParams(
                jsonId,
                "$.users[*]",
                "missing",
                MatchIndex: 5)));
        Assert.Equal(IpcErrorCodes.NotFound, outOfRange.Code);
    }

    private static TestHost CreateHost(string appDir)
    {
        var repository = new WorkspaceRepository();
        var globalStore = new GlobalConfigStore(baseDirectory: appDir);
        var watcherFactory = new FakeWorkspaceWatcherFactory();
        var responseStore = new InMemoryResponseStore();
        var tracker = new ExecutionTracker();
        var session = new WorkspaceSession(repository, globalStore, watcherFactory, responseStore, tracker);
        var evaluator = new JsonPathEvaluator();
        var projector = new TabularProjector(evaluator);
        var service = new ResponseInspectionService(responseStore, session, evaluator, projector);

        return new TestHost(repository, globalStore, tracker, session, responseStore, service);
    }

    private static HttpResponseSnapshot CreateSnapshot(
        string body,
        string? charset = "utf-8",
        bool bodyTruncated = false)
    {
        return CreateSnapshotBytes(Encoding.UTF8.GetBytes(body), charset, bodyTruncated);
    }

    private static HttpResponseSnapshot CreateSnapshotBytes(
        byte[] bytes,
        string? charset = "utf-8",
        bool bodyTruncated = false)
    {
        return new HttpResponseSnapshot
        {
            StatusCode = 200,
            ReasonPhrase = "OK",
            HttpVersion = new Version(1, 1),
            Body = bytes,
            ContentType = "application/json",
            MediaType = "application/json",
            Charset = charset,
            BodyTruncated = bodyTruncated,
            Metrics = new ResponseMetrics(
                DateTimeOffset.UtcNow,
                TimeSpan.FromMilliseconds(10),
                TimeSpan.FromMilliseconds(20),
                bytes.Length,
                50)
        };
    }

    private sealed class TestHost(
        WorkspaceRepository repository,
        GlobalConfigStore globalStore,
        ExecutionTracker tracker,
        WorkspaceSession session,
        InMemoryResponseStore responseStore,
        ResponseInspectionService service) : IDisposable
    {
        public WorkspaceSession Session { get; } = session;
        public InMemoryResponseStore ResponseStore { get; } = responseStore;
        public ResponseInspectionService Service { get; } = service;

        public void Dispose()
        {
            Service.Dispose();
            Session.Dispose();
            tracker.Dispose();
            globalStore.Dispose();
            repository.Dispose();
        }
    }
}

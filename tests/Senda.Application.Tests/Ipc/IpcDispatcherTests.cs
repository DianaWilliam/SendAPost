using System.Net;
using System.Text;
using System.Text.Json;
using Senda.Application.Caching;
using Senda.Application.Execution;
using Senda.Application.Ipc;
using Senda.Application.Services;
using Senda.Application.State;
using Senda.Core.Http;
using Senda.Core.Inspection;
using Senda.Core.Variables;
using Senda.Persistence.Repositories;
using Senda.Runner.Data;
using Senda.Runner.Evaluation;
using Senda.Runner.Execution;
using Senda.Runner.Load;

namespace Senda.Application.Tests.Ipc;

public sealed class IpcDispatcherTests
{
    [Fact]
    public async Task DispatchJsonAsync_ShouldHandleEndToEndWorkspaceAndRequestExecutionFlow()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        var handler = new StubHttpMessageHandler((_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("{\"hello\":\"senda\"}", Encoding.UTF8, "application/json")
            }));

        using TestHost host = CreateHost(appDir.FullPath, handler, pickedDirectory: wsDir.FullPath);

        string pickJson = await host.Dispatcher.DispatchJsonAsync("""{"id":"1","method":"workspace.pickDirectory"}""");
        using (JsonDocument pickDoc = JsonDocument.Parse(pickJson))
        {
            Assert.Equal("1", pickDoc.RootElement.GetProperty("id").GetString());
            Assert.Equal(
                wsDir.FullPath,
                pickDoc.RootElement.GetProperty("result").GetProperty("selectedPath").GetString());
        }

        string initPayload = JsonSerializer.Serialize(new
        {
            id = "2",
            method = "workspace.init",
            @params = new { rootPath = wsDir.FullPath, workspaceName = "IPC Workspace" }
        });
        string initResponse = await host.Dispatcher.DispatchJsonAsync(initPayload);
        using (JsonDocument initDoc = JsonDocument.Parse(initResponse))
        {
            Assert.Equal("IPC Workspace", initDoc.RootElement.GetProperty("result").GetProperty("config").GetProperty("name").GetString());
        }

        string execPayload = """
        {
          "id": "3",
          "method": "request.execute",
          "params": {
            "executionId": "ipc-exec-1",
            "request": {
              "id": "req-1",
              "name": "Hello",
              "method": "GET",
              "urlTemplate": "https://api.senda.dev/hello"
            }
          }
        }
        """;

        string execResponse = await host.Dispatcher.DispatchJsonAsync(execPayload);
        using (JsonDocument execDoc = JsonDocument.Parse(execResponse))
        {
            JsonElement result = execDoc.RootElement.GetProperty("result");
            Assert.Equal("success", result.GetProperty("outcome").GetString());
            Assert.Equal(200, result.GetProperty("response").GetProperty("statusCode").GetInt32());
            Assert.Equal("{\"hello\":\"senda\"}", result.GetProperty("response").GetProperty("bodyText").GetString());
        }

        string snapshotResponse = await host.Dispatcher.DispatchJsonAsync("""{"id":"4","method":"workspace.getSnapshot"}""");
        using (JsonDocument snapDoc = JsonDocument.Parse(snapshotResponse))
        {
            Assert.Equal(
                "IPC Workspace",
                snapDoc.RootElement.GetProperty("result").GetProperty("config").GetProperty("name").GetString());
        }

        string setRuntimeResponse = await host.Dispatcher.DispatchJsonAsync(
            """{"id":"5","method":"variables.setRuntime","params":{"key":"rt","value":"123"}}""");
        using (JsonDocument rtSetDoc = JsonDocument.Parse(setRuntimeResponse))
        {
            Assert.True(rtSetDoc.RootElement.GetProperty("result").GetProperty("updated").GetBoolean());
        }

        string removeRuntimeResponse = await host.Dispatcher.DispatchJsonAsync(
            """{"id":"6","method":"variables.removeRuntime","params":{"key":"rt"}}""");
        using (JsonDocument rtRemDoc = JsonDocument.Parse(removeRuntimeResponse))
        {
            Assert.True(rtRemDoc.RootElement.GetProperty("result").GetProperty("removed").GetBoolean());
        }

        string clearRuntimeResponse = await host.Dispatcher.DispatchJsonAsync("""{"id":"7","method":"variables.clearRuntime"}""");
        using (JsonDocument rtClrDoc = JsonDocument.Parse(clearRuntimeResponse))
        {
            Assert.True(rtClrDoc.RootElement.GetProperty("result").GetProperty("cleared").GetBoolean());
        }

        string setActiveEnvResponse = await host.Dispatcher.DispatchJsonAsync(
            """{"id":"8","method":"environment.setActive","params":{"environmentId":null}}""");
        using (JsonDocument envDoc = JsonDocument.Parse(setActiveEnvResponse))
        {
            Assert.True(envDoc.RootElement.TryGetProperty("result", out JsonElement envResult));
            Assert.False(envResult.TryGetProperty("activeEnvironmentId", out _));
        }

        string closeResponse = await host.Dispatcher.DispatchJsonAsync("""{"id":"9","method":"workspace.close"}""");
        using (JsonDocument closeDoc = JsonDocument.Parse(closeResponse))
        {
            Assert.True(closeDoc.RootElement.GetProperty("result").GetProperty("closed").GetBoolean());
        }

        string closedSnapshotResponse = await host.Dispatcher.DispatchJsonAsync("""{"id":"10","method":"workspace.getSnapshot"}""");
        using (JsonDocument closedSnapDoc = JsonDocument.Parse(closedSnapshotResponse))
        {
            Assert.False(closedSnapDoc.RootElement.TryGetProperty("result", out _));
        }
    }

    [Fact]
    public async Task DispatchJsonAsync_ShouldHandleResponseInspectionAndExtractionFlow()
    {
        using var appDir = new TempDirectory();
        const string payloadJson = """
        {
          "token": "rt-secret-99",
          "items": [
            { "id": 1, "name": "Alpha" },
            { "id": 2, "name": "Beta" }
          ]
        }
        """;

        var handler = new StubHttpMessageHandler((_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(payloadJson, Encoding.UTF8, "application/json")
            }));

        using TestHost host = CreateHost(appDir.FullPath, handler);

        string execPayload = """
        {
          "id": "exec-1",
          "method": "request.execute",
          "params": {
            "executionId": "insp-exec-1",
            "request": {
              "id": "req-1",
              "name": "List Items",
              "method": "GET",
              "urlTemplate": "https://api.senda.dev/items"
            }
          }
        }
        """;

        string execJson = await host.Dispatcher.DispatchJsonAsync(execPayload);
        string responseId;
        using (JsonDocument execDoc = JsonDocument.Parse(execJson))
        {
            responseId = execDoc.RootElement
                .GetProperty("result")
                .GetProperty("response")
                .GetProperty("responseId")
                .GetString()!;
        }

        string inspectPayload = JsonSerializer.Serialize(new
        {
            id = "insp-1",
            method = "response.inspect",
            @params = new { responseId }
        });
        string inspectJson = await host.Dispatcher.DispatchJsonAsync(inspectPayload);
        using (JsonDocument inspectDoc = JsonDocument.Parse(inspectJson))
        {
            JsonElement res = inspectDoc.RootElement.GetProperty("result");
            Assert.True(res.GetProperty("isValidJson").GetBoolean());
            Assert.Equal("$.items", res.GetProperty("defaultTablePath").GetString());
        }

        string queryPayload = JsonSerializer.Serialize(new
        {
            id = "qry-1",
            method = "response.queryJsonPath",
            @params = new { responseId, expression = "$.items[*].name" }
        });
        string queryJson = await host.Dispatcher.DispatchJsonAsync(queryPayload);
        using (JsonDocument queryDoc = JsonDocument.Parse(queryJson))
        {
            JsonElement res = queryDoc.RootElement.GetProperty("result");
            Assert.True(res.GetProperty("isSuccess").GetBoolean());
            Assert.Equal(2, res.GetProperty("totalMatches").GetInt32());
        }

        string tablePayload = JsonSerializer.Serialize(new
        {
            id = "tbl-1",
            method = "response.projectTable",
            @params = new { responseId, sortColumnKey = ".id", sortDirection = "desc" }
        });
        string tableJson = await host.Dispatcher.DispatchJsonAsync(tablePayload);
        using (JsonDocument tableDoc = JsonDocument.Parse(tableJson))
        {
            JsonElement res = tableDoc.RootElement.GetProperty("result");
            Assert.Equal(2, res.GetProperty("totalRows").GetInt32());
            Assert.Equal("Beta", res.GetProperty("rows")[0].GetProperty("cells")[1].GetProperty("displayValue").GetString());
        }

        string extractPayload = JsonSerializer.Serialize(new
        {
            id = "ext-1",
            method = "response.extractToRuntime",
            @params = new { responseId, jsonPath = "$.token", variableKey = "apiToken", isSecret = true }
        });
        string extractJson = await host.Dispatcher.DispatchJsonAsync(extractPayload);
        using (JsonDocument extDoc = JsonDocument.Parse(extractJson))
        {
            JsonElement res = extDoc.RootElement.GetProperty("result");
            Assert.Equal("apiToken", res.GetProperty("variableKey").GetString());
            Assert.Equal("***", res.GetProperty("valuePreview").GetString());
        }

        string varsJson = await host.Dispatcher.DispatchJsonAsync("""{"id":"var-1","method":"variables.inspect"}""");
        using (JsonDocument varsDoc = JsonDocument.Parse(varsJson))
        {
            JsonElement vars = varsDoc.RootElement.GetProperty("result").GetProperty("variables");
            Assert.Contains(
                vars.EnumerateArray(),
                v => v.GetProperty("key").GetString() == "apiToken" &&
                     v.GetProperty("effectiveLayer").GetString() == "Runtime");
        }
    }

    [Fact]
    public async Task DispatchJsonAsync_ShouldReturnStructuredErrorsForInvalidInputs()
    {
        using var appDir = new TempDirectory();
        var handler = new StubHttpMessageHandler((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)));
        using TestHost host = CreateHost(appDir.FullPath, handler);

        string parseErrorJson = await host.Dispatcher.DispatchJsonAsync("{ broken");
        using (JsonDocument doc = JsonDocument.Parse(parseErrorJson))
        {
            Assert.Equal(IpcErrorCodes.ParseError, doc.RootElement.GetProperty("error").GetProperty("code").GetString());
        }

        string unknownMethodJson = await host.Dispatcher.DispatchJsonAsync("""{"id":"m1","method":"unknown.method"}""");
        using (JsonDocument doc = JsonDocument.Parse(unknownMethodJson))
        {
            Assert.Equal("m1", doc.RootElement.GetProperty("id").GetString());
            Assert.Equal(IpcErrorCodes.MethodNotFound, doc.RootElement.GetProperty("error").GetProperty("code").GetString());
        }

        string missingParamsJson = await host.Dispatcher.DispatchJsonAsync("""{"id":"p1","method":"workspace.open"}""");
        using (JsonDocument doc = JsonDocument.Parse(missingParamsJson))
        {
            Assert.Equal(IpcErrorCodes.InvalidParams, doc.RootElement.GetProperty("error").GetProperty("code").GetString());
        }

        string noWorkspaceJson = await host.Dispatcher.DispatchJsonAsync("""{"id":"w1","method":"environment.setActive","params":{"environmentId":"dev"}}""");
        using (JsonDocument doc = JsonDocument.Parse(noWorkspaceJson))
        {
            Assert.Equal(IpcErrorCodes.WorkspaceNotOpen, doc.RootElement.GetProperty("error").GetProperty("code").GetString());
        }
    }

    [Fact]
    public async Task DispatchJsonAsync_ShouldHandleRunnerPreviewStartAndSnapshotFlow()
    {
        using var appDir = new TempDirectory();
        string dataFile = Path.Combine(appDir.FullPath, "users.json");
        await File.WriteAllTextAsync(dataFile, """[{"user":"alice"},{"user":"bob"}]""");

        var handler = new StubHttpMessageHandler((req, _) =>
        {
            string body = $$"""{"url":"{{req.RequestUri!.AbsoluteUri}}"}""";
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json")
            });
        });

        using TestHost host = CreateHost(appDir.FullPath, handler);
        var completedTcs = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        host.RunnerService.NotificationProduced += (_, e) =>
        {
            if (e.EventName == IpcEventNames.RunnerCompleted)
            {
                completedTcs.TrySetResult();
            }
        };

        string previewJson = await host.Dispatcher.DispatchJsonAsync(JsonSerializer.Serialize(new
        {
            id = "run-prev",
            method = "runner.previewDataFile",
            @params = new { filePath = dataFile }
        }));
        using (JsonDocument prevDoc = JsonDocument.Parse(previewJson))
        {
            Assert.Equal(2, prevDoc.RootElement.GetProperty("result").GetProperty("totalRows").GetInt32());
        }

        string startJson = await host.Dispatcher.DispatchJsonAsync(JsonSerializer.Serialize(new
        {
            id = "run-start",
            method = "runner.start",
            @params = new
            {
                dataFilePath = dataFile,
                steps = new[]
                {
                    new
                    {
                        request = new
                        {
                            id = "r1",
                            name = "Echo User",
                            method = "GET",
                            urlTemplate = "https://api.senda.dev/users/{{user}}"
                        },
                        assertions = new[]
                        {
                            new { kind = "statusCodeEquals", expectedInt = 200 }
                        }
                    }
                }
            }
        }));

        string runId;
        using (JsonDocument startDoc = JsonDocument.Parse(startJson))
        {
            JsonElement res = startDoc.RootElement.GetProperty("result");
            runId = res.GetProperty("runId").GetString()!;
            Assert.Equal(2, res.GetProperty("totalIterations").GetInt32());
            Assert.Equal(2, res.GetProperty("totalSteps").GetInt32());
        }

        await completedTcs.Task.WaitAsync(TimeSpan.FromSeconds(5));

        string snapJson = await host.Dispatcher.DispatchJsonAsync(JsonSerializer.Serialize(new
        {
            id = "run-snap",
            method = "runner.getRunSnapshot",
            @params = new { runId }
        }));
        using (JsonDocument snapDoc = JsonDocument.Parse(snapJson))
        {
            JsonElement res = snapDoc.RootElement.GetProperty("result");
            Assert.Equal("completed", res.GetProperty("status").GetString());
            Assert.Equal(2, res.GetProperty("totalOutcomes").GetInt32());
            Assert.Equal(2, res.GetProperty("summary").GetProperty("passedSteps").GetInt32());
        }
    }

    [Fact]
    public void SerializeNotification_ShouldFormatCamelCaseEventPayload()
    {
        using var appDir = new TempDirectory();
        var handler = new StubHttpMessageHandler((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)));
        using TestHost host = CreateHost(appDir.FullPath, handler);

        string json = host.Dispatcher.SerializeNotification("workspace.changed", new { requiresFullReload = true });
        using JsonDocument doc = JsonDocument.Parse(json);

        Assert.Equal("workspace.changed", doc.RootElement.GetProperty("event").GetString());
        Assert.True(doc.RootElement.GetProperty("payload").GetProperty("requiresFullReload").GetBoolean());
        Assert.False(doc.RootElement.TryGetProperty("id", out _));
    }

    [Fact]
    public async Task DispatchJsonAsync_ShouldDispatchTerminalGetGitStatus()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();
        var handler = new StubHttpMessageHandler((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)));
        using TestHost host = CreateHost(appDir.FullPath, handler);

        await host.Dispatcher.DispatchJsonAsync(JsonSerializer.Serialize(new
        {
            id = "init",
            method = "workspace.init",
            @params = new { rootPath = wsDir.FullPath, workspaceName = "Terminal IPC WS" }
        }));

        string gitJson = await host.Dispatcher.DispatchJsonAsync("""{"id":"git-1","method":"terminal.getGitStatus"}""");
        using JsonDocument doc = JsonDocument.Parse(gitJson);
        Assert.False(doc.RootElement.GetProperty("result").GetProperty("isGitRepository").GetBoolean());
    }

    [Fact]
    public async Task DispatchJsonAsync_ShouldImportAndExportCurlWithSecretMasking()
    {
        using var appDir = new TempDirectory();
        var handler = new StubHttpMessageHandler((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)));
        using TestHost host = CreateHost(appDir.FullPath, handler);

        await host.Dispatcher.DispatchJsonAsync(
            """{"id":"rt-1","method":"variables.setRuntime","params":{"key":"apiKey","value":"top-secret-value","isSecret":true}}""");

        string importJson = await host.Dispatcher.DispatchJsonAsync(JsonSerializer.Serialize(new
        {
            id = "curl-imp",
            method = "request.importCurl",
            @params = new { curlCommand = "curl -X POST -H 'X-API-Key: {{apiKey}}' -d '{\"a\":1}' 'https://api.senda.dev/test'" }
        }));

        JsonElement importedReq;
        using (JsonDocument impDoc = JsonDocument.Parse(importJson))
        {
            JsonElement res = impDoc.RootElement.GetProperty("result");
            Assert.True(res.GetProperty("isSuccess").GetBoolean());
            importedReq = res.GetProperty("request").Clone();
            Assert.Equal("POST", importedReq.GetProperty("method").GetString());
        }

        string exportMaskedJson = await host.Dispatcher.DispatchJsonAsync(JsonSerializer.Serialize(new
        {
            id = "curl-exp-masked",
            method = "request.exportCurl",
            @params = new { request = importedReq, mode = "resolved", format = "bash", revealSecrets = false }
        }));
        using (JsonDocument expDoc = JsonDocument.Parse(exportMaskedJson))
        {
            string cmd = expDoc.RootElement.GetProperty("result").GetProperty("command").GetString()!;
            Assert.Contains("X-API-Key: ***", cmd, StringComparison.Ordinal);
            Assert.DoesNotContain("top-secret-value", cmd, StringComparison.Ordinal);
        }

        string exportRevealedJson = await host.Dispatcher.DispatchJsonAsync(JsonSerializer.Serialize(new
        {
            id = "curl-exp-reveal",
            method = "request.exportCurl",
            @params = new { request = importedReq, mode = "resolved", format = "powershell", revealSecrets = true }
        }));
        using (JsonDocument expDoc = JsonDocument.Parse(exportRevealedJson))
        {
            string cmd = expDoc.RootElement.GetProperty("result").GetProperty("command").GetString()!;
            Assert.StartsWith("curl.exe", cmd, StringComparison.Ordinal);
            Assert.Contains("X-API-Key: top-secret-value", cmd, StringComparison.Ordinal);
        }
    }

    [Fact]
    public async Task DispatchJsonAsync_ShouldSaveListHistoryAndDeleteLoadScenario()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();
        var handler = new StubHttpMessageHandler((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)));
        using TestHost host = CreateHost(appDir.FullPath, handler);

        await host.Dispatcher.DispatchJsonAsync(JsonSerializer.Serialize(new
        {
            id = "init",
            method = "workspace.init",
            @params = new { rootPath = wsDir.FullPath, workspaceName = "Load IPC WS" }
        }));

        string saveJson = await host.Dispatcher.DispatchJsonAsync(JsonSerializer.Serialize(new
        {
            id = "load-save",
            method = "loadTest.saveScenario",
            @params = new
            {
                scenario = new
                {
                    id = "scen-ipc-1",
                    name = "API Smoke",
                    profile = new { kind = "fixedVus", vus = 5, durationSeconds = 10 },
                    steps = Array.Empty<object>(),
                    dataDistribution = "roundRobin",
                    thinkTimeMs = 0,
                    iterationDelayMs = 0,
                    cookiesPerVu = false,
                    includeSessionRuntime = false,
                    thresholds = Array.Empty<object>()
                }
            }
        }));

        string relativePath;
        using (JsonDocument saveDoc = JsonDocument.Parse(saveJson))
        {
            JsonElement res = saveDoc.RootElement.GetProperty("result");
            relativePath = res.GetProperty("relativePath").GetString()!;
            Assert.StartsWith("load-tests/", relativePath, StringComparison.Ordinal);
            Assert.Equal("API Smoke", res.GetProperty("scenario").GetProperty("name").GetString());
        }

        string historyJson = await host.Dispatcher.DispatchJsonAsync("""{"id":"load-hist","method":"loadTest.getHistory"}""");
        using (JsonDocument histDoc = JsonDocument.Parse(historyJson))
        {
            Assert.Equal(0, histDoc.RootElement.GetProperty("result").GetProperty("entries").GetArrayLength());
        }

        string deleteJson = await host.Dispatcher.DispatchJsonAsync(JsonSerializer.Serialize(new
        {
            id = "load-del",
            method = "loadTest.deleteScenario",
            @params = new { relativePath }
        }));
        using (JsonDocument delDoc = JsonDocument.Parse(deleteJson))
        {
            Assert.True(delDoc.RootElement.GetProperty("result").GetProperty("deleted").GetBoolean());
        }
    }

    private static TestHost CreateHost(
        string appDir,
        HttpMessageHandler handler,
        string? pickedDirectory = null)
    {
        var repository = new WorkspaceRepository();
        var globalStore = new GlobalConfigStore(baseDirectory: appDir);
        var watcherFactory = new FakeWorkspaceWatcherFactory();
        var responseStore = new InMemoryResponseStore();
        var tracker = new ExecutionTracker();
        var session = new WorkspaceSession(repository, globalStore, watcherFactory, responseStore, tracker);
        var transportPool = new StubTransportPool(handler);
        var httpExecutor = new HttpExecutor(transportPool);
        var variableResolver = new VariableResolver();
        var requestResolver = new RequestResolver(variableResolver);
        var workspaceService = new WorkspaceService(session, repository, new FakeNativeDialogService(pickedDirectory));
        var executionService = new RequestExecutionService(session, requestResolver, httpExecutor, responseStore, tracker);
        var variableInspectionService = new VariableInspectionService(session, variableResolver);
        var jsonPathEvaluator = new JsonPathEvaluator();
        var tabularProjector = new TabularProjector(jsonPathEvaluator);
        var responseInspectionService = new ResponseInspectionService(responseStore, session, jsonPathEvaluator, tabularProjector);
        var dataFileReader = new JsonDataFileReader();
        var collectionRunner = new CollectionRunner(
            requestResolver,
            httpExecutor,
            new AssertionEvaluator(jsonPathEvaluator),
            new RuntimeExtractor(jsonPathEvaluator));
        var executionGate = new ExecutionGate();
        var runnerService = new RunnerService(
            session,
            collectionRunner,
            dataFileReader,
            tracker,
            new FakeNativeDialogService(pickedDirectory),
            batchFlushInterval: TimeSpan.FromMilliseconds(20),
            executionGate: executionGate);
        var loadHistoryStore = new LoadHistoryStore();
        var loadEngine = new LoadTestEngine(
            requestResolver,
            new AssertionEvaluator(jsonPathEvaluator),
            new RuntimeExtractor(jsonPathEvaluator),
            new LoadTransportFactory());
        var loadTestService = new LoadTestService(
            session,
            repository,
            loadHistoryStore,
            loadEngine,
            dataFileReader,
            tracker,
            executionGate,
            new FakeNativeDialogService(pickedDirectory));
        var terminalService = new TerminalService(session, tracker, batchFlushInterval: TimeSpan.FromMilliseconds(20));
        var dispatcher = new IpcDispatcher(
            workspaceService,
            executionService,
            variableInspectionService,
            responseInspectionService,
            runnerService,
            session,
            terminalService,
            loadTestService);

        return new TestHost(repository, globalStore, session, transportPool, tracker, responseInspectionService, runnerService, loadTestService, loadHistoryStore, terminalService, dispatcher);
    }

    private sealed class TestHost(
        WorkspaceRepository repository,
        GlobalConfigStore globalStore,
        WorkspaceSession session,
        StubTransportPool transportPool,
        ExecutionTracker tracker,
        ResponseInspectionService responseInspectionService,
        RunnerService runnerService,
        LoadTestService loadTestService,
        LoadHistoryStore loadHistoryStore,
        TerminalService terminalService,
        IpcDispatcher dispatcher) : IDisposable
    {
        public IpcDispatcher Dispatcher { get; } = dispatcher;
        public RunnerService RunnerService => runnerService;

        public void Dispose()
        {
            terminalService.Dispose();
            loadTestService.Dispose();
            runnerService.Dispose();
            loadHistoryStore.Dispose();
            responseInspectionService.Dispose();
            session.Dispose();
            tracker.Dispose();
            transportPool.Dispose();
            globalStore.Dispose();
            repository.Dispose();
        }
    }
}

using System.Net;
using System.Text;
using Senda.Application.Caching;
using Senda.Application.Contracts;
using Senda.Application.Execution;
using Senda.Application.Ipc;
using Senda.Application.State;
using Senda.Core.Domain;
using Senda.Core.Http;
using Senda.Core.Variables;
using Senda.Persistence.Repositories;

namespace Senda.Application.Tests.Execution;

public sealed class RequestExecutionServiceTests
{
    [Fact]
    public async Task ExecuteAsync_ShouldRespectVariablePrecedenceAndReturnStoredSummary()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        Uri? capturedUri = null;
        string? capturedAuth = null;

        var handler = new StubHttpMessageHandler((req, _) =>
        {
            capturedUri = req.RequestUri;
            capturedAuth = req.Headers.TryGetValues("Authorization", out IEnumerable<string>? values)
                ? string.Join(",", values)
                : null;

            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("{\"ok\":true}", Encoding.UTF8, "application/json")
            });
        });

        using TestContext ctx = await CreateContextAsync(appDir.FullPath, wsDir.FullPath, handler);

        await ctx.Session.SaveGlobalConfigAsync(new GlobalConfig
        {
            Variables = [new VariableDefinition("host", "global.test"), new VariableDefinition("token", "g")]
        });

        WorkspaceSnapshot ws = await ctx.Session.InitializeWorkspaceAsync(wsDir.FullPath, "Exec WS");
        await ctx.Repository.SaveWorkspaceConfigAsync(wsDir.FullPath, ws.Config with
        {
            Variables = [new VariableDefinition("host", "ws.test"), new VariableDefinition("token", "w")]
        });
        await ctx.Repository.SaveEnvironmentAsync(wsDir.FullPath, new EnvironmentDefinition
        {
            Id = "env-1",
            Name = "Dev",
            Variables =
            [
                new VariableDefinition("host", "https://env.test"),
                new VariableDefinition("token", "secret-env-token", IsSecret: true)
            ]
        });
        await ctx.Session.ReloadCurrentWorkspaceAsync();
        ctx.Session.SetActiveEnvironment("env-1");
        ctx.Session.SetRuntimeVariable("token", "runtime-token", isSecret: true);

        ExecuteRequestResultDto result = await ctx.ExecutionService.ExecuteAsync(new ExecuteRequestParams(
            new RequestDto
            {
                Id = "req-1",
                Name = "Get Items",
                Method = "GET",
                UrlTemplate = "{{host}}/items",
                Headers = [new KeyValueEntryDto("Authorization", "Bearer {{token}}")]
            },
            ExecutionId: "exec-1"));

        Assert.Equal("success", result.Outcome);
        Assert.Equal("https://env.test/items", capturedUri?.AbsoluteUri);
        Assert.Equal("Bearer runtime-token", capturedAuth);
        Assert.NotNull(result.Response);
        Assert.False(result.Response.BodyOmitted);
        Assert.Equal("{\"ok\":true}", result.Response.BodyText);

        ResolvedVariableInfoDto tokenReport = result.ResolutionReport.ResolvedVariables.Single(v => v.Key == "token");
        Assert.True(tokenReport.IsSecret);
        Assert.Equal("***", tokenReport.Preview);
    }

    [Fact]
    public async Task ExecuteAsync_ShouldSupportInFlightCancelByExecutionId()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var handler = new StubHttpMessageHandler(async (_, ct) =>
        {
            started.TrySetResult();
            await Task.Delay(TimeSpan.FromSeconds(10), ct);
            return new HttpResponseMessage(HttpStatusCode.OK);
        });

        using TestContext ctx = await CreateContextAsync(appDir.FullPath, wsDir.FullPath, handler);

        Task<ExecuteRequestResultDto> executionTask = ctx.ExecutionService.ExecuteAsync(new ExecuteRequestParams(
            new RequestDto
            {
                Id = "req-slow",
                Name = "Slow",
                Method = "GET",
                UrlTemplate = "https://example.test/slow"
            },
            ExecutionId: "exec-cancel-1"));

        await started.Task.WaitAsync(TimeSpan.FromSeconds(5));
        CancelExecutionResultDto cancelResult = ctx.ExecutionService.Cancel(new CancelExecutionParams("exec-cancel-1"));
        ExecuteRequestResultDto result = await executionTask;

        Assert.True(cancelResult.Canceled);
        Assert.Equal("transportFailure", result.Outcome);
        Assert.Equal("Canceled", result.Failure?.Kind);
    }

    [Fact]
    public async Task ExecuteAsync_ShouldReturnResolutionFailureWithReportOnInvalidUrl()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        var handler = new StubHttpMessageHandler((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)));
        using TestContext ctx = await CreateContextAsync(appDir.FullPath, wsDir.FullPath, handler);

        ExecuteRequestResultDto result = await ctx.ExecutionService.ExecuteAsync(new ExecuteRequestParams(
            new RequestDto
            {
                Id = "req-bad",
                Name = "Bad URL",
                Method = "GET",
                UrlTemplate = "{{missingBase}}/users"
            }));

        Assert.Equal("resolutionFailure", result.Outcome);
        Assert.Contains("missingBase", result.ResolutionReport.UnresolvedVariables);
        Assert.Equal("{{missingBase}}/users", result.ResolvedUrlAttempt);
    }

    [Fact]
    public async Task ExecuteAsync_ShouldOmitLargeAndBinaryBodiesAndPaginateViaGetResponseBody()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        string largeText = new('a', 100);
        byte[] binaryBytes = [0x89, 0x50, 0x4E, 0x47, 0x00, 0x01, 0x02, 0x03];
        int callCount = 0;

        var handler = new StubHttpMessageHandler((_, _) =>
        {
            callCount++;
            if (callCount == 1)
            {
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(largeText, Encoding.UTF8, "text/plain")
                });
            }

            var binResponse = new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new ByteArrayContent(binaryBytes)
            };
            binResponse.Content.Headers.TryAddWithoutValidation("Content-Type", "image/png");
            return Task.FromResult(binResponse);
        });

        using TestContext ctx = await CreateContextAsync(appDir.FullPath, wsDir.FullPath, handler, maxInlineBodyBytes: 32);

        ExecuteRequestResultDto largeResult = await ctx.ExecutionService.ExecuteAsync(new ExecuteRequestParams(
            new RequestDto { Id = "req-text", Name = "Large", UrlTemplate = "https://example.test/text" }));

        Assert.NotNull(largeResult.Response);
        Assert.True(largeResult.Response.BodyOmitted);
        Assert.False(largeResult.Response.IsBinary);
        Assert.Null(largeResult.Response.BodyText);

        GetResponseBodyResultDto chunk1 = ctx.ExecutionService.GetResponseBody(
            new GetResponseBodyParams(largeResult.Response.ResponseId, Offset: 0, MaxLength: 60));
        GetResponseBodyResultDto chunk2 = ctx.ExecutionService.GetResponseBody(
            new GetResponseBodyParams(largeResult.Response.ResponseId, Offset: 60, MaxLength: 60));

        Assert.Equal(60, chunk1.ReturnedLength);
        Assert.True(chunk1.HasMore);
        Assert.Equal(40, chunk2.ReturnedLength);
        Assert.False(chunk2.HasMore);
        Assert.Equal(largeText, chunk1.TextContent + chunk2.TextContent);

        ExecuteRequestResultDto binResult = await ctx.ExecutionService.ExecuteAsync(new ExecuteRequestParams(
            new RequestDto { Id = "req-bin", Name = "Bin", UrlTemplate = "https://example.test/bin" }));

        Assert.NotNull(binResult.Response);
        Assert.True(binResult.Response.IsBinary);
        Assert.True(binResult.Response.BodyOmitted);
        Assert.Null(binResult.Response.BodyText);

        GetResponseBodyResultDto binBody = ctx.ExecutionService.GetResponseBody(
            new GetResponseBodyParams(binResult.Response.ResponseId, Offset: 0, MaxLength: 100));
        Assert.True(binBody.IsBinary);
        Assert.Equal(Convert.ToBase64String(binaryBytes), binBody.Base64Content);
    }

    [Fact]
    public async Task ExecuteAsync_ShouldResolveRelativeMultipartPathAndRejectPathTraversal()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        string? receivedFileName = null;
        var handler = new StubHttpMessageHandler(async (req, ct) =>
        {
            var multipart = Assert.IsType<MultipartFormDataContent>(req.Content);
            HttpContent filePart = multipart.First();
            receivedFileName = filePart.Headers.ContentDisposition?.FileName?.Trim('"');
            _ = await filePart.ReadAsByteArrayAsync(ct);
            return new HttpResponseMessage(HttpStatusCode.Created);
        });

        using TestContext ctx = await CreateContextAsync(appDir.FullPath, wsDir.FullPath, handler);
        await ctx.Session.InitializeWorkspaceAsync(wsDir.FullPath, "Multipart WS");

        string assetDir = Path.Combine(wsDir.FullPath, "fixtures");
        Directory.CreateDirectory(assetDir);
        await File.WriteAllTextAsync(Path.Combine(assetDir, "hello.txt"), "hello-world");

        ExecuteRequestResultDto okResult = await ctx.ExecutionService.ExecuteAsync(new ExecuteRequestParams(
            new RequestDto
            {
                Id = "req-up",
                Name = "Upload",
                Method = "POST",
                UrlTemplate = "https://example.test/upload",
                Body = new RequestBodyDto(
                    "multipart",
                    Parts: [new MultipartFieldDto("file", "attachment", FilePath: "fixtures/hello.txt")])
            }));

        Assert.Equal("success", okResult.Outcome);
        Assert.Equal("hello.txt", receivedFileName);

        ExecuteRequestResultDto traversalResult = await ctx.ExecutionService.ExecuteAsync(new ExecuteRequestParams(
            new RequestDto
            {
                Id = "req-bad-up",
                Name = "Bad Upload",
                Method = "POST",
                UrlTemplate = "https://example.test/upload",
                Body = new RequestBodyDto(
                    "multipart",
                    Parts: [new MultipartFieldDto("file", "attachment", FilePath: "../outside.txt")])
            }));

        Assert.Equal("transportFailure", traversalResult.Outcome);
        Assert.Equal("InvalidRequest", traversalResult.Failure?.Kind);
    }

    [Fact]
    public void CancelAll_ShouldNotDisposeOwnedCancellationTokenSource()
    {
        using var tracker = new ExecutionTracker();
        using CancellationTokenSource cts = tracker.Register("exec-owned-1");

        tracker.CancelAll();

        Assert.True(cts.Token.IsCancellationRequested);
        tracker.Complete("exec-owned-1", cts);
    }

    [Fact]
    public async Task GetResponseBody_WithMultibyteUtf8Text_ShouldReturnConsistentTotalLengthAndTotalBytes()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        const string multibyteText = "ação🚀-senda-é-ótimo";
        var handler = new StubHttpMessageHandler((_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(multibyteText, Encoding.UTF8, "text/plain")
            }));

        using TestContext ctx = await CreateContextAsync(appDir.FullPath, wsDir.FullPath, handler, maxInlineBodyBytes: 4);

        ExecuteRequestResultDto execResult = await ctx.ExecutionService.ExecuteAsync(new ExecuteRequestParams(
            new RequestDto { Id = "req-utf8", Name = "Multibyte", UrlTemplate = "https://example.test/utf8" }));

        Assert.NotNull(execResult.Response);
        Assert.True(execResult.Response.BodyOmitted);

        GetResponseBodyResultDto chunk1 = ctx.ExecutionService.GetResponseBody(
            new GetResponseBodyParams(execResult.Response.ResponseId, Offset: 0, MaxLength: 10));
        GetResponseBodyResultDto chunk2 = ctx.ExecutionService.GetResponseBody(
            new GetResponseBodyParams(execResult.Response.ResponseId, Offset: 10, MaxLength: 20));

        int expectedBytes = Encoding.UTF8.GetByteCount(multibyteText);
        Assert.True(expectedBytes > multibyteText.Length);
        Assert.Equal(expectedBytes, chunk1.TotalBytes);
        Assert.Equal(multibyteText.Length, chunk1.TotalLength);
        Assert.True(chunk1.HasMore);
        Assert.False(chunk2.HasMore);
        Assert.Equal(multibyteText, chunk1.TextContent + chunk2.TextContent);
    }

    [Fact]
    public async Task PreviewResolve_ShouldMaskSecretsByDefault_AndRevealWhenRequested()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        var handler = new StubHttpMessageHandler((_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)));

        using TestContext ctx = await CreateContextAsync(appDir.FullPath, wsDir.FullPath, handler);

        await ctx.Session.InitializeWorkspaceAsync(wsDir.FullPath, "Preview WS");
        await ctx.Repository.SaveEnvironmentAsync(wsDir.FullPath, new EnvironmentDefinition
        {
            Id = "env-sec",
            Name = "Secure",
            Variables =
            [
                new VariableDefinition("host", "https://api.example.test"),
                new VariableDefinition("apiKey", "super-secret-token", IsSecret: true)
            ]
        });
        await ctx.Session.ReloadCurrentWorkspaceAsync();
        ctx.Session.SetActiveEnvironment("env-sec");

        var requestDto = new RequestDto
        {
            Id = "req-preview",
            Name = "Preview Auth",
            Method = "GET",
            UrlTemplate = "{{host}}/v1/profile?key={{apiKey}}",
            Headers = [new KeyValueEntryDto("Authorization", "Bearer {{apiKey}}")]
        };

        PreviewResolveResultDto masked = ctx.ExecutionService.PreviewResolve(
            new PreviewResolveParams(requestDto, EnvironmentId: "env-sec"));

        Assert.True(masked.IsSuccess);
        Assert.True(masked.HasMaskedSecrets);
        Assert.NotNull(masked.ResolvedUrl);
        Assert.DoesNotContain("super-secret-token", masked.ResolvedUrl, StringComparison.Ordinal);
        Assert.Contains("***", masked.ResolvedUrl, StringComparison.Ordinal);
        Assert.Contains(masked.ResolvedHeaders, h => h.Key == "Authorization" && h.Value == "Bearer ***");

        PreviewResolveResultDto revealed = ctx.ExecutionService.PreviewResolve(
            new PreviewResolveParams(requestDto, EnvironmentId: "env-sec", RevealSecrets: true));

        Assert.True(revealed.IsSuccess);
        Assert.False(revealed.HasMaskedSecrets);
        Assert.NotNull(revealed.ResolvedUrl);
        Assert.Contains("super-secret-token", revealed.ResolvedUrl, StringComparison.Ordinal);
        Assert.Contains(revealed.ResolvedHeaders, h => h.Key == "Authorization" && h.Value == "Bearer super-secret-token");
    }

    [Fact]
    public async Task PreviewResolve_WithoutSecrets_ShouldReportHasMaskedSecretsFalse()
    {
        using var appDir = new TempDirectory();
        using var wsDir = new TempDirectory();

        var handler = new StubHttpMessageHandler((_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)));

        using TestContext ctx = await CreateContextAsync(appDir.FullPath, wsDir.FullPath, handler);

        await ctx.Session.InitializeWorkspaceAsync(wsDir.FullPath, "Preview Public WS");
        await ctx.Repository.SaveEnvironmentAsync(wsDir.FullPath, new EnvironmentDefinition
        {
            Id = "env-pub",
            Name = "Public",
            Variables = [new VariableDefinition("host", "https://api.example.test", IsSecret: false)]
        });
        await ctx.Session.ReloadCurrentWorkspaceAsync();
        ctx.Session.SetActiveEnvironment("env-pub");

        PreviewResolveResultDto result = ctx.ExecutionService.PreviewResolve(
            new PreviewResolveParams(
                new RequestDto
                {
                    Id = "req-pub",
                    Name = "Public",
                    Method = "GET",
                    UrlTemplate = "{{host}}/health"
                },
                EnvironmentId: "env-pub"));

        Assert.True(result.IsSuccess);
        Assert.False(result.HasMaskedSecrets);
        Assert.Equal("https://api.example.test/health", result.ResolvedUrl);
    }

    private static async Task<TestContext> CreateContextAsync(
        string appDir,
        string wsDir,
        HttpMessageHandler handler,
        int maxInlineBodyBytes = 1024 * 1024)
    {
        var repository = new WorkspaceRepository();
        var globalStore = new GlobalConfigStore(baseDirectory: appDir);
        var watcherFactory = new FakeWorkspaceWatcherFactory();
        var responseStore = new InMemoryResponseStore();
        var tracker = new ExecutionTracker();
        var session = new WorkspaceSession(repository, globalStore, watcherFactory, responseStore, tracker);
        await session.LoadGlobalConfigAsync();

        var transportPool = new StubTransportPool(handler);
        var httpExecutor = new HttpExecutor(transportPool);
        var requestResolver = new RequestResolver(new VariableResolver());
        var executionService = new RequestExecutionService(
            session,
            requestResolver,
            httpExecutor,
            responseStore,
            tracker,
            maxInlineBodyBytes);

        return new TestContext(repository, globalStore, session, transportPool, tracker, executionService);
    }

    private sealed class TestContext : IDisposable
    {
        private readonly GlobalConfigStore _globalStore;
        private readonly StubTransportPool _transportPool;
        private readonly ExecutionTracker _tracker;

        public TestContext(
            WorkspaceRepository repository,
            GlobalConfigStore globalStore,
            WorkspaceSession session,
            StubTransportPool transportPool,
            ExecutionTracker tracker,
            RequestExecutionService executionService)
        {
            Repository = repository;
            _globalStore = globalStore;
            Session = session;
            _transportPool = transportPool;
            _tracker = tracker;
            ExecutionService = executionService;
        }

        public WorkspaceRepository Repository { get; }
        public WorkspaceSession Session { get; }
        public RequestExecutionService ExecutionService { get; }

        public void Dispose()
        {
            Session.Dispose();
            _tracker.Dispose();
            _transportPool.Dispose();
            _globalStore.Dispose();
            Repository.Dispose();
        }
    }
}

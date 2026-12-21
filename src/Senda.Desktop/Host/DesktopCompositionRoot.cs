using Senda.Application.Caching;
using Senda.Application.Execution;
using Senda.Application.Ipc;
using Senda.Application.Services;
using Senda.Application.State;
using Senda.Core.Http;
using Senda.Core.Inspection;
using Senda.Core.Variables;
using Senda.Desktop.Bridge;
using Senda.Persistence.FileSystem;
using Senda.Persistence.Repositories;
using Senda.Persistence.Serialization;
using Senda.Runner.Data;
using Senda.Runner.Evaluation;
using Senda.Runner.Execution;

namespace Senda.Desktop.Host;

public sealed class DesktopCompositionRoot : IDisposable
{
    private readonly HttpTransportPool _httpTransportPool;
    private readonly WorkspaceRepository _workspaceRepository;
    private readonly GlobalConfigStore _globalConfigStore;
    private readonly ExecutionTracker _executionTracker;
    private readonly WorkspaceSession _session;
    private readonly ResponseInspectionService _responseInspectionService;
    private readonly RunnerService _runnerService;
    private readonly TerminalService _terminalService;
    private readonly PhotinoIpcBridge _bridge;

    private int _disposed;

    public DesktopCompositionRoot(
        DesktopHostOptions options,
        IWebViewTransport transport,
        Action<string>? errorLogger = null)
    {
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(transport);

        var selfWriteTracker = new SelfWriteTracker();
        var serializer = new DeterministicJsonSerializer();
        var atomicFileWriter = new AtomicFileWriter(selfWriteTracker);
        var watcherFactory = new WorkspaceWatcherFactory(selfWriteTracker);
        var responseStore = new InMemoryResponseStore();

        _workspaceRepository = new WorkspaceRepository(
            serializer,
            atomicFileWriter,
            selfWriteTracker: selfWriteTracker);

        _globalConfigStore = new GlobalConfigStore(
            serializer,
            atomicFileWriter,
            options.GlobalConfigDirectory);

        _httpTransportPool = new HttpTransportPool();
        var httpExecutor = new HttpExecutor(_httpTransportPool);
        var variableResolver = new VariableResolver();
        var requestResolver = new RequestResolver(variableResolver);
        _executionTracker = new ExecutionTracker();

        _session = new WorkspaceSession(
            _workspaceRepository,
            _globalConfigStore,
            watcherFactory,
            responseStore,
            _executionTracker);

        var nativeDialogService = new PhotinoNativeDialogService(transport);

        var workspaceService = new WorkspaceService(
            _session,
            _workspaceRepository,
            nativeDialogService);

        var requestExecutionService = new RequestExecutionService(
            _session,
            requestResolver,
            httpExecutor,
            responseStore,
            _executionTracker);

        var variableInspectionService = new VariableInspectionService(
            _session,
            variableResolver);

        var jsonPathEvaluator = new JsonPathEvaluator();
        var tabularProjector = new TabularProjector(jsonPathEvaluator);
        _responseInspectionService = new ResponseInspectionService(
            responseStore,
            _session,
            jsonPathEvaluator,
            tabularProjector);

        var dataFileReader = new JsonDataFileReader();
        var assertionEvaluator = new AssertionEvaluator(jsonPathEvaluator);
        var runtimeExtractor = new RuntimeExtractor(jsonPathEvaluator);
        var collectionRunner = new CollectionRunner(
            requestResolver,
            httpExecutor,
            assertionEvaluator,
            runtimeExtractor);
        _runnerService = new RunnerService(
            _session,
            collectionRunner,
            dataFileReader,
            _executionTracker,
            nativeDialogService);

        _terminalService = new TerminalService(_session, _executionTracker);

        Dispatcher = new IpcDispatcher(
            workspaceService,
            requestExecutionService,
            variableInspectionService,
            _responseInspectionService,
            _runnerService,
            _session,
            _terminalService);

        _bridge = new PhotinoIpcBridge(
            transport,
            Dispatcher,
            _session,
            errorLogger,
            _runnerService,
            _terminalService);
    }

    public IIpcDispatcher Dispatcher { get; }
    public IWorkspaceSession Session => _session;
    public PhotinoIpcBridge Bridge => _bridge;

    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0)
        {
            return;
        }

        _bridge.Dispose();
        _terminalService.Dispose();
        _runnerService.Dispose();
        _responseInspectionService.Dispose();
        _session.Dispose();
        _executionTracker.Dispose();
        _globalConfigStore.Dispose();
        _workspaceRepository.Dispose();
        _httpTransportPool.Dispose();
    }
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendaClient } from '../ipc/client';
import type {
  ExecuteRequestResultDto,
  GetResponseBodyResultDto,
  PersistedRequestDto,
  WorkspaceSnapshotDto,
} from '../ipc/types';
import { useRequestEditorStore } from './requestEditorStore';
import { useUiStore } from './uiStore';
import {
  resetWorkspaceBootstrapGuardForTests,
  useWorkspaceStore,
} from './workspaceStore';

function createPersistedRequest(
  id: string,
  name: string,
  relativePath: string,
  urlTemplate = `https://api.example.com/${id}`,
): PersistedRequestDto {
  return {
    relativePath,
    request: {
      id,
      name,
      method: 'GET',
      urlTemplate,
      queryParams: [],
      headers: [],
      body: { type: 'none' },
      transport: null,
    },
  };
}

function createWorkspaceSnapshot(requests: PersistedRequestDto[]): WorkspaceSnapshotDto {
  return {
    rootPath: 'E:/workspaces/demo',
    config: {
      id: 'ws-1',
      name: 'Demo Workspace',
      variables: [],
    },
    activeEnvironmentId: null,
    environments: [],
    folders: [],
    requests,
    diagnostics: [],
  };
}

function createSuccessResult(
  executionId: string,
  responseId: string,
  bodyText = '{"ok":true}',
): ExecuteRequestResultDto {
  return {
    executionId,
    outcome: 'success',
    response: {
      responseId,
      statusCode: 200,
      reasonPhrase: 'OK',
      httpVersion: '1.1',
      headers: [],
      contentType: 'application/json',
      mediaType: 'application/json',
      charset: 'utf-8',
      isBinary: false,
      bodyTruncated: false,
      bodyOmitted: false,
      bodyText,
      metrics: {
        startedAtUtc: '2026-01-01T00:00:00.000Z',
        timeToFirstByteMs: 10,
        totalDurationMs: 20,
        bodySizeBytes: bodyText.length,
        headersSizeBytes: 32,
      },
    },
    resolutionReport: {
      resolvedVariables: [],
      unresolvedVariables: [],
      cyclicVariables: [],
      maxDepthExceededVariables: [],
      hasWarnings: false,
    },
  };
}

describe('requestEditorStore & workspaceStore regressions', () => {
  beforeEach(() => {
    resetWorkspaceBootstrapGuardForTests();
    useRequestEditorStore.getState().resetAll();
    useUiStore.setState({ toasts: [], showDiagnostics: false });
    useWorkspaceStore.setState({
      workspace: null,
      inspectedVariables: null,
      selectedRequestPath: null,
      isBootstrapping: false,
      isLoadingWorkspace: false,
      isSaving: false,
      errorMessage: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('isolates in-flight execution state when switching requests and restores result when returning', async () => {
    const reqA = createPersistedRequest('req-a', 'Request A', 'collections/a.request.json');
    const reqB = createPersistedRequest('req-b', 'Request B', 'collections/b.request.json');

    let resolveExecution!: (value: ExecuteRequestResultDto) => void;
    let capturedExecutionId = '';

    vi.spyOn(sendaClient.request, 'execute').mockImplementation((params) => {
      capturedExecutionId = params.executionId ?? '';
      return new Promise<ExecuteRequestResultDto>((resolve) => {
        resolveExecution = resolve;
      });
    });

    useRequestEditorStore.getState().loadRequest(reqA);
    const execPromise = useRequestEditorStore.getState().executeActiveRequest(null);

    expect(useRequestEditorStore.getState().isExecuting).toBe(true);
    expect(capturedExecutionId).not.toBe('');

    // Switch to Request B while Request A is still executing.
    useRequestEditorStore.getState().loadRequest(reqB);
    expect(useRequestEditorStore.getState().draft?.id).toBe('req-b');
    expect(useRequestEditorStore.getState().isExecuting).toBe(false);
    expect(useRequestEditorStore.getState().activeExecutionId).toBeNull();
    expect(useRequestEditorStore.getState().lastResult).toBeNull();

    // Complete Request A while Request B is active.
    resolveExecution(createSuccessResult(capturedExecutionId, 'res-a', '{"from":"A"}'));
    await execPromise;

    // Request B must stay clean and untouched.
    expect(useRequestEditorStore.getState().draft?.id).toBe('req-b');
    expect(useRequestEditorStore.getState().isExecuting).toBe(false);
    expect(useRequestEditorStore.getState().lastResult).toBeNull();

    // Switching back to Request A displays Request A's completed result.
    useRequestEditorStore.getState().loadRequest(reqA);
    expect(useRequestEditorStore.getState().draft?.id).toBe('req-a');
    expect(useRequestEditorStore.getState().isExecuting).toBe(false);
    expect(useRequestEditorStore.getState().lastResult?.response?.responseId).toBe('res-a');
  });

  it('preserves unsaved edits in dirtyDraftsById when switching between requests', () => {
    const reqA = createPersistedRequest('req-a', 'Request A', 'collections/a.request.json', 'https://a.test');
    const reqB = createPersistedRequest('req-b', 'Request B', 'collections/b.request.json', 'https://b.test');

    useRequestEditorStore.getState().loadRequest(reqA);
    useRequestEditorStore.getState().updateDraft((curr) => ({
      ...curr,
      urlTemplate: 'https://a.modified.test',
    }));

    expect(useRequestEditorStore.getState().isDirty).toBe(true);
    expect(useRequestEditorStore.getState().dirtyDraftsById['req-a']).toBeDefined();

    useRequestEditorStore.getState().loadRequest(reqB);
    expect(useRequestEditorStore.getState().draft?.id).toBe('req-b');
    expect(useRequestEditorStore.getState().isDirty).toBe(false);
    expect(useRequestEditorStore.getState().dirtyDraftsById['req-a']).toBeDefined();

    useRequestEditorStore.getState().loadRequest(reqA);
    expect(useRequestEditorStore.getState().draft?.urlTemplate).toBe('https://a.modified.test');
    expect(useRequestEditorStore.getState().isDirty).toBe(true);
  });

  it('preserves unsaved edits when renaming a dirty active request via workspaceStore', async () => {
    const reqA = createPersistedRequest('req-a', 'Request A', 'collections/a.request.json', 'https://a.test');
    const initialSnapshot = createWorkspaceSnapshot([reqA]);
    const renamedPersisted = createPersistedRequest(
      'req-a',
      'Renamed A',
      'collections/renamed-a.request.json',
      'https://a.test',
    );
    const updatedSnapshot = createWorkspaceSnapshot([renamedPersisted]);

    useWorkspaceStore.setState({
      workspace: initialSnapshot,
      selectedRequestPath: reqA.relativePath,
    });
    useRequestEditorStore.getState().loadRequest(reqA);
    useRequestEditorStore.getState().updateDraft((curr) => ({
      ...curr,
      urlTemplate: 'https://unsaved-edit.test',
      body: { type: 'json', content: '{"draft":true}' },
    }));

    vi.spyOn(sendaClient.request, 'moveOrRename').mockResolvedValue({
      relativePath: renamedPersisted.relativePath,
      snapshot: updatedSnapshot,
    });
    vi.spyOn(sendaClient.request, 'save').mockResolvedValue({
      relativePath: renamedPersisted.relativePath,
      snapshot: updatedSnapshot,
    });

    await useWorkspaceStore.getState().renameRequest(reqA.relativePath, 'Renamed A');

    const editor = useRequestEditorStore.getState();
    expect(editor.sourceRelativePath).toBe('collections/renamed-a.request.json');
    expect(editor.draft?.name).toBe('Renamed A');
    expect(editor.draft?.urlTemplate).toBe('https://unsaved-edit.test');
    expect(editor.draft?.body?.content).toBe('{"draft":true}');
    expect(editor.isDirty).toBe(true);
    expect(editor.dirtyDraftsById['req-a']?.sourceRelativePath).toBe('collections/renamed-a.request.json');
    expect(useWorkspaceStore.getState().selectedRequestPath).toBe('collections/renamed-a.request.json');
  });

  it('keeps selectedRequestPath synced when active request is externally renamed by file watcher', async () => {
    const reqA = createPersistedRequest('req-a', 'Request A', 'collections/a.request.json');
    const initialSnapshot = createWorkspaceSnapshot([reqA]);
    const movedReqA = createPersistedRequest('req-a', 'Request A', 'collections/moved-a.request.json');
    const nextSnapshot = createWorkspaceSnapshot([movedReqA]);

    useWorkspaceStore.setState({
      workspace: initialSnapshot,
      selectedRequestPath: reqA.relativePath,
    });
    useRequestEditorStore.getState().loadRequest(reqA);

    vi.spyOn(sendaClient.variables, 'inspect').mockResolvedValue({
      activeEnvironmentId: null,
      variables: [],
    });

    await useWorkspaceStore.getState().applyWorkspaceChanged({
      rootPath: initialSnapshot.rootPath,
      requiresFullReload: false,
      changedPaths: [reqA.relativePath, movedReqA.relativePath],
      snapshot: nextSnapshot,
    });

    expect(useRequestEditorStore.getState().sourceRelativePath).toBe('collections/moved-a.request.json');
    expect(useWorkspaceStore.getState().selectedRequestPath).toBe('collections/moved-a.request.json');
  });

  it('appends response body chunks and ignores stale chunks after switching response', async () => {
    const reqA = createPersistedRequest('req-a', 'Request A', 'collections/a.request.json');
    useRequestEditorStore.getState().loadRequest(reqA);

    const firstExec = createSuccessResult('exec-1', 'res-1', '');
    useRequestEditorStore.setState((state) => ({
      lastResult: firstExec,
      executionsByRequestId: {
        ...state.executionsByRequestId,
        'req-a': {
          activeExecutionId: null,
          isExecuting: false,
          lastResult: firstExec,
          loadedChunk: null,
          loadedBodyText: '',
          isLoadingChunk: false,
        },
      },
    }));

    let resolveSecondChunk!: (value: GetResponseBodyResultDto) => void;
    vi.spyOn(sendaClient.response, 'getBody')
      .mockResolvedValueOnce({
        responseId: 'res-1',
        isBinary: false,
        totalBytes: 10,
        totalLength: 10,
        offset: 0,
        returnedLength: 5,
        hasMore: true,
        textContent: 'hello',
      })
      .mockImplementationOnce(
        () =>
          new Promise<GetResponseBodyResultDto>((resolve) => {
            resolveSecondChunk = resolve;
          }),
      );

    await useRequestEditorStore.getState().loadResponseBodyChunk('res-1', 0, 5, false);
    expect(useRequestEditorStore.getState().loadedBodyText).toBe('hello');
    expect(useRequestEditorStore.getState().loadedChunk?.hasMore).toBe(true);

    // Start appending second chunk, then supersede with a different response before it resolves.
    const appendPromise = useRequestEditorStore.getState().loadResponseBodyChunk('res-1', 5, 5, true);

    const secondExec = createSuccessResult('exec-2', 'res-2', '{"newer":true}');
    useRequestEditorStore.setState((state) => ({
      lastResult: secondExec,
      loadedChunk: null,
      loadedBodyText: '',
      executionsByRequestId: {
        ...state.executionsByRequestId,
        'req-a': {
          activeExecutionId: null,
          isExecuting: false,
          lastResult: secondExec,
          loadedChunk: null,
          loadedBodyText: '',
          isLoadingChunk: false,
        },
      },
    }));

    resolveSecondChunk({
      responseId: 'res-1',
      isBinary: false,
      totalBytes: 10,
      totalLength: 10,
      offset: 5,
      returnedLength: 5,
      hasMore: false,
      textContent: 'world',
    });
    await appendPromise;

    // Stale chunk for res-1 must not overwrite res-2 state.
    expect(useRequestEditorStore.getState().lastResult?.response?.responseId).toBe('res-2');
    expect(useRequestEditorStore.getState().loadedBodyText).toBe('');
    expect(useRequestEditorStore.getState().loadedChunk).toBeNull();
  });

  it('deduplicates concurrent bootstrap calls (StrictMode guard)', async () => {
    const spy = vi.spyOn(sendaClient.app, 'getBootstrap').mockResolvedValue({
      platform: 'win32',
      globalConfig: { variables: [], recentWorkspaces: [] },
      activeWorkspace: null,
    });
    vi.spyOn(sendaClient.variables, 'inspect').mockResolvedValue({
      activeEnvironmentId: null,
      variables: [],
    });

    await Promise.all([
      useWorkspaceStore.getState().bootstrap(),
      useWorkspaceStore.getState().bootstrap(),
    ]);

    expect(spy).toHaveBeenCalledTimes(1);
  });
});

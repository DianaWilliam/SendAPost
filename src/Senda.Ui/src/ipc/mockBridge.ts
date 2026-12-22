import type { IBackendBridge, InvokeOptions } from './photinoBridge';
import {
  IpcErrorCodes,
  IpcEventNames,
  RpcClientError,
  type BootstrapDto,
  type CancelExecutionParams,
  type CancelRunParams,
  type CancelTerminalCommandParams,
  type DeleteEnvironmentParams,
  type DeleteRequestParams,
  type ExecuteRequestParams,
  type ExecuteRequestResultDto,
  type ExecuteTerminalCommandParams,
  type ExportCurlParams,
  type ExportCurlResultDto,
  type ExportRunReportParams,
  type ExtractToRuntimeParams,
  type ExtractToRuntimeResultDto,
  type GetRunSnapshotParams,
  type GetRunSnapshotResultDto,
  type GitStatusResultDto,
  type GlobalConfigDto,
  type ImportCurlParams,
  type ImportCurlResultDto,
  type InitializeWorkspaceParams,
  type InspectResponseParams,
  type InspectResponseResultDto,
  type InspectVariablesParams,
  type InspectVariablesResultDto,
  type IpcEventMap,
  type IpcEventName,
  type JsonValueKind,
  type LoadHistoryEntryDto,
  type LoadTestCompletedEventDto,
  type LoadTestLiveSnapshotDto,
  type LoadTestSummaryDto,
  type LoadTestTickEventDto,
  type LoadTimeSeriesPointDto,
  type MoveOrRenameRequestParams,
  type OpenInExplorerParams,
  type OpenWorkspaceParams,
  type RemoveRecentWorkspaceParams,
  type SaveAppSettingsParams,
  type PersistedEnvironmentDto,
  type PersistedFolderDto,
  type PersistedLoadScenarioDto,
  type PersistedRequestDto,
  type DeleteLoadHistoryEntryParams,
  type DeleteLoadScenarioParams,
  type ExportLoadReportParams,
  type GetLoadTestSnapshotParams,
  type SaveLoadScenarioParams,
  type StartLoadTestParams,
  type CancelLoadTestParams,
  type PickDirectoryParams,
  type PreviewDataFileParams,
  type PreviewDataFileResultDto,
  type PreviewResolveParams,
  type ProjectTableParams,
  type ProjectTableResultDto,
  type QueryJsonPathParams,
  type QueryJsonPathResultDto,
  type RemoveRuntimeVariableParams,
  type RequestDto,
  type RevealSecretParams,
  type RpcMethod,
  type RpcMethodMap,
  type RunnerAssertionResultDto,
  type RunnerAssertionRuleDto,
  type RunnerEventItemDto,
  type RunnerExtractionResultDto,
  type RunnerExtractionRuleDto,
  type RunnerProgressDto,
  type RunnerRunStatus,
  type RunnerStepOutcomeDto,
  type RunnerSummaryDto,
  type SaveEnvironmentParams,
  type SaveFolderParams,
  type SaveGlobalConfigParams,
  type SaveRequestParams,
  type SaveWorkspaceConfigParams,
  type SetActiveEnvironmentParams,
  type SetRuntimeVariableParams,
  type StartRunParams,
  type TabularCellDto,
  type TabularColumnDto,
  type TabularRowDto,
  type TabularSourceCandidateDto,
  type VariableItemDto,
  type WorkspaceSnapshotDto,
} from './types';

function cloneValue<T>(value: T): T {
  return structuredClone(value);
}

function slugify(value: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'item';
}

function createDemoWorkspace(rootPath = '/mock/senda-demo'): WorkspaceSnapshotDto {
  return {
    rootPath,
    config: {
      id: 'ws-demo',
      name: 'Demo API Workspace',
      variables: [
        { key: 'apiVersion', value: 'v1', isSecret: false, hasValue: true, enabled: true },
        { key: 'appName', value: 'SendAPost Mock', isSecret: false, hasValue: true, enabled: true },
      ],
    },
    activeEnvironmentId: 'env-dev',
    environments: [
      {
        relativePath: 'environments/development.env.json',
        environment: {
          id: 'env-dev',
          name: 'Development',
          variables: [
            { key: 'baseUrl', value: 'https://api.dev.senda.local', isSecret: false, hasValue: true, enabled: true },
            { key: 'apiToken', value: null, isSecret: true, hasValue: true, enabled: true },
          ],
        },
      },
      {
        relativePath: 'environments/production.env.json',
        environment: {
          id: 'env-prod',
          name: 'Production',
          variables: [
            { key: 'baseUrl', value: 'https://api.senda.local', isSecret: false, hasValue: true, enabled: true },
            { key: 'apiToken', value: null, isSecret: true, hasValue: true, enabled: true },
          ],
        },
      },
    ],
    folders: [
      {
        relativePath: 'collections/auth/_folder.json',
        folder: {
          id: 'folder-auth',
          name: 'Auth',
          relativePath: 'auth',
          itemOrder: ['login.request.json'],
        },
      },
      {
        relativePath: 'collections/users/_folder.json',
        folder: {
          id: 'folder-users',
          name: 'Users',
          relativePath: 'users',
          itemOrder: ['list-users.request.json'],
        },
      },
    ],
    requests: [
      {
        relativePath: 'collections/auth/login.request.json',
        request: {
          id: 'req-login',
          name: 'Login',
          method: 'POST',
          urlTemplate: '{{baseUrl}}/{{apiVersion}}/auth/login',
          queryParams: [],
          headers: [
            { key: 'Content-Type', value: 'application/json', enabled: true },
            { key: 'X-App', value: '{{appName}}', enabled: true },
          ],
          body: {
            type: 'json',
            content: '{\n  "email": "dev@senda.local",\n  "password": "secret"\n}',
          },
        },
      },
      {
        relativePath: 'collections/users/list-users.request.json',
        request: {
          id: 'req-list-users',
          name: 'List Users',
          method: 'GET',
          urlTemplate: '{{baseUrl}}/{{apiVersion}}/users',
          queryParams: [
            { key: 'page', value: '1', enabled: true },
            { key: 'limit', value: '20', enabled: true },
          ],
          headers: [
            { key: 'Authorization', value: 'Bearer {{apiToken}}', enabled: true },
          ],
          body: { type: 'none' },
        },
      },
      {
        relativePath: 'collections/get-health.request.json',
        request: {
          id: 'req-health',
          name: 'Get Health',
          method: 'GET',
          urlTemplate: '{{baseUrl}}/health',
          queryParams: [],
          headers: [],
          body: { type: 'none' },
        },
      },
    ],
    loadScenarios: [],
    diagnostics: [],
  };
}

export class MockBackendBridge implements IBackendBridge {
  readonly mode = 'mock' as const;

  private globalConfig: GlobalConfigDto = {
    variables: [
      { key: 'globalUserAgent', value: 'SendAPost-Mock/0.1', isSecret: false, hasValue: true, enabled: true },
    ],
    recentWorkspaces: [
      {
        name: 'Demo API Workspace',
        rootPath: '/mock/senda-demo',
        lastOpenedAtUtc: new Date().toISOString(),
      },
      {
        name: 'Billing Service',
        rootPath: '/mock/billing-api',
        lastOpenedAtUtc: new Date(Date.now() - 86_400_000).toISOString(),
      },
    ],
    lastActiveWorkspacePath: '/mock/senda-demo',
  };

  private workspace: WorkspaceSnapshotDto | null = createDemoWorkspace();
  private readonly runtimeVariables = new Map<string, { value: string; isSecret: boolean }>();
  private readonly secretStore = new Map<string, string>([
    ['env-dev:apiToken', 'mock-dev-secret-token'],
    ['env-prod:apiToken', 'mock-prod-secret-token'],
  ]);
  private readonly responseBodies = new Map<string, string>();
  private readonly activeExecutions = new Map<string, () => void>();
  private readonly mockRuns = new Map<string, MockRunState>();
  private activeMockRun: { runId: string; cancel: () => void } | null = null;
  private activeMockLoadTest: { runId: string; cancel: () => void } | null = null;
  private readonly mockLoadTests = new Map<string, { status: string; elapsedSeconds: number; totalDurationSeconds: number; timeSeries: LoadTimeSeriesPointDto[]; liveSnapshot: LoadTestLiveSnapshotDto | null; summary: LoadTestSummaryDto | null }>();
  private mockLoadHistory: LoadHistoryEntryDto[] = [];
  private activeMockTerminal: { commandId: string; cancel: () => void } | null = null;
  private readonly listeners = new Map<string, Set<(payload: unknown) => void>>();
  private responseSeq = 1;
  private runSeq = 1;

  async invoke<M extends RpcMethod>(
    method: M,
    params?: RpcMethodMap[M]['params'],
    _options?: InvokeOptions,
  ): Promise<RpcMethodMap[M]['result']> {
    const result = await this.dispatch(method, params);
    return cloneValue(result) as RpcMethodMap[M]['result'];
  }

  subscribe<E extends IpcEventName>(
    event: E,
    listener: (payload: IpcEventMap[E]) => void,
  ): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }

    const wrapped = listener as (payload: unknown) => void;
    set.add(wrapped);
    return () => {
      this.listeners.get(event)?.delete(wrapped);
    };
  }

  dispose(): void {
    for (const cancel of this.activeExecutions.values()) {
      cancel();
    }
    this.activeExecutions.clear();
    if (this.activeMockRun) {
      this.activeMockRun.cancel();
      this.activeMockRun = null;
    }
    if (this.activeMockTerminal) {
      this.activeMockTerminal.cancel();
      this.activeMockTerminal = null;
    }
    this.listeners.clear();
  }

  private async dispatch(method: RpcMethod, params: unknown): Promise<unknown> {
    switch (method) {
      case 'app.getBootstrap': {
        if (!this.workspace && this.globalConfig.lastActiveWorkspacePath) {
          this.workspace = createDemoWorkspace(this.globalConfig.lastActiveWorkspacePath);
        }
        const bootstrap: BootstrapDto = {
          platform: 'browser-mock',
          globalConfig: this.globalConfig,
          activeWorkspace: this.workspace,
        };
        return bootstrap;
      }

      case 'global.saveConfig': {
        const input = params as SaveGlobalConfigParams;
        const normalizedVars = this.preserveSecretValues(
          input.config.variables,
          this.globalConfig.variables,
          'global',
        );
        this.globalConfig = {
          variables: normalizedVars,
          recentWorkspaces: input.replaceRecentWorkspaces
            ? input.config.recentWorkspaces
            : this.globalConfig.recentWorkspaces,
          lastActiveWorkspacePath: this.globalConfig.lastActiveWorkspacePath,
        };
        return this.globalConfig;
      }

      case 'workspace.pickDirectory': {
        const input = (params ?? {}) as PickDirectoryParams;
        return {
          selectedPath: input.defaultPath?.trim() || '/mock/senda-demo',
        };
      }

      case 'workspace.init': {
        const input = params as InitializeWorkspaceParams;
        const fresh: WorkspaceSnapshotDto = {
          rootPath: input.rootPath.trim(),
          config: {
            id: crypto.randomUUID(),
            name: input.workspaceName.trim(),
            variables: [],
          },
          activeEnvironmentId: null,
          environments: [],
          folders: [],
          requests: [],
          diagnostics: [],
        };
        this.workspace = fresh;
        this.recordRecent(fresh.config.name, fresh.rootPath);
        return fresh;
      }

      case 'workspace.open': {
        const input = params as OpenWorkspaceParams;
        const rootPath = input.rootPath.trim();
        this.workspace = createDemoWorkspace(rootPath);
        this.recordRecent(this.workspace.config.name, rootPath);
        return this.workspace;
      }

      case 'workspace.getSnapshot':
        return this.workspace;

      case 'workspace.close':
        this.workspace = null;
        this.globalConfig.lastActiveWorkspacePath = null;
        this.runtimeVariables.clear();
        if (this.activeMockRun) {
          this.activeMockRun.cancel();
        }
        if (this.activeMockTerminal) {
          this.activeMockTerminal.cancel();
        }
        return { closed: true };

      case 'workspace.saveConfig': {
        const ws = this.requireWorkspace();
        const input = params as SaveWorkspaceConfigParams;
        const normalizedVars = this.preserveSecretValues(
          input.config.variables,
          ws.config.variables,
          'workspace',
        );
        ws.config = {
          ...cloneValue(input.config),
          variables: normalizedVars,
        };
        return ws;
      }

      case 'workspace.removeRecent': {
        const input = params as RemoveRecentWorkspaceParams;
        const target = input.rootPath.trim().toLowerCase();
        this.globalConfig.recentWorkspaces = this.globalConfig.recentWorkspaces.filter(
          (entry) => entry.rootPath.trim().toLowerCase() !== target,
        );
        return cloneValue(this.globalConfig);
      }

      case 'workspace.clearRecent':
        this.globalConfig.recentWorkspaces = [];
        return cloneValue(this.globalConfig);

      case 'workspace.openInExplorer': {
        const input = (params as OpenInExplorerParams | undefined) ?? {};
        const targetPath = input.rootPath ?? this.workspace?.rootPath ?? '';
        return { opened: Boolean(targetPath), path: targetPath };
      }

      case 'settings.save': {
        const input = params as SaveAppSettingsParams;
        this.globalConfig.settings = cloneValue(input.settings);
        return cloneValue(this.globalConfig);
      }

      case 'environment.save': {
        const ws = this.requireWorkspace();
        const input = params as SaveEnvironmentParams;
        const existingIndex = ws.environments.findIndex(
          (item) =>
            item.relativePath === input.existingRelativePath ||
            item.environment.id === input.environment.id,
        );

        const normalizedVars = this.preserveSecretValues(
          input.environment.variables,
          existingIndex >= 0 ? ws.environments[existingIndex].environment.variables : undefined,
          input.environment.id,
        );

        const relativePath =
          input.existingRelativePath ||
          (existingIndex >= 0
            ? ws.environments[existingIndex].relativePath
            : `environments/${slugify(input.environment.name)}.env.json`);

        const persisted: PersistedEnvironmentDto = {
          relativePath,
          environment: {
            ...cloneValue(input.environment),
            variables: normalizedVars,
          },
        };

        if (existingIndex >= 0) {
          ws.environments[existingIndex] = persisted;
        } else {
          ws.environments.push(persisted);
        }

        return { relativePath, snapshot: ws };
      }

      case 'environment.delete': {
        const ws = this.requireWorkspace();
        const input = params as DeleteEnvironmentParams;
        ws.environments = ws.environments.filter((item) => item.relativePath !== input.relativePath);
        if (ws.activeEnvironmentId && !ws.environments.some((e) => e.environment.id === ws.activeEnvironmentId)) {
          ws.activeEnvironmentId = null;
        }
        return { deleted: true, snapshot: ws };
      }

      case 'environment.setActive': {
        const ws = this.requireWorkspace();
        const input = params as SetActiveEnvironmentParams;
        if (input.environmentId) {
          const exists = ws.environments.some((e) => e.environment.id === input.environmentId);
          if (!exists) {
            throw new RpcClientError(
              IpcErrorCodes.NotFound,
              `Environment '${input.environmentId}' was not found.`,
            );
          }
        }
        ws.activeEnvironmentId = input.environmentId ?? null;
        return { activeEnvironmentId: ws.activeEnvironmentId };
      }

      case 'request.save': {
        const ws = this.requireWorkspace();
        const input = params as SaveRequestParams;
        const folderPrefix = input.folderRelativePath?.trim().replace(/^collections\/?/, '').replace(/^\/+|\/+$/g, '');
        const existingIndex = ws.requests.findIndex(
          (item) =>
            (input.existingRelativePath && item.relativePath === input.existingRelativePath) ||
            item.request.id === input.request.id,
        );

        const relativePath =
          input.existingRelativePath ||
          (existingIndex >= 0
            ? ws.requests[existingIndex].relativePath
            : folderPrefix
              ? `collections/${folderPrefix}/${slugify(input.request.name)}.request.json`
              : `collections/${slugify(input.request.name)}.request.json`);

        const persisted: PersistedRequestDto = {
          relativePath,
          request: cloneValue(input.request),
        };

        if (existingIndex >= 0) {
          ws.requests[existingIndex] = persisted;
        } else {
          ws.requests.push(persisted);
        }

        return { relativePath, snapshot: ws };
      }

      case 'request.delete': {
        const ws = this.requireWorkspace();
        const input = params as DeleteRequestParams;
        ws.requests = ws.requests.filter((item) => item.relativePath !== input.relativePath);
        return { deleted: true, snapshot: ws };
      }

      case 'request.moveOrRename': {
        const ws = this.requireWorkspace();
        const input = params as MoveOrRenameRequestParams;
        const item = ws.requests.find((r) => r.relativePath === input.currentRelativePath);
        if (!item) {
          throw new RpcClientError(
            IpcErrorCodes.NotFound,
            `Request '${input.currentRelativePath}' was not found.`,
          );
        }

        const folder = input.targetFolderRelativePath?.trim().replace(/^collections\/?/, '').replace(/^\/+|\/+$/g, '');
        const fileName = `${slugify(input.newFileBaseName)}.request.json`;
        const nextPath = folder ? `collections/${folder}/${fileName}` : `collections/${fileName}`;
        item.relativePath = nextPath;
        return { relativePath: nextPath, snapshot: ws };
      }

      case 'folder.save': {
        const ws = this.requireWorkspace();
        const input = params as SaveFolderParams;
        const normalizedRel = input.folder.relativePath
          .trim()
          .replace(/^collections\/?/, '')
          .replace(/^\/+|\/+$/g, '');

        const persistedPath = normalizedRel
          ? `collections/${normalizedRel}/_folder.json`
          : 'collections/_folder.json';

        const persisted: PersistedFolderDto = {
          relativePath: persistedPath,
          folder: {
            ...cloneValue(input.folder),
            relativePath: normalizedRel,
          },
        };

        const idx = ws.folders.findIndex((f) => f.relativePath === persistedPath || f.folder.id === input.folder.id);
        if (idx >= 0) {
          ws.folders[idx] = persisted;
        } else {
          ws.folders.push(persisted);
        }

        return { relativePath: persistedPath, snapshot: ws };
      }

      case 'variables.inspect': {
        const input = (params ?? {}) as InspectVariablesParams;
        return this.inspectVariables(input.environmentId ?? this.workspace?.activeEnvironmentId ?? null);
      }

      case 'variables.setRuntime': {
        const input = params as SetRuntimeVariableParams;
        this.runtimeVariables.set(input.key, {
          value: input.value,
          isSecret: Boolean(input.isSecret),
        });
        return { updated: true };
      }

      case 'variables.removeRuntime': {
        const input = params as RemoveRuntimeVariableParams;
        return { removed: this.runtimeVariables.delete(input.key) };
      }

      case 'variables.clearRuntime':
        this.runtimeVariables.clear();
        return { cleared: true };

      case 'secrets.reveal': {
        const input = params as RevealSecretParams;
        const scopeKey =
          input.scope === 'environment'
            ? `${input.environmentId ?? ''}:${input.key}`
            : `${input.scope}:${input.key}`;
        return { value: this.secretStore.get(scopeKey) ?? null };
      }

      case 'request.previewResolve': {
        const input = params as PreviewResolveParams;
        const revealSecrets = Boolean(input.revealSecrets);
        const resolved = this.resolveRequestMock(
          input.request,
          input.environmentId ?? null,
          revealSecrets,
        );
        const hasMaskedSecrets = !revealSecrets && resolved.resolvedVars.some((v) => v.isSecret);
        return {
          isSuccess: resolved.unresolved.length === 0 && Boolean(resolved.url),
          method: input.request.method ?? 'GET',
          resolvedUrl: resolved.url,
          resolvedHeaders: resolved.headers,
          errorMessage: resolved.unresolved.length > 0 ? `Unresolved variables: ${resolved.unresolved.join(', ')}` : null,
          resolutionReport: {
            resolvedVariables: resolved.resolvedVars,
            unresolvedVariables: resolved.unresolved,
            cyclicVariables: [],
            maxDepthExceededVariables: [],
            hasWarnings: resolved.unresolved.length > 0,
          },
          hasMaskedSecrets,
        };
      }

      case 'request.execute':
        return this.executeMockRequest(params as ExecuteRequestParams);

      case 'request.cancel': {
        const input = params as CancelExecutionParams;
        const cancel = this.activeExecutions.get(input.executionId);
        if (!cancel) {
          return { canceled: false };
        }
        cancel();
        return { canceled: true };
      }

      case 'request.importCurl':
        return this.importMockCurl(params as ImportCurlParams);

      case 'request.exportCurl':
        return this.exportMockCurl(params as ExportCurlParams);

      case 'response.getBody': {
        const input = params as { responseId: string; offset?: number; maxLength?: number | null };
        const full = this.responseBodies.get(input.responseId);
        if (full === undefined) {
          throw new RpcClientError(IpcErrorCodes.NotFound, `Response '${input.responseId}' was not found.`);
        }
        const offset = input.offset ?? 0;
        const maxLength = input.maxLength ?? 262144;
        const slice = full.slice(offset, offset + maxLength);
        return {
          responseId: input.responseId,
          isBinary: false,
          totalBytes: full.length,
          totalLength: full.length,
          offset,
          returnedLength: slice.length,
          hasMore: offset + slice.length < full.length,
          textContent: slice,
          base64Content: null,
        };
      }

      case 'response.inspect':
        return this.inspectMockResponse(params as InspectResponseParams);

      case 'response.queryJsonPath':
        return this.queryMockJsonPath(params as QueryJsonPathParams);

      case 'response.projectTable':
        return this.projectMockTable(params as ProjectTableParams);

      case 'response.extractToRuntime':
        return this.extractMockToRuntime(params as ExtractToRuntimeParams);

      case 'runner.pickDataFile':
        return { selectedPath: '/mock/data/users.json' };

      case 'runner.previewDataFile':
        return this.previewMockDataFile(params as PreviewDataFileParams);

      case 'runner.start':
        return this.startMockRun(params as StartRunParams);

      case 'runner.cancel':
        return this.cancelMockRun(params as CancelRunParams);

      case 'runner.getRunSnapshot':
        return this.getMockRunSnapshot(params as GetRunSnapshotParams);

      case 'runner.exportReport':
        return this.exportMockRunReport(params as ExportRunReportParams);

      case 'terminal.execute':
        return this.executeMockTerminalCommand(params as ExecuteTerminalCommandParams);

      case 'terminal.cancel':
        return this.cancelMockTerminalCommand(params as CancelTerminalCommandParams);

      case 'terminal.getGitStatus':
        this.requireWorkspace();
        return {
          isGitRepository: true,
          branch: 'main',
          ahead: 1,
          behind: 0,
          stagedCount: 0,
          unstagedCount: 2,
          untrackedCount: 1,
          isDetached: false,
        } satisfies GitStatusResultDto;

      case 'loadTest.start':
        return this.startMockLoadTest(params as StartLoadTestParams);

      case 'loadTest.cancel':
        return this.cancelMockLoadTest(params as CancelLoadTestParams);

      case 'loadTest.getSnapshot': {
        const query = params as GetLoadTestSnapshotParams;
        const found = this.mockLoadTests.get(query.runId);
        if (!found) {
          throw new RpcClientError(IpcErrorCodes.NotFound, `Load test '${query.runId}' was not found.`);
        }
        return { runId: query.runId, ...found, activeVus: 0, targetVus: 0 };
      }

      case 'loadTest.exportReport': {
        const req = params as ExportLoadReportParams;
        return {
          exported: true,
          outputPath: `/mock/reports/senda-load-${req.runId.slice(0, 8)}.${req.format ?? 'json'}`,
          format: req.format ?? 'json',
        };
      }

      case 'loadTest.saveScenario': {
        const ws = this.requireWorkspace();
        const req = params as SaveLoadScenarioParams;
        const relativePath = req.existingRelativePath?.trim() || `load-tests/${slugify(req.scenario.name)}.load.json`;
        const list: PersistedLoadScenarioDto[] = [...(ws.loadScenarios ?? [])];
        const idx = list.findIndex((s) => s.relativePath === relativePath || s.scenario.id === req.scenario.id);
        const item: PersistedLoadScenarioDto = { relativePath, scenario: cloneValue(req.scenario) };
        if (idx >= 0) {
          list[idx] = item;
        } else {
          list.push(item);
        }
        ws.loadScenarios = list;
        this.emitWorkspaceChanged([relativePath]);
        return { relativePath, scenario: cloneValue(req.scenario) };
      }

      case 'loadTest.deleteScenario': {
        const ws = this.requireWorkspace();
        const req = params as DeleteLoadScenarioParams;
        ws.loadScenarios = (ws.loadScenarios ?? []).filter((s) => s.relativePath !== req.relativePath);
        this.emitWorkspaceChanged([req.relativePath]);
        return { deleted: true };
      }

      case 'loadTest.getHistory':
        return { entries: cloneValue(this.mockLoadHistory) };

      case 'loadTest.deleteHistoryEntry': {
        const req = params as DeleteLoadHistoryEntryParams;
        const before = this.mockLoadHistory.length;
        this.mockLoadHistory = this.mockLoadHistory.filter((h) => h.id !== req.entryId);
        return { deleted: this.mockLoadHistory.length < before };
      }

      case 'loadTest.clearHistory':
        this.mockLoadHistory = [];
        return { cleared: true };

      default:
        throw new RpcClientError(IpcErrorCodes.MethodNotFound, `Unknown mock method '${String(method)}'.`);
    }
  }

  private requireWorkspace(): WorkspaceSnapshotDto {
    if (!this.workspace) {
      throw new RpcClientError(IpcErrorCodes.WorkspaceNotOpen, 'No workspace is currently open.');
    }
    return this.workspace;
  }

  private recordRecent(name: string, rootPath: string): void {
    const next = [
      { name, rootPath, lastOpenedAtUtc: new Date().toISOString() },
      ...this.globalConfig.recentWorkspaces.filter((r) => r.rootPath !== rootPath),
    ].slice(0, 10);
    this.globalConfig.recentWorkspaces = next;
    this.globalConfig.lastActiveWorkspacePath = rootPath;
  }

  private preserveSecretValues(
    incoming: VariableItemDto[],
    existing: VariableItemDto[] | undefined,
    scopeId: string,
  ): VariableItemDto[] {
    return incoming.map((item) => {
      if (!item.isSecret) {
        return { ...item, hasValue: Boolean(item.value) };
      }

      const secretKey = `${scopeId}:${item.key}`;
      if (item.value !== null && item.value !== undefined) {
        if (item.value === '') {
          this.secretStore.delete(secretKey);
          return { ...item, value: null, hasValue: false };
        }
        this.secretStore.set(secretKey, item.value);
        return { ...item, value: null, hasValue: true };
      }

      const prev = existing?.find((e) => e.key === item.key);
      return { ...item, value: null, hasValue: Boolean(prev?.hasValue || this.secretStore.has(secretKey)) };
    });
  }

  private inspectVariables(environmentId: string | null): InspectVariablesResultDto {
    const inspected = new Map<
      string,
      {
        key: string;
        effectiveLayer: string;
        isSecret: boolean;
        previewValue: string;
        layers: Array<{ layer: string; isSecret: boolean; previewValue: string }>;
      }
    >();

    const record = (layer: string, key: string, value: string | null, isSecret: boolean, hasValue: boolean) => {
      const preview = isSecret ? (hasValue ? '••••••' : '') : (value ?? '');
      const existing = inspected.get(key) ?? {
        key,
        effectiveLayer: layer,
        isSecret,
        previewValue: preview,
        layers: [],
      };
      existing.effectiveLayer = layer;
      existing.isSecret = isSecret;
      existing.previewValue = preview;
      existing.layers.push({ layer, isSecret, previewValue: preview });
      inspected.set(key, existing);
    };

    for (const v of this.globalConfig.variables) {
      if (v.enabled !== false && v.key) {
        record('Global', v.key, v.value, Boolean(v.isSecret), Boolean(v.hasValue ?? v.value));
      }
    }

    if (this.workspace) {
      for (const v of this.workspace.config.variables) {
        if (v.enabled !== false && v.key) {
          record('Workspace', v.key, v.value, Boolean(v.isSecret), Boolean(v.hasValue ?? v.value));
        }
      }

      const env = this.workspace.environments.find((e) => e.environment.id === environmentId);
      if (env) {
        for (const v of env.environment.variables) {
          if (v.enabled !== false && v.key) {
            record('Environment', v.key, v.value, Boolean(v.isSecret), Boolean(v.hasValue ?? v.value));
          }
        }
      }
    }

    for (const [key, entry] of this.runtimeVariables.entries()) {
      record('Runtime', key, entry.value, entry.isSecret, Boolean(entry.value));
    }

    return {
      activeEnvironmentId: environmentId,
      variables: Array.from(inspected.values()).sort((a, b) => a.key.localeCompare(b.key)),
    };
  }

  private resolveRequestMock(
    request: RequestDto,
    environmentId: string | null,
    revealSecrets = false,
  ) {
    const inspected = this.inspectVariables(environmentId);
    const varMap = new Map(inspected.variables.map((v) => [v.key, v]));
    const unresolved = new Set<string>();
    const resolvedVars = new Map<string, { key: string; sourceLayer: string; isSecret: boolean; preview: string | null }>();

    const getSecretValue = (key: string, layer: string): string | null => {
      if (layer === 'environment' && environmentId) {
        return this.secretStore.get(`env:${environmentId}:${key}`) ?? null;
      }
      return this.secretStore.get(`ws:${key}`) ?? null;
    };

    const interpolate = (input: string): string =>
      input.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key: string) => {
        const found = varMap.get(key);
        if (!found) {
          unresolved.add(key);
          return `{{${key}}}`;
        }
        resolvedVars.set(key, {
          key,
          sourceLayer: found.effectiveLayer,
          isSecret: found.isSecret,
          preview: found.previewValue,
        });
        if (!found.isSecret) {
          return found.previewValue;
        }
        if (revealSecrets) {
          return getSecretValue(key, found.effectiveLayer) ?? found.previewValue;
        }
        return '***';
      });

    const baseUrl = interpolate(request.urlTemplate);
    const enabledParams = (request.queryParams ?? []).filter((p) => p.enabled !== false && p.key.trim());
    let finalUrl = baseUrl;
    if (enabledParams.length > 0) {
      const qs = enabledParams
        .map((p) => `${encodeURIComponent(interpolate(p.key))}=${encodeURIComponent(interpolate(p.value))}`)
        .join('&');
      finalUrl += (finalUrl.includes('?') ? '&' : '?') + qs;
    }

    const headers = (request.headers ?? [])
      .filter((h) => h.enabled !== false && h.key.trim())
      .map((h) => ({
        key: interpolate(h.key),
        value: interpolate(h.value),
        enabled: true,
      }));

    if (request.body?.content) {
      interpolate(request.body.content);
    }

    return {
      url: finalUrl,
      headers,
      unresolved: Array.from(unresolved),
      resolvedVars: Array.from(resolvedVars.values()),
    };
  }

  private importMockCurl(params: ImportCurlParams): ImportCurlResultDto {
    const raw = (params.curlCommand ?? '').trim();
    if (!raw) {
      return {
        isSuccess: false,
        request: null,
        warnings: [],
        errorMessage: 'cURL command cannot be empty.',
      };
    }

    const tokens = tokenizeMockCurl(raw);
    let idx = tokens[0] === '$' && tokens.length > 1 ? 1 : 0;
    if (tokens[idx] && /^(?:.*[/\\])?curl(?:\.exe)?$/i.test(tokens[idx])) {
      idx++;
    }

    let method: string | null = null;
    let url = '';
    let useGet = false;
    let verifySsl = true;
    let followRedirects = false;
    let hasTransportFlag = false;
    const headers: Array<{ key: string; value: string; enabled: boolean }> = [];
    const dataParts: string[] = [];
    const formParts: Array<{ kind: 'text' | 'file'; name: string; value?: string; filePath?: string; enabled: boolean }> = [];
    const warnings: string[] = [];

    for (let i = idx; i < tokens.length; i++) {
      const token = tokens[i];
      if ((token === '-X' || token === '--request') && i + 1 < tokens.length) {
        method = tokens[++i].toUpperCase();
      } else if (token === '--url' && i + 1 < tokens.length) {
        url = tokens[++i];
      } else if ((token === '-H' || token === '--header') && i + 1 < tokens.length) {
        const hdr = tokens[++i];
        const colon = hdr.indexOf(':');
        if (colon > 0) {
          headers.push({
            key: hdr.slice(0, colon).trim(),
            value: hdr.slice(colon + 1).trim(),
            enabled: true,
          });
        } else {
          warnings.push(`Ignored malformed header '${hdr}'.`);
        }
      } else if (
        (token === '-d' ||
          token === '--data' ||
          token === '--data-raw' ||
          token === '--data-binary' ||
          token === '--data-ascii' ||
          token === '--data-urlencode') &&
        i + 1 < tokens.length
      ) {
        dataParts.push(tokens[++i]);
      } else if ((token === '-F' || token === '--form' || token === '--form-string') && i + 1 < tokens.length) {
        const field = tokens[++i];
        const eq = field.indexOf('=');
        if (eq > 0) {
          const name = field.slice(0, eq).trim();
          const val = field.slice(eq + 1);
          if (token !== '--form-string' && val.startsWith('@')) {
            formParts.push({ kind: 'file', name, filePath: val.slice(1).split(';')[0], enabled: true });
          } else {
            formParts.push({ kind: 'text', name, value: val, enabled: true });
          }
        }
      } else if ((token === '-u' || token === '--user') && i + 1 < tokens.length) {
        const creds = tokens[++i];
        headers.push({ key: 'Authorization', value: `Basic ${btoa(creds)}`, enabled: true });
      } else if ((token === '-A' || token === '--user-agent') && i + 1 < tokens.length) {
        headers.push({ key: 'User-Agent', value: tokens[++i], enabled: true });
      } else if ((token === '-b' || token === '--cookie') && i + 1 < tokens.length) {
        headers.push({ key: 'Cookie', value: tokens[++i], enabled: true });
      } else if (token === '-G' || token === '--get') {
        useGet = true;
      } else if (token === '-k' || token === '--insecure') {
        hasTransportFlag = true;
        verifySsl = false;
      } else if (token === '-L' || token === '--location') {
        hasTransportFlag = true;
        followRedirects = true;
      } else if (
        token === '--compressed' ||
        token === '-s' ||
        token === '--silent' ||
        token === '-S' ||
        token === '-i' ||
        token === '-v'
      ) {
        // Ignored flags
      } else if (!token.startsWith('-') && !url) {
        url = token;
      }
    }

    if (!url) {
      return {
        isSuccess: false,
        request: null,
        warnings,
        errorMessage: 'No URL found in cURL command.',
      };
    }

    if (!url.includes('://') && !url.startsWith('{{')) {
      url = `https://${url}`;
    }

    const qIdx = url.indexOf('?');
    let baseUrl = url;
    const queryParams: Array<{ key: string; value: string; enabled: boolean }> = [];
    if (qIdx >= 0) {
      baseUrl = url.slice(0, qIdx);
      const qs = url.slice(qIdx + 1).split('#')[0];
      for (const pair of qs.split('&').filter(Boolean)) {
        const eq = pair.indexOf('=');
        if (eq >= 0) {
          queryParams.push({
            key: decodeURIComponent(pair.slice(0, eq).replace(/\+/g, ' ')),
            value: decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' ')),
            enabled: true,
          });
        } else {
          queryParams.push({ key: decodeURIComponent(pair), value: '', enabled: true });
        }
      }
    }

    let body: RequestDto['body'] = { type: 'none' };
    if (formParts.length > 0) {
      body = { type: 'multipart', parts: formParts };
    } else if (useGet && dataParts.length > 0) {
      for (const part of dataParts.join('&').split('&').filter(Boolean)) {
        const eq = part.indexOf('=');
        if (eq >= 0) {
          queryParams.push({ key: part.slice(0, eq), value: part.slice(eq + 1), enabled: true });
        }
      }
    } else if (dataParts.length > 0) {
      const combined = dataParts.join('&');
      const ct = headers.find((h) => h.key.toLowerCase() === 'content-type')?.value ?? '';
      if (ct.includes('x-www-form-urlencoded')) {
        body = {
          type: 'formUrlEncoded',
          fields: combined
            .split('&')
            .filter(Boolean)
            .map((p) => {
              const eq = p.indexOf('=');
              return {
                key: eq >= 0 ? p.slice(0, eq) : p,
                value: eq >= 0 ? p.slice(eq + 1) : '',
                enabled: true,
              };
            }),
        };
      } else {
        try {
          const parsed = JSON.parse(combined);
          body = { type: 'json', content: JSON.stringify(parsed, null, 2) };
        } catch {
          body = ct.includes('json')
            ? { type: 'json', content: combined }
            : { type: 'raw', content: combined, contentType: ct.split(';')[0].trim() || 'text/plain' };
        }
      }
    }

    const finalMethod = method ?? (body.type !== 'none' ? 'POST' : 'GET');
    const pathPart = baseUrl.replace(/^https?:\/\/[^/]+/, '').split('/').filter(Boolean).pop() ?? baseUrl;

    return {
      isSuccess: true,
      request: {
        id: crypto.randomUUID(),
        name: `${finalMethod} ${pathPart}`.slice(0, 80),
        method: finalMethod,
        urlTemplate: baseUrl,
        queryParams,
        headers,
        body,
        transport: hasTransportFlag ? { verifySsl, followRedirects } : null,
      },
      warnings,
      errorMessage: null,
    };
  }

  private exportMockCurl(params: ExportCurlParams): ExportCurlResultDto {
    const req = params.request;
    const mode = params.mode === 'template' ? 'template' : 'resolved';
    const format = params.format === 'powershell' ? 'powershell' : 'bash';
    const revealSecrets = Boolean(params.revealSecrets);
    const envId = params.environmentId ?? this.workspace?.activeEnvironmentId ?? null;

    const inspected = this.inspectVariables(envId);
    const varMap = new Map(inspected.variables.map((v) => [v.key, v]));
    const unresolved = new Set<string>();
    const resolvedVars = new Map<string, { key: string; sourceLayer: string; isSecret: boolean; preview: string | null }>();

    const lookupSecretValue = (key: string): string => {
      const runtime = this.runtimeVariables.get(key);
      if (runtime?.isSecret) {
        return runtime.value;
      }
      if (envId && this.secretStore.has(`${envId}:${key}`)) {
        return this.secretStore.get(`${envId}:${key}`) ?? '';
      }
      if (this.secretStore.has(`workspace:${key}`)) {
        return this.secretStore.get(`workspace:${key}`) ?? '';
      }
      if (this.secretStore.has(`global:${key}`)) {
        return this.secretStore.get(`global:${key}`) ?? '';
      }
      return '***';
    };

    const resolveStr = (input: string): string => {
      if (mode === 'template') {
        return input;
      }
      return input.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_m, rawKey: string) => {
        const key = rawKey.trim();
        const found = varMap.get(key);
        if (!found) {
          unresolved.add(key);
          return `{{${key}}}`;
        }
        resolvedVars.set(key, {
          key,
          sourceLayer: found.effectiveLayer,
          isSecret: found.isSecret,
          preview: found.previewValue,
        });
        if (found.isSecret) {
          return revealSecrets ? lookupSecretValue(key) : '***';
        }
        return found.previewValue;
      });
    };

    const quote = (val: string) =>
      format === 'powershell'
        ? `'${val.replace(/'/g, "''")}'`
        : `'${val.replace(/'/g, "'\\''")}'`;

    const method = (req.method ?? 'GET').toUpperCase();
    const lines: string[] = [];
    if (method !== 'GET' || (req.body?.type && req.body.type !== 'none')) {
      lines.push(`-X ${method}`);
    }
    if (req.transport?.verifySsl === false) {
      lines.push('-k');
    }
    if (req.transport?.followRedirects === true) {
      lines.push('-L');
    }

    let hasContentType = false;
    for (const h of req.headers ?? []) {
      if (h.enabled === false) {
        continue;
      }
      const k = resolveStr(h.key);
      const v = resolveStr(h.value);
      if (k.toLowerCase() === 'content-type') {
        hasContentType = true;
      }
      lines.push(`-H ${quote(`${k}: ${v}`)}`);
    }

    const bodyType = req.body?.type ?? 'none';
    if (bodyType === 'json') {
      if (!hasContentType) {
        lines.push(`-H ${quote('Content-Type: application/json')}`);
      }
      lines.push(`--data-raw ${quote(resolveStr(req.body?.content ?? ''))}`);
    } else if (bodyType === 'raw') {
      if (!hasContentType && req.body?.contentType) {
        lines.push(`-H ${quote(`Content-Type: ${resolveStr(req.body.contentType)}`)}`);
      }
      lines.push(`--data-raw ${quote(resolveStr(req.body?.content ?? ''))}`);
    } else if (bodyType === 'formUrlEncoded') {
      for (const f of req.body?.fields ?? []) {
        if (f.enabled === false) {
          continue;
        }
        lines.push(`--data-urlencode ${quote(`${resolveStr(f.key)}=${resolveStr(f.value)}`)}`);
      }
    } else if (bodyType === 'multipart') {
      for (const part of req.body?.parts ?? []) {
        if (part.enabled === false) {
          continue;
        }
        if (part.kind === 'file') {
          lines.push(`-F ${quote(`${resolveStr(part.name)}=@${resolveStr(part.filePath ?? '')}`)}`);
        } else {
          lines.push(`-F ${quote(`${resolveStr(part.name)}=${resolveStr(part.value ?? '')}`)}`);
        }
      }
    }

    let fullUrl = resolveStr(req.urlTemplate ?? '');
    const enabledParams = (req.queryParams ?? []).filter((p) => p.enabled !== false);
    if (enabledParams.length > 0) {
      const qs = enabledParams
        .map((p) => {
          const k = resolveStr(p.key);
          const v = resolveStr(p.value);
          return mode === 'resolved'
            ? `${encodeURIComponent(k)}=${encodeURIComponent(v)}`
            : `${k}=${v}`;
        })
        .join('&');
      fullUrl += (fullUrl.includes('?') ? '&' : '?') + qs;
    }

    lines.push(quote(fullUrl));

    const exe = format === 'powershell' ? 'curl.exe' : 'curl';
    const cont = format === 'powershell' ? ' `' : ' \\';
    const command =
      lines.length === 1
        ? `${exe} ${lines[0]}`
        : `${exe}${cont}\n${lines.map((l, i) => `  ${l}${i < lines.length - 1 ? cont : ''}`).join('\n')}`;

    const warnings: string[] = [];
    if (!fullUrl.trim()) {
      warnings.push('Request URL is empty.');
    }
    if (unresolved.size > 0) {
      warnings.push(`Unresolved variables: ${Array.from(unresolved).map((v) => `{{${v}}}`).join(', ')}`);
    }

    return {
      command,
      resolutionReport: {
        resolvedVariables: Array.from(resolvedVars.values()),
        unresolvedVariables: Array.from(unresolved),
        cyclicVariables: [],
        maxDepthExceededVariables: [],
        hasWarnings: unresolved.size > 0,
      },
      warnings,
    };
  }

  private executeMockRequest(params: ExecuteRequestParams): Promise<ExecuteRequestResultDto> {
    const executionId = params.executionId?.trim() || crypto.randomUUID();
    const resolved = this.resolveRequestMock(params.request, params.environmentId ?? this.workspace?.activeEnvironmentId ?? null);

    if (resolved.unresolved.length > 0 || !resolved.url.trim()) {
      return Promise.resolve({
        executionId,
        outcome: 'resolutionFailure',
        resolutionError: !resolved.url.trim()
          ? 'Request URL cannot be empty.'
          : `Unresolved variables: ${resolved.unresolved.join(', ')}`,
        resolvedUrlAttempt: resolved.url,
        resolutionReport: {
          resolvedVariables: resolved.resolvedVars,
          unresolvedVariables: resolved.unresolved,
          cyclicVariables: [],
          maxDepthExceededVariables: [],
          hasWarnings: true,
        },
      });
    }

    return new Promise((resolve) => {
      const timerId = setTimeout(() => {
        this.activeExecutions.delete(executionId);
        const responseId = `mock-res-${this.responseSeq++}`;
        const payload = {
          mock: true,
          method: params.request.method ?? 'GET',
          url: resolved.url,
          headers: resolved.headers,
          timestamp: new Date().toISOString(),
          data: [
            {
              id: 1,
              name: 'Ada Lovelace',
              role: 'Architect',
              active: true,
              profile: { department: 'Core Engine', level: 5 },
              tags: ['founder', 'math'],
            },
            {
              id: 2,
              name: 'Grace Hopper',
              role: 'Compiler Lead',
              active: true,
              profile: { department: 'Compilers', level: 5 },
              tags: ['cobol', 'systems'],
            },
            {
              id: 3,
              name: 'Margaret Hamilton',
              role: 'Flight Director',
              active: false,
              profile: { department: 'Reliability', level: 4 },
              tags: ['apollo'],
            },
          ],
        };
        const bodyText = JSON.stringify(payload, null, 2);
        this.responseBodies.set(responseId, bodyText);

        resolve({
          executionId,
          outcome: 'success',
          response: {
            responseId,
            statusCode: 200,
            reasonPhrase: 'OK',
            httpVersion: '1.1',
            headers: [
              { key: 'content-type', value: 'application/json; charset=utf-8' },
              { key: 'x-senda-mock', value: 'true' },
            ],
            contentType: 'application/json; charset=utf-8',
            mediaType: 'application/json',
            charset: 'utf-8',
            isBinary: false,
            bodyTruncated: false,
            bodyOmitted: false,
            bodyText,
            metrics: {
              startedAtUtc: new Date().toISOString(),
              timeToFirstByteMs: 112.4,
              totalDurationMs: 148.9,
              bodySizeBytes: bodyText.length,
              headersSizeBytes: 84,
            },
          },
          resolutionReport: {
            resolvedVariables: resolved.resolvedVars,
            unresolvedVariables: [],
            cyclicVariables: [],
            maxDepthExceededVariables: [],
            hasWarnings: false,
          },
        });
      }, 220);

      this.activeExecutions.set(executionId, () => {
        clearTimeout(timerId);
        this.activeExecutions.delete(executionId);
        resolve({
          executionId,
          outcome: 'transportFailure',
          failure: {
            kind: 'Canceled',
            message: 'Request execution was canceled.',
            detail: null,
          },
          resolutionReport: {
            resolvedVariables: resolved.resolvedVars,
            unresolvedVariables: [],
            cyclicVariables: [],
            maxDepthExceededVariables: [],
            hasWarnings: false,
          },
        });
      });
    });
  }

  emitWorkspaceChanged(changedPaths: string[] = []): void {
    if (!this.workspace) {
      return;
    }

    const listeners = this.listeners.get(IpcEventNames.WorkspaceChanged);
    if (!listeners) {
      return;
    }

    const payload = {
      rootPath: this.workspace.rootPath,
      requiresFullReload: false,
      changedPaths,
      snapshot: cloneValue(this.workspace),
    };

    for (const listener of [...listeners]) {
      listener(payload);
    }
  }

  private getRequiredResponseBody(responseId: string): string {
    const body = this.responseBodies.get(responseId);
    if (body === undefined) {
      throw new RpcClientError(IpcErrorCodes.NotFound, `Response '${responseId}' was not found.`);
    }
    return body;
  }

  private inspectMockResponse(params: InspectResponseParams): InspectResponseResultDto {
    const rawBody = this.getRequiredResponseBody(params.responseId);
    try {
      const parsed: unknown = JSON.parse(rawBody);
      const candidates = collectMockTableCandidates(parsed);
      return {
        responseId: params.responseId,
        isValidJson: true,
        bodyTruncated: false,
        rootKind: getMockValueKind(parsed),
        errorMessage: null,
        defaultTablePath: candidates[0]?.path ?? null,
        tableCandidates: candidates,
      };
    } catch (error) {
      return {
        responseId: params.responseId,
        isValidJson: false,
        bodyTruncated: false,
        rootKind: null,
        errorMessage: error instanceof Error ? error.message : 'Invalid JSON payload.',
        defaultTablePath: null,
        tableCandidates: [],
      };
    }
  }

  private queryMockJsonPath(params: QueryJsonPathParams): QueryJsonPathResultDto {
    const rawBody = this.getRequiredResponseBody(params.responseId);
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return {
        responseId: params.responseId,
        expression: params.expression,
        isSuccess: false,
        errorMessage: 'Response body is not valid JSON.',
        errorPosition: 0,
        totalMatches: 0,
        truncated: false,
        matches: [],
      };
    }

    const evaluated = evaluateMockJsonPath(parsed, params.expression);
    if (!evaluated.isSuccess) {
      return {
        responseId: params.responseId,
        expression: params.expression,
        isSuccess: false,
        errorMessage: evaluated.errorMessage,
        errorPosition: evaluated.errorPosition,
        totalMatches: 0,
        truncated: false,
        matches: [],
      };
    }

    const maxMatches = Math.max(1, params.maxMatches ?? 200);
    const totalMatches = evaluated.matches.length;
    const sliced = evaluated.matches.slice(0, maxMatches);

    return {
      responseId: params.responseId,
      expression: params.expression,
      isSuccess: true,
      errorMessage: null,
      errorPosition: null,
      totalMatches,
      truncated: totalMatches > maxMatches,
      matches: sliced.map((item) => ({
        normalizedPath: item.normalizedPath,
        kind: getMockValueKind(item.value),
        displayValue: formatMockDisplayValue(item.value),
        rawJson: formatMockRawJson(item.value),
      })),
    };
  }

  private projectMockTable(params: ProjectTableParams): ProjectTableResultDto {
    const rawBody = this.getRequiredResponseBody(params.responseId);
    const parsed: unknown = JSON.parse(rawBody);
    const candidates = collectMockTableCandidates(parsed);
    const sourcePath = params.sourcePath?.trim() || candidates[0]?.path || '$';
    const maxFlattenDepth = Math.max(0, Math.min(5, params.maxFlattenDepth ?? 2));
    const offset = Math.max(0, params.offset ?? 0);
    const limit = Math.max(1, Math.min(2000, params.limit ?? 500));

    const evaluated = evaluateMockJsonPath(parsed, sourcePath);
    if (!evaluated.isSuccess) {
      throw new RpcClientError(
        IpcErrorCodes.InvalidParams,
        evaluated.errorMessage ?? `Invalid JSONPath '${sourcePath}'.`,
      );
    }

    let targetNodes: Array<{ path: string; value: unknown }> = [];
    if (evaluated.matches.length === 1 && Array.isArray(evaluated.matches[0].value)) {
      const basePath = evaluated.matches[0].normalizedPath;
      targetNodes = evaluated.matches[0].value.map((item, idx) => ({
        path: `${basePath}[${idx}]`,
        value: item,
      }));
    } else {
      targetNodes = evaluated.matches.map((m) => ({ path: m.normalizedPath, value: m.value }));
    }

    const colMap = new Map<string, TabularColumnDto>();
    const rowMaps: Array<{ rowIndex: number; rowJsonPath: string; values: Map<string, TabularCellDto> }> = [];

    for (let i = 0; i < targetNodes.length; i++) {
      const node = targetNodes[i];
      const cells = new Map<string, TabularCellDto>();

      if (isPlainObject(node.value)) {
        flattenMockObject(node.value, '', 0, maxFlattenDepth, colMap, cells);
      } else {
        const key = '$value';
        if (!colMap.has(key)) {
          colMap.set(key, {
            key,
            label: 'Value',
            relativeJsonPath: '',
            dominantKind: getMockValueKind(node.value),
          });
        }
        cells.set(key, createMockCell(node.value));
      }

      rowMaps.push({
        rowIndex: i,
        rowJsonPath: node.path,
        values: cells,
      });
    }

    const columns = Array.from(colMap.values());
    let rows: TabularRowDto[] = rowMaps.map((entry) => ({
      rowIndex: entry.rowIndex,
      rowJsonPath: entry.rowJsonPath,
      cells: columns.map(
        (col) => entry.values.get(col.key) ?? { kind: 'null', displayValue: '', rawJson: null },
      ),
    }));

    const totalRows = rows.length;
    const search = params.search?.trim().toLowerCase();
    if (search) {
      rows = rows.filter((row) =>
        row.cells.some(
          (cell) =>
            cell.displayValue.toLowerCase().includes(search) ||
            (cell.rawJson?.toLowerCase().includes(search) ?? false),
        ),
      );
    }

    if (params.sortColumnKey) {
      const colIdx = columns.findIndex((c) => c.key === params.sortColumnKey);
      if (colIdx >= 0) {
        const dir = params.sortDirection === 'desc' ? -1 : 1;
        rows = [...rows].sort((a, b) => {
          const cmp = compareMockCells(a.cells[colIdx], b.cells[colIdx], dir);
          return cmp !== 0 ? cmp : a.rowIndex - b.rowIndex;
        });
      }
    }

    const filteredRows = rows.length;
    const pagedRows = rows.slice(offset, offset + limit);

    return {
      responseId: params.responseId,
      sourcePath,
      maxFlattenDepth,
      totalRows,
      filteredRows,
      offset,
      limit,
      hasMore: offset + pagedRows.length < filteredRows,
      truncatedRows: false,
      truncatedColumns: false,
      columns,
      rows: pagedRows,
    };
  }

  private extractMockToRuntime(params: ExtractToRuntimeParams): ExtractToRuntimeResultDto {
    const key = params.variableKey?.trim();
    if (!key) {
      throw new RpcClientError(IpcErrorCodes.InvalidParams, 'Variable key cannot be empty.');
    }

    const rawBody = this.getRequiredResponseBody(params.responseId);
    const parsed: unknown = JSON.parse(rawBody);
    const evaluated = evaluateMockJsonPath(parsed, params.jsonPath);
    if (!evaluated.isSuccess) {
      throw new RpcClientError(
        IpcErrorCodes.InvalidParams,
        evaluated.errorMessage ?? `Invalid JSONPath '${params.jsonPath}'.`,
      );
    }

    const matchIndex = params.matchIndex ?? 0;
    const match = evaluated.matches[matchIndex];
    if (!match) {
      throw new RpcClientError(
        IpcErrorCodes.NotFound,
        `JSONPath '${params.jsonPath}' produced no match at index ${matchIndex}.`,
      );
    }

    const isSecret = Boolean(params.isSecret);
    const rawValue =
      match.value === null
        ? 'null'
        : typeof match.value === 'string'
          ? match.value
          : typeof match.value === 'number' || typeof match.value === 'boolean'
            ? String(match.value)
            : JSON.stringify(match.value);

    this.runtimeVariables.set(key, { value: rawValue, isSecret });

    return {
      variableKey: key,
      extractedPath: match.normalizedPath,
      valueKind: getMockValueKind(match.value),
      valuePreview: isSecret ? '***' : rawValue.slice(0, 120),
      isSecret,
    };
  }

  private emitEvent<E extends IpcEventName>(event: E, payload: IpcEventMap[E]): void {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) {
      return;
    }

    const cloned = cloneValue(payload);
    for (const listener of [...set]) {
      listener(cloned);
    }
  }

  private previewMockDataFile(params: PreviewDataFileParams): PreviewDataFileResultDto {
    const filePath = params?.filePath?.trim();
    if (!filePath) {
      throw new RpcClientError(IpcErrorCodes.InvalidParams, "Parameter 'filePath' is required.");
    }
    if (filePath.toLowerCase().includes('missing')) {
      throw new RpcClientError(IpcErrorCodes.NotFound, `Data file was not found: '${filePath}'.`);
    }
    if (filePath.toLowerCase().includes('invalid')) {
      throw new RpcClientError(IpcErrorCodes.InvalidParams, 'Data file root element must be a JSON array of objects.');
    }

    const sampleRows = MOCK_RUNNER_DATA_ROWS.slice(0, Math.max(1, params.maxRows ?? 50));
    return {
      filePath,
      totalRows: MOCK_RUNNER_DATA_ROWS.length,
      columns: ['userId', 'email', 'role'],
      sampleRows,
    };
  }

  private startMockRun(params: StartRunParams) {
    if (this.activeMockRun) {
      throw new RpcClientError(IpcErrorCodes.Conflict, 'A collection run is already in progress.');
    }

    const hasDataFile = Boolean(params.dataFilePath?.trim());
    if (hasDataFile && (params.iterations ?? 1) > 1) {
      throw new RpcClientError(
        IpcErrorCodes.InvalidParams,
        "Parameter 'iterations' greater than 1 cannot be combined with 'dataFilePath'.",
      );
    }

    const stepInputs: Array<{
      request: RequestDto;
      assertions: RunnerAssertionRuleDto[];
      extractions: RunnerExtractionRuleDto[];
    }> = [];

    if (params.steps && params.steps.length > 0) {
      for (let i = 0; i < params.steps.length; i++) {
        const s = params.steps[i];
        let request = s.request ?? null;
        if (!request && s.requestId) {
          const ws = this.requireWorkspace();
          const found = ws.requests.find((r) => r.request.id === s.requestId);
          if (!found) {
            throw new RpcClientError(
              IpcErrorCodes.NotFound,
              `Request '${s.requestId}' was not found in the active workspace.`,
            );
          }
          request = cloneValue(found.request);
        }
        if (!request) {
          throw new RpcClientError(
            IpcErrorCodes.InvalidParams,
            `Step ${i} must specify either 'request' or 'requestId'.`,
          );
        }
        stepInputs.push({
          request,
          assertions: s.assertions ?? [],
          extractions: s.extractions ?? [],
        });
      }
    } else if (params.requestIds && params.requestIds.length > 0) {
      const ws = this.requireWorkspace();
      for (const reqId of params.requestIds) {
        const found = ws.requests.find((r) => r.request.id === reqId);
        if (!found) {
          throw new RpcClientError(
            IpcErrorCodes.NotFound,
            `Request '${reqId}' was not found in the active workspace.`,
          );
        }
        stepInputs.push({ request: cloneValue(found.request), assertions: [], extractions: [] });
      }
    } else {
      throw new RpcClientError(
        IpcErrorCodes.InvalidParams,
        "Either 'steps' or 'requestIds' must contain at least one request.",
      );
    }

    const rows: Array<Record<string, string>> = hasDataFile
      ? MOCK_RUNNER_DATA_ROWS
      : Array.from({ length: Math.max(1, params.iterations ?? 1) }, () => ({}));

    const runId = `mock-run-${this.runSeq++}`;
    const totalIterations = rows.length;
    const totalSteps = totalIterations * stepInputs.length;
    const startedAtUtc = new Date().toISOString();
    const startMs = performance.now();

    const state: MockRunState = {
      runId,
      status: 'running',
      progress: {
        completedSteps: 0,
        totalSteps,
        passedSteps: 0,
        failedSteps: 0,
        skippedSteps: 0,
        canceledSteps: 0,
        completedIterations: 0,
        totalIterations,
        elapsedMs: 0,
      },
      summary: null,
      outcomes: [],
      outcomesTruncated: false,
    };
    this.mockRuns.set(runId, state);

    let canceled = false;
    let cancelTimer: (() => void) | null = null;
    this.activeMockRun = {
      runId,
      cancel: () => {
        canceled = true;
        cancelTimer?.();
      },
    };

    const failurePolicy = params.failurePolicy ?? 'continueAll';
    const captureSnippet = Boolean(params.captureResponseSnippet);

    const delay = (ms: number) =>
      new Promise<void>((resolve) => {
        const id = setTimeout(() => {
          cancelTimer = null;
          resolve();
        }, ms);
        cancelTimer = () => {
          clearTimeout(id);
          cancelTimer = null;
          resolve();
        };
      });

    void (async () => {
      const durations: number[] = [];
      let totalAssertions = 0;
      let passedAssertions = 0;
      let failedAssertions = 0;
      let passedIterations = 0;
      let failedIterations = 0;
      let stopRun = false;

      for (let iterIdx = 0; iterIdx < totalIterations; iterIdx++) {
        if (canceled || stopRun) {
          break;
        }

        const iterRuntime = new Map<string, string>();
        const rowData = rows[iterIdx];
        const iterStart = performance.now();
        let iterPassed = true;
        const batchEvents: RunnerEventItemDto[] = [
          {
            type: 'iterationStarted',
            timestampUtc: new Date().toISOString(),
            iterationIndex: iterIdx,
          },
        ];

        for (let stepIdx = 0; stepIdx < stepInputs.length; stepIdx++) {
          if (canceled || stopRun) {
            break;
          }

          await delay(15);
          if (canceled) {
            break;
          }

          const step = stepInputs[stepIdx];
          const url = resolveMockTemplateUrl(step.request.urlTemplate, rowData, iterRuntime);
          const bodyObj = {
            ok: true,
            iteration: iterIdx,
            step: stepIdx,
            token: `tok-${iterIdx}-${stepIdx}`,
            userId: rowData.userId ?? String(iterIdx + 1),
            email: rowData.email ?? `user${iterIdx + 1}@senda.local`,
          };
          const bodyText = JSON.stringify(bodyObj);
          const durationMs = 18 + ((iterIdx * 7 + stepIdx * 11) % 35);
          durations.push(durationMs);

          const extractions: RunnerExtractionResultDto[] = step.extractions.map((rule) => {
            const evalRes = evaluateMockJsonPath(bodyObj, rule.jsonPath);
            if (!evalRes.isSuccess || evalRes.matches.length === 0) {
              return {
                variableKey: rule.variableKey,
                jsonPath: rule.jsonPath,
                succeeded: false,
                isSecret: Boolean(rule.isSecret),
                valuePreview: null,
                errorMessage: evalRes.isSuccess
                  ? `JSONPath '${rule.jsonPath}' did not match any value.`
                  : evalRes.errorMessage,
              };
            }
            const raw = String(evalRes.matches[0].value ?? '');
            iterRuntime.set(rule.variableKey, raw);
            return {
              variableKey: rule.variableKey,
              jsonPath: rule.jsonPath,
              succeeded: true,
              isSecret: Boolean(rule.isSecret),
              valuePreview: rule.isSecret ? '***' : raw,
              errorMessage: null,
            };
          });

          const assertions: RunnerAssertionResultDto[] = step.assertions.map((rule) => {
            totalAssertions++;
            const result = evaluateMockAssertion(rule, 200, durationMs, bodyText, bodyObj);
            if (result.passed) {
              passedAssertions++;
            } else {
              failedAssertions++;
            }
            return result;
          });

          const failedRequiredExtract = step.extractions.some(
            (r, idx) => r.failIfMissing && !extractions[idx].succeeded,
          );
          const stepPassed = assertions.every((a) => a.passed) && !failedRequiredExtract;

          const outcome: RunnerStepOutcomeDto = {
            iterationIndex: iterIdx,
            stepIndex: stepIdx,
            requestId: step.request.id,
            requestName: step.request.name,
            method: step.request.method ?? 'GET',
            resolvedUrl: url,
            status: stepPassed ? 'passed' : 'failed',
            statusCode: 200,
            reasonPhrase: 'OK',
            startedAtUtc: new Date().toISOString(),
            timeToFirstByteMs: Math.round(durationMs * 0.6),
            totalDurationMs: durationMs,
            bodySizeBytes: bodyText.length,
            headersSizeBytes: 128,
            errorMessage: stepPassed
              ? null
              : assertions.find((a) => !a.passed)?.errorMessage ?? 'Step failed.',
            assertions,
            extractions,
            responseSnippet: !stepPassed || captureSnippet ? bodyText : null,
            unresolvedVariables: [],
          };

          state.outcomes.push(outcome);
          state.progress.completedSteps++;
          if (stepPassed) {
            state.progress.passedSteps++;
          } else {
            state.progress.failedSteps++;
            iterPassed = false;
          }
          state.progress.elapsedMs = performance.now() - startMs;

          batchEvents.push({
            type: 'stepCompleted',
            timestampUtc: new Date().toISOString(),
            iterationIndex: iterIdx,
            outcome,
          });

          if (!stepPassed) {
            if (failurePolicy === 'stopIterationOnFailure') {
              for (let skipIdx = stepIdx + 1; skipIdx < stepInputs.length; skipIdx++) {
                const skipStep = stepInputs[skipIdx];
                const skipOutcome: RunnerStepOutcomeDto = {
                  iterationIndex: iterIdx,
                  stepIndex: skipIdx,
                  requestId: skipStep.request.id,
                  requestName: skipStep.request.name,
                  method: skipStep.request.method ?? 'GET',
                  status: 'skipped',
                  startedAtUtc: new Date().toISOString(),
                  timeToFirstByteMs: 0,
                  totalDurationMs: 0,
                  bodySizeBytes: 0,
                  headersSizeBytes: 0,
                  assertions: [],
                  extractions: [],
                  unresolvedVariables: [],
                };
                state.outcomes.push(skipOutcome);
                state.progress.completedSteps++;
                state.progress.skippedSteps++;
                batchEvents.push({
                  type: 'stepCompleted',
                  timestampUtc: new Date().toISOString(),
                  iterationIndex: iterIdx,
                  outcome: skipOutcome,
                });
              }
              break;
            }
            if (failurePolicy === 'stopRunOnFailure') {
              stopRun = true;
              break;
            }
          }
        }

        if (!canceled) {
          state.progress.completedIterations++;
          if (iterPassed) {
            passedIterations++;
          } else {
            failedIterations++;
          }
          batchEvents.push({
            type: 'iterationCompleted',
            timestampUtc: new Date().toISOString(),
            iterationIndex: iterIdx,
            iterationPassed: iterPassed,
            iterationDurationMs: performance.now() - iterStart,
          });
        }

        this.emitEvent(IpcEventNames.RunnerBatch, {
          runId,
          events: batchEvents,
          progress: cloneValue(state.progress),
        });
      }

      durations.sort((a, b) => a - b);
      const minMs = durations[0] ?? 0;
      const maxMs = durations[durations.length - 1] ?? 0;
      const avgMs = durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : 0;
      const p95Idx = durations.length > 0 ? Math.min(durations.length - 1, Math.max(0, Math.ceil(0.95 * durations.length) - 1)) : 0;
      const p95Ms = durations[p95Idx] ?? 0;

      const finalStatus: RunnerRunStatus = canceled ? 'canceled' : 'completed';
      const summary: RunnerSummaryDto = {
        runId,
        status: finalStatus,
        startedAtUtc,
        finishedAtUtc: new Date().toISOString(),
        totalDurationMs: performance.now() - startMs,
        totalIterations,
        completedIterations: state.progress.completedIterations,
        passedIterations,
        failedIterations,
        totalSteps,
        completedSteps: state.progress.completedSteps,
        passedSteps: state.progress.passedSteps,
        failedSteps: state.progress.failedSteps,
        skippedSteps: state.progress.skippedSteps,
        canceledSteps: state.progress.canceledSteps,
        totalAssertions,
        passedAssertions,
        failedAssertions,
        minStepDurationMs: minMs,
        avgStepDurationMs: avgMs,
        p95StepDurationMs: p95Ms,
        maxStepDurationMs: maxMs,
      };

      state.status = finalStatus;
      state.summary = summary;
      if (this.activeMockRun?.runId === runId) {
        this.activeMockRun = null;
      }

      this.emitEvent(IpcEventNames.RunnerCompleted, {
        runId,
        status: finalStatus,
        summary,
      });
    })();

    return { runId, totalIterations, totalSteps };
  }

  private cancelMockRun(params: CancelRunParams) {
    if (this.activeMockRun?.runId === params.runId) {
      this.activeMockRun.cancel();
      return { canceled: true };
    }
    return { canceled: false };
  }

  private getMockRunSnapshot(params: GetRunSnapshotParams): GetRunSnapshotResultDto {
    const state = this.mockRuns.get(params.runId);
    if (!state) {
      throw new RpcClientError(IpcErrorCodes.NotFound, `Run '${params.runId}' was not found.`);
    }
    const offset = Math.max(0, params.offset ?? 0);
    const limit = Math.min(1000, Math.max(1, params.limit ?? 200));
    return {
      runId: state.runId,
      status: state.status,
      progress: state.progress,
      summary: state.summary,
      totalOutcomes: state.outcomes.length,
      outcomesTruncated: state.outcomesTruncated,
      offset,
      limit,
      outcomes: state.outcomes.slice(offset, offset + limit),
    };
  }

  private exportMockRunReport(params: ExportRunReportParams) {
    const state = this.mockRuns.get(params.runId);
    if (!state) {
      throw new RpcClientError(IpcErrorCodes.NotFound, `Run '${params.runId}' was not found.`);
    }
    if (state.status === 'running') {
      throw new RpcClientError(IpcErrorCodes.Conflict, 'Cannot export report while the run is still in progress.');
    }
    const format = (params.format ?? 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
    return {
      exported: true,
      filePath: params.outputPath ?? `/mock/exports/senda-run.${format}`,
      format,
    };
  }

  private executeMockTerminalCommand(params: ExecuteTerminalCommandParams) {
    const ws = this.requireWorkspace();
    const command = params?.command?.trim();
    if (!command) {
      throw new RpcClientError(IpcErrorCodes.InvalidParams, "Parameter 'command' is required.");
    }
    if (this.activeMockTerminal) {
      throw new RpcClientError(IpcErrorCodes.Conflict, 'A terminal command is already running.');
    }

    const commandId = `term-${crypto.randomUUID()}`;
    const startedAt = Date.now();
    let canceled = false;

    const timer = setTimeout(() => {
      if (canceled) {
        return;
      }

      const lower = command.toLowerCase();
      let lines: Array<{ stream: 'stdout' | 'stderr'; text: string }>;
      if (lower.startsWith('git status')) {
        lines = [
          { stream: 'stdout', text: 'On branch main' },
          { stream: 'stdout', text: "Your branch is ahead of 'origin/main' by 1 commit." },
          { stream: 'stdout', text: 'Changes not staged for commit:' },
          { stream: 'stdout', text: '\tmodified:   collections/users/list-users.request.json' },
          { stream: 'stdout', text: '\tmodified:   workspace.senda.json' },
          { stream: 'stdout', text: 'Untracked files:' },
          { stream: 'stdout', text: '\tcollections/get-health.request.json' },
        ];
      } else if (lower.startsWith('git log')) {
        lines = [
          { stream: 'stdout', text: 'a1b2c3d feat: add user list endpoint' },
          { stream: 'stdout', text: 'd4e5f6a chore: initialize senda workspace' },
        ];
      } else if (lower.startsWith('git diff')) {
        lines = [
          { stream: 'stdout', text: 'diff --git a/workspace.senda.json b/workspace.senda.json' },
          { stream: 'stdout', text: '--- a/workspace.senda.json' },
          { stream: 'stdout', text: '+++ b/workspace.senda.json' },
          { stream: 'stdout', text: '@@ -1,3 +1,3 @@' },
          { stream: 'stdout', text: '-  "name": "Demo API"' },
          { stream: 'stdout', text: '+  "name": "Demo API Workspace"' },
        ];
      } else if (lower.startsWith('git branch')) {
        lines = [{ stream: 'stdout', text: '* main' }];
      } else if (lower.startsWith('echo ')) {
        lines = [{ stream: 'stdout', text: command.slice(5).replace(/^['"]|['"]$/g, '') }];
      } else {
        lines = [
          { stream: 'stdout', text: `[mock shell] Executed "${command}" in ${ws.rootPath}` },
        ];
      }

      const now = new Date().toISOString();
      this.emitEvent(IpcEventNames.TerminalOutput, {
        commandId,
        lines: lines.map((line) => ({ ...line, timestampUtc: now })),
        truncated: false,
      });

      this.activeMockTerminal = null;
      this.emitEvent(IpcEventNames.TerminalCompleted, {
        commandId,
        exitCode: 0,
        canceled: false,
        timedOut: false,
        durationMs: Math.max(1, Date.now() - startedAt),
      });
    }, 60);

    this.activeMockTerminal = {
      commandId,
      cancel: () => {
        if (canceled) {
          return;
        }
        canceled = true;
        clearTimeout(timer);
        this.activeMockTerminal = null;
        this.emitEvent(IpcEventNames.TerminalCompleted, {
          commandId,
          exitCode: null,
          canceled: true,
          timedOut: false,
          durationMs: Math.max(1, Date.now() - startedAt),
        });
      },
    };

    return {
      commandId,
      workingDirectory: ws.rootPath,
      shell: 'mock-shell',
    };
  }

  private cancelMockTerminalCommand(params: CancelTerminalCommandParams) {
    if (this.activeMockTerminal?.commandId === params.commandId) {
      this.activeMockTerminal.cancel();
      return { canceled: true };
    }
    return { canceled: false };
  }

  private startMockLoadTest(params: StartLoadTestParams) {
    const ws = this.requireWorkspace();
    if (this.activeMockRun || this.activeMockLoadTest) {
      throw new RpcClientError(IpcErrorCodes.Conflict, 'Another run or load test is already in progress.');
    }

    const totalDurationSeconds = Math.max(
      1,
      params.profile.kind === 'rampUp'
        ? params.profile.rampUpSeconds + params.profile.holdSeconds
        : params.profile.kind === 'stages'
          ? params.profile.stages.reduce((sum, s) => sum + s.durationSeconds, 0)
          : params.profile.durationSeconds,
    );
    const peakVus =
      params.profile.kind === 'targetRps'
        ? params.profile.maxVusLimit
        : params.profile.kind === 'stages'
          ? Math.max(1, ...params.profile.stages.map((s) => s.targetVus))
          : Math.max(params.profile.vus, params.profile.startVus || 1);

    const runId = `mock-load-${this.runSeq++}`;
    const startedAtUtc = new Date().toISOString();
    const state = {
      status: 'running',
      elapsedSeconds: 0,
      totalDurationSeconds,
      timeSeries: [] as LoadTimeSeriesPointDto[],
      liveSnapshot: null as LoadTestLiveSnapshotDto | null,
      summary: null as LoadTestSummaryDto | null,
    };
    this.mockLoadTests.set(runId, state);

    let totalReqs = 0;
    let totalErrors = 0;
    let canceled = false;

    const finish = (status: 'completed' | 'canceled') => {
      clearInterval(timer);
      this.activeMockLoadTest = null;
      const finishedAtUtc = new Date().toISOString();
      const totalElapsed = Math.max(1, state.elapsedSeconds);
      const avgRps = totalReqs / totalElapsed;
      const stepCount = Math.max(1, params.steps.length);
      const stepMetrics = params.steps.map((st, idx) => {
        const reqInfo = ws.requests.find((r) => r.request.id === st.requestId)?.request;
        const stepReqs = Math.max(1, Math.round(totalReqs / stepCount));
        const stepFails = Math.round(totalErrors / stepCount);
        return {
          stepIndex: idx,
          requestId: st.requestId,
          requestName: reqInfo?.name ?? `Step ${idx + 1}`,
          method: reqInfo?.method ?? 'GET',
          totalRequests: stepReqs,
          passedRequests: stepReqs - stepFails,
          failedRequests: stepFails,
          errorRatePct: (stepFails * 100) / stepReqs,
          avgRps: stepReqs / totalElapsed,
          minMs: 18,
          avgMs: 46,
          p50Ms: 42,
          p90Ms: 78,
          p95Ms: 95,
          p99Ms: 142,
          maxMs: 190,
          avgTtfbMs: 31,
          totalBytes: stepReqs * 512,
          statusCodes: { '200': stepReqs - stepFails, ...(stepFails > 0 ? { '500': stepFails } : {}) },
        };
      });

      const thresholdResults = (params.thresholds ?? []).map((t) => {
        const actual = t.metric === 'errorRatePct' ? (totalReqs > 0 ? (totalErrors * 100) / totalReqs : 0) : t.metric === 'rpsAvg' ? avgRps : 95;
        const passed = t.operator === 'lessThan' ? actual < t.threshold : t.operator === 'lessThanOrEqual' ? actual <= t.threshold : t.operator === 'greaterThan' ? actual > t.threshold : actual >= t.threshold;
        return {
          thresholdId: t.id,
          label: t.label ?? `${t.metric} ${t.operator} ${t.threshold}`,
          metric: t.metric,
          operator: t.operator,
          threshold: t.threshold,
          actualValue: actual,
          stepIndex: t.stepIndex ?? null,
          passed,
        };
      });

      const summary: LoadTestSummaryDto = {
        runId,
        status,
        startedAtUtc,
        finishedAtUtc,
        totalDurationMs: totalElapsed * 1000,
        peakVus,
        totalIterations: Math.round(totalReqs / stepCount),
        droppedIterations: 0,
        totalRequests: totalReqs,
        passedRequests: totalReqs - totalErrors,
        failedRequests: totalErrors,
        errorRatePct: totalReqs > 0 ? (totalErrors * 100) / totalReqs : 0,
        totalAssertions: totalReqs,
        passedAssertions: totalReqs - totalErrors,
        failedAssertions: totalErrors,
        checksPassRatePct: totalReqs > 0 ? ((totalReqs - totalErrors) * 100) / totalReqs : 100,
        avgRps,
        peakRps: Math.max(...state.timeSeries.map((p) => p.requestsPerSec), avgRps),
        totalBytesReceived: totalReqs * 512,
        throughputBytesPerSec: (totalReqs * 512) / totalElapsed,
        minMs: 18,
        avgMs: 46,
        p50Ms: 42,
        p90Ms: 78,
        p95Ms: 95,
        p99Ms: 142,
        maxMs: 190,
        avgTtfbMs: 31,
        statusCodes: { '200': totalReqs - totalErrors, ...(totalErrors > 0 ? { '500': totalErrors } : {}) },
        steps: stepMetrics,
        thresholds: thresholdResults,
        allThresholdsPassed: thresholdResults.length === 0 ? null : thresholdResults.every((t) => t.passed),
        timeSeries: [...state.timeSeries],
        recentErrors: totalErrors > 0 ? [{ timestampUtc: finishedAtUtc, stepIndex: 0, requestName: stepMetrics[0]?.requestName ?? 'Step 1', statusCode: 500, failureKind: 'HTTP 500', message: 'Simulated mock error', resolvedUrl: 'https://api.dev.senda.local' }] : [],
      };
      state.status = status;
      state.summary = summary;

      const historyEntry: LoadHistoryEntryDto = {
        id: `hist-${Date.now()}`,
        runId,
        scenarioId: params.scenarioId ?? null,
        scenarioName: params.scenarioName || 'Ad-hoc Load Test',
        profileKind: params.profile.kind,
        profileSummary: `${peakVus} VUs / ${totalDurationSeconds}s`,
        status,
        startedAtUtc,
        finishedAtUtc,
        durationSeconds: totalElapsed,
        peakVus,
        totalRequests: totalReqs,
        totalIterations: summary.totalIterations,
        droppedIterations: 0,
        failedRequests: totalErrors,
        errorRatePct: summary.errorRatePct,
        avgRps,
        peakRps: summary.peakRps,
        minMs: 18,
        avgMs: 46,
        p50Ms: 42,
        p90Ms: 78,
        p95Ms: 95,
        p99Ms: 142,
        maxMs: 190,
        avgTtfbMs: 31,
        throughputBytesPerSec: summary.throughputBytesPerSec,
        thresholdsPassed: summary.allThresholdsPassed,
        passedThresholds: thresholdResults.filter((t) => t.passed).length,
        totalThresholds: thresholdResults.length,
        steps: stepMetrics.map((s) => ({
          stepIndex: s.stepIndex,
          requestId: s.requestId,
          requestName: s.requestName,
          method: s.method,
          totalRequests: s.totalRequests,
          failedRequests: s.failedRequests,
          avgMs: s.avgMs,
          p50Ms: s.p50Ms,
          p95Ms: s.p95Ms,
          p99Ms: s.p99Ms,
        })),
      };
      this.mockLoadHistory = [historyEntry, ...this.mockLoadHistory].slice(0, 50);

      const completedPayload: LoadTestCompletedEventDto = { runId, status, summary, historyEntry };
      const listeners = this.listeners.get(IpcEventNames.LoadTestCompleted);
      if (listeners) {
        for (const listener of [...listeners]) {
          listener(cloneValue(completedPayload));
        }
      }
    };

    const timer = setInterval(() => {
      if (canceled) {
        return;
      }
      state.elapsedSeconds += 1;
      const rps = Math.max(5, Math.round(peakVus * (1.8 + Math.random() * 0.6)));
      const errs = Math.random() > 0.78 ? 1 : 0;
      totalReqs += rps;
      totalErrors += errs;

      const point: LoadTimeSeriesPointDto = {
        elapsedSeconds: state.elapsedSeconds,
        timestampUtc: new Date().toISOString(),
        activeVus: peakVus,
        targetVus: peakVus,
        requestsPerSec: rps,
        errorsPerSec: errs,
        bytesPerSec: rps * 512,
        latencyP50Ms: 35 + Math.round(Math.random() * 14),
        latencyP95Ms: 80 + Math.round(Math.random() * 28),
        latencyP99Ms: 120 + Math.round(Math.random() * 45),
        latencyAvgMs: 42 + Math.round(Math.random() * 16),
        droppedIterationsPerSec: 0,
      };
      state.timeSeries.push(point);

      const snapshot: LoadTestLiveSnapshotDto = {
        totalRequests: totalReqs,
        totalIterations: Math.round(totalReqs / Math.max(1, params.steps.length)),
        droppedIterations: 0,
        passedRequests: totalReqs - totalErrors,
        failedRequests: totalErrors,
        errorRatePct: (totalErrors * 100) / Math.max(1, totalReqs),
        totalAssertions: totalReqs,
        passedAssertions: totalReqs - totalErrors,
        failedAssertions: totalErrors,
        checksPassRatePct: ((totalReqs - totalErrors) * 100) / Math.max(1, totalReqs),
        avgRps: totalReqs / state.elapsedSeconds,
        peakRps: Math.max(...state.timeSeries.map((p) => p.requestsPerSec)),
        totalBytesReceived: totalReqs * 512,
        throughputBytesPerSec: (totalReqs * 512) / state.elapsedSeconds,
        minMs: 18,
        avgMs: point.latencyAvgMs,
        p50Ms: point.latencyP50Ms,
        p90Ms: Math.round(point.latencyP95Ms * 0.88),
        p95Ms: point.latencyP95Ms,
        p99Ms: point.latencyP99Ms,
        maxMs: point.latencyP99Ms + 30,
        avgTtfbMs: 28,
        peakVus,
        statusCodes: { '200': totalReqs - totalErrors, ...(totalErrors > 0 ? { '500': totalErrors } : {}) },
        steps: [],
        thresholds: [],
        recentErrors: [],
      };
      state.liveSnapshot = snapshot;

      const tickPayload: LoadTestTickEventDto = {
        runId,
        timestampUtc: point.timestampUtc,
        elapsedSeconds: state.elapsedSeconds,
        totalDurationSeconds,
        activeVus: peakVus,
        targetVus: peakVus,
        latestPoint: point,
        liveSnapshot: snapshot,
      };
      const listeners = this.listeners.get(IpcEventNames.LoadTestTick);
      if (listeners) {
        for (const listener of [...listeners]) {
          listener(cloneValue(tickPayload));
        }
      }

      if (state.elapsedSeconds >= totalDurationSeconds) {
        finish('completed');
      }
    }, 1000);

    this.activeMockLoadTest = {
      runId,
      cancel: () => {
        canceled = true;
        finish('canceled');
      },
    };

    return { runId, totalDurationSeconds, peakVus };
  }

  private cancelMockLoadTest(params: CancelLoadTestParams) {
    if (this.activeMockLoadTest?.runId === params.runId) {
      this.activeMockLoadTest.cancel();
      return { canceled: true };
    }
    return { canceled: false };
  }
}

interface MockRunState {
  runId: string;
  status: RunnerRunStatus;
  progress: RunnerProgressDto;
  summary: RunnerSummaryDto | null;
  outcomes: RunnerStepOutcomeDto[];
  outcomesTruncated: boolean;
}

const MOCK_RUNNER_DATA_ROWS: Array<Record<string, string>> = [
  { userId: '101', email: 'alice@senda.local', role: 'admin' },
  { userId: '102', email: 'bob@senda.local', role: 'editor' },
  { userId: '103', email: 'carol@senda.local', role: 'viewer' },
];

function resolveMockTemplateUrl(
  template: string,
  row: Record<string, string>,
  runtime: Map<string, string>,
): string {
  return template.replace(/\{\{\s*([^}\s]+)\s*\}\}/g, (match, key: string) => {
    if (runtime.has(key)) {
      return runtime.get(key) ?? '';
    }
    if (key in row) {
      return row[key];
    }
    if (key === 'baseUrl') {
      return 'https://api.dev.senda.local';
    }
    if (key === 'apiVersion') {
      return 'v1';
    }
    return match;
  });
}

function evaluateMockAssertion(
  rule: RunnerAssertionRuleDto,
  statusCode: number,
  durationMs: number,
  bodyText: string,
  bodyObj: Record<string, unknown>,
): RunnerAssertionResultDto {
  const label = rule.name?.trim() || `${rule.kind} ${rule.target ?? rule.expectedValue ?? rule.expectedInt ?? ''}`.trim();
  const ignoreCase = Boolean(rule.ignoreCase);
  switch (rule.kind) {
    case 'statusCodeEquals': {
      const expected = rule.expectedInt ?? Number(rule.expectedValue);
      const passed = statusCode === expected;
      return {
        label,
        kind: rule.kind,
        passed,
        expected: String(expected),
        actual: String(statusCode),
        errorMessage: passed ? null : `Expected status ${expected}, got ${statusCode}.`,
      };
    }
    case 'statusCodeRange': {
      const min = rule.minInt ?? 200;
      const max = rule.maxInt ?? 299;
      const passed = statusCode >= min && statusCode <= max;
      return {
        label,
        kind: rule.kind,
        passed,
        expected: `${min}..${max}`,
        actual: String(statusCode),
        errorMessage: passed ? null : `Expected status in ${min}..${max}, got ${statusCode}.`,
      };
    }
    case 'maxDurationMs': {
      const maxMs = rule.maxDurationMs ?? Number(rule.expectedValue);
      const passed = durationMs <= maxMs;
      return {
        label,
        kind: rule.kind,
        passed,
        expected: `<= ${maxMs} ms`,
        actual: `${durationMs} ms`,
        errorMessage: passed ? null : `Expected duration <= ${maxMs} ms, got ${durationMs} ms.`,
      };
    }
    case 'bodyContains': {
      const expected = rule.expectedValue ?? '';
      const passed = ignoreCase
        ? bodyText.toLowerCase().includes(expected.toLowerCase())
        : bodyText.includes(expected);
      return {
        label,
        kind: rule.kind,
        passed,
        expected,
        actual: passed ? expected : null,
        errorMessage: passed ? null : `Response body does not contain '${expected}'.`,
      };
    }
    case 'jsonPathExists':
    case 'jsonPathEquals':
    case 'jsonPathContains': {
      const res = evaluateMockJsonPath(bodyObj, rule.target ?? '');
      if (!res.isSuccess || res.matches.length === 0) {
        return {
          label,
          kind: rule.kind,
          passed: false,
          expected: rule.kind === 'jsonPathExists' ? 'exists' : rule.expectedValue ?? null,
          actual: null,
          errorMessage: res.isSuccess
            ? `JSONPath '${rule.target}' did not match any value.`
            : res.errorMessage,
        };
      }
      const actual = String(res.matches[0].value ?? '');
      const expected = rule.expectedValue ?? '';
      if (rule.kind === 'jsonPathExists') {
        return { label, kind: rule.kind, passed: true, expected: 'exists', actual, errorMessage: null };
      }
      const passed =
        rule.kind === 'jsonPathEquals'
          ? ignoreCase
            ? actual.toLowerCase() === expected.toLowerCase()
            : actual === expected
          : ignoreCase
            ? actual.toLowerCase().includes(expected.toLowerCase())
            : actual.includes(expected);
      return {
        label,
        kind: rule.kind,
        passed,
        expected,
        actual,
        errorMessage: passed ? null : `Expected '${rule.target}' to match '${expected}', got '${actual}'.`,
      };
    }
    default:
      return { label, kind: rule.kind, passed: true, expected: null, actual: null, errorMessage: null };
  }
}

const PREFERRED_ARRAY_NAMES = new Set([
  'data',
  'items',
  'results',
  'records',
  'value',
  'values',
  'rows',
  'entries',
  'content',
  'list',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getMockValueKind(value: unknown): JsonValueKind {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  switch (typeof value) {
    case 'string':
      return 'string';
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    default:
      return 'object';
  }
}

function formatMockRawJson(value: unknown): string {
  const json = JSON.stringify(value) ?? 'null';
  return json.length > 32768 ? `${json.slice(0, 32768)}... [truncated]` : json;
}

function formatMockDisplayValue(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[ ${value.length} items ]`;
  }
  if (isPlainObject(value)) {
    return `{ ${Object.keys(value).length} keys }`;
  }
  return String(value);
}

function createMockCell(value: unknown): TabularCellDto {
  const kind = getMockValueKind(value);
  return {
    kind,
    displayValue: kind === 'null' ? 'null' : formatMockDisplayValue(value),
    rawJson: kind === 'object' || kind === 'array' ? formatMockRawJson(value) : formatMockRawJson(value),
  };
}

function formatMockPropertySegment(name: string): string {
  return /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(name)
    ? `.${name}`
    : `['${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}']`;
}

function estimateArrayColumns(arr: unknown[]): number {
  if (arr.length === 0) {
    return 0;
  }
  const first = arr[0];
  if (isPlainObject(first)) {
    return Object.keys(first).length;
  }
  return 1;
}

function collectMockTableCandidates(root: unknown): TabularSourceCandidateDto[] {
  const candidates: Array<TabularSourceCandidateDto & { score: number }> = [];

  const pushArray = (path: string, arr: unknown[], name: string, depth: number) => {
    const hasObjects = arr.some((item) => isPlainObject(item));
    const kind = hasObjects ? 'objectArray' : 'primitiveArray';
    const preferredBoost = PREFERRED_ARRAY_NAMES.has(name.toLowerCase()) ? 100 : 0;
    const score = (hasObjects ? 1000 : 200) + preferredBoost - depth * 10 + Math.min(arr.length, 50);
    candidates.push({
      path,
      kind,
      rowCount: arr.length,
      estimatedColumns: estimateArrayColumns(arr),
      score,
    });
  };

  if (Array.isArray(root)) {
    pushArray('$', root, '$', 0);
  } else if (isPlainObject(root)) {
    for (const [key, val] of Object.entries(root)) {
      const seg = `$${formatMockPropertySegment(key)}`;
      if (Array.isArray(val)) {
        pushArray(seg, val, key, 1);
      } else if (isPlainObject(val)) {
        for (const [nestedKey, nestedVal] of Object.entries(val)) {
          if (Array.isArray(nestedVal)) {
            pushArray(`${seg}${formatMockPropertySegment(nestedKey)}`, nestedVal, nestedKey, 2);
          }
        }
      }
    }
    candidates.push({
      path: '$',
      kind: 'singleObject',
      rowCount: 1,
      estimatedColumns: Object.keys(root).length,
      score: 100,
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.map(({ score: _score, ...rest }) => rest);
}

function flattenMockObject(
  obj: Record<string, unknown>,
  prefixPath: string,
  depth: number,
  maxDepth: number,
  colMap: Map<string, TabularColumnDto>,
  cells: Map<string, TabularCellDto>,
): void {
  for (const [key, value] of Object.entries(obj)) {
    const relPath = `${prefixPath}${formatMockPropertySegment(key)}`;
    const label = relPath.startsWith('.') ? relPath.slice(1) : relPath;
    if (isPlainObject(value) && depth < maxDepth && Object.keys(value).length > 0) {
      flattenMockObject(value, relPath, depth + 1, maxDepth, colMap, cells);
      continue;
    }

    const kind = getMockValueKind(value);
    if (!colMap.has(relPath)) {
      colMap.set(relPath, {
        key: relPath,
        label,
        relativeJsonPath: relPath,
        dominantKind: kind,
      });
    }
    cells.set(relPath, createMockCell(value));
  }
}

function getMockSortRank(kind: JsonValueKind): number {
  switch (kind) {
    case 'boolean':
      return 1;
    case 'number':
      return 2;
    case 'string':
      return 3;
    case 'array':
      return 4;
    case 'object':
      return 5;
    default:
      return 99;
  }
}

function compareMockCells(a: TabularCellDto, b: TabularCellDto, dir: number): number {
  const aNull = a.kind === 'null';
  const bNull = b.kind === 'null';
  if (aNull && bNull) {
    return 0;
  }
  if (aNull) {
    return 1;
  }
  if (bNull) {
    return -1;
  }

  const rankA = getMockSortRank(a.kind);
  const rankB = getMockSortRank(b.kind);
  if (rankA !== rankB) {
    return (rankA - rankB) * dir;
  }

  if (a.kind === 'number') {
    const numA = Number(a.displayValue);
    const numB = Number(b.displayValue);
    return (numA - numB) * dir;
  }

  return a.displayValue.localeCompare(b.displayValue) * dir;
}

interface MockMatchNode {
  normalizedPath: string;
  value: unknown;
}

function evaluateMockJsonPath(
  root: unknown,
  expression: string,
):
  | { isSuccess: true; matches: MockMatchNode[] }
  | { isSuccess: false; errorMessage: string; errorPosition: number } {
  const trimmed = expression.trim();
  if (!trimmed.startsWith('$')) {
    return {
      isSuccess: false,
      errorMessage: "JSONPath expression must start with '$'.",
      errorPosition: 0,
    };
  }

  let current: MockMatchNode[] = [{ normalizedPath: '$', value: root }];
  let i = 1;

  const fail = (msg: string, pos: number) => ({
    isSuccess: false as const,
    errorMessage: msg,
    errorPosition: pos,
  });

  while (i < trimmed.length) {
    if (trimmed.startsWith('..', i)) {
      i += 2;
      if (i >= trimmed.length) {
        return fail("Expected property name or selector after '..'.", i);
      }
      let targetKey = '';
      if (trimmed[i] === '*') {
        i++;
        const next: MockMatchNode[] = [];
        const walkAll = (node: MockMatchNode) => {
          if (Array.isArray(node.value)) {
            node.value.forEach((v, idx) => {
              const child = { normalizedPath: `${node.normalizedPath}[${idx}]`, value: v };
              next.push(child);
              walkAll(child);
            });
          } else if (isPlainObject(node.value)) {
            for (const [k, v] of Object.entries(node.value)) {
              const child = {
                normalizedPath: `${node.normalizedPath}${formatMockPropertySegment(k)}`,
                value: v,
              };
              next.push(child);
              walkAll(child);
            }
          }
        };
        current.forEach(walkAll);
        current = next;
        continue;
      }

      const start = i;
      while (i < trimmed.length && /[a-zA-Z0-9_-]/.test(trimmed[i])) {
        i++;
      }
      targetKey = trimmed.slice(start, i);
      if (!targetKey) {
        return fail('Invalid descendant property selector.', start);
      }
      const next: MockMatchNode[] = [];
      const walkKey = (node: MockMatchNode) => {
        if (Array.isArray(node.value)) {
          node.value.forEach((v, idx) => {
            walkKey({ normalizedPath: `${node.normalizedPath}[${idx}]`, value: v });
          });
        } else if (isPlainObject(node.value)) {
          for (const [k, v] of Object.entries(node.value)) {
            const childPath = `${node.normalizedPath}${formatMockPropertySegment(k)}`;
            if (k === targetKey) {
              next.push({ normalizedPath: childPath, value: v });
            }
            walkKey({ normalizedPath: childPath, value: v });
          }
        }
      };
      current.forEach(walkKey);
      current = next;
      continue;
    }

    if (trimmed[i] === '.') {
      i++;
      if (i >= trimmed.length) {
        return fail("Expected property name or '*' after '.'.", i);
      }
      if (trimmed[i] === '*') {
        i++;
        const next: MockMatchNode[] = [];
        for (const node of current) {
          if (isPlainObject(node.value)) {
            for (const [k, v] of Object.entries(node.value)) {
              next.push({ normalizedPath: `${node.normalizedPath}${formatMockPropertySegment(k)}`, value: v });
            }
          }
        }
        current = next;
        continue;
      }

      const start = i;
      while (i < trimmed.length && /[a-zA-Z0-9_-]/.test(trimmed[i])) {
        i++;
      }
      const prop = trimmed.slice(start, i);
      if (!prop) {
        return fail(`Unexpected character '${trimmed[i]}' after '.'.`, start);
      }
      const next: MockMatchNode[] = [];
      for (const node of current) {
        if (isPlainObject(node.value) && Object.prototype.hasOwnProperty.call(node.value, prop)) {
          next.push({
            normalizedPath: `${node.normalizedPath}${formatMockPropertySegment(prop)}`,
            value: node.value[prop],
          });
        }
      }
      current = next;
      continue;
    }

    if (trimmed[i] === '[') {
      const bracketStart = i;
      i++;
      while (i < trimmed.length && /\s/.test(trimmed[i])) {
        i++;
      }
      if (i >= trimmed.length) {
        return fail("Unclosed '[' selector.", bracketStart);
      }

      if (trimmed[i] === '*') {
        i++;
        while (i < trimmed.length && /\s/.test(trimmed[i])) {
          i++;
        }
        if (trimmed[i] !== ']') {
          return fail("Expected ']' after '*'.", i);
        }
        i++;
        const next: MockMatchNode[] = [];
        for (const node of current) {
          if (Array.isArray(node.value)) {
            node.value.forEach((v, idx) =>
              next.push({ normalizedPath: `${node.normalizedPath}[${idx}]`, value: v }),
            );
          } else if (isPlainObject(node.value)) {
            for (const [k, v] of Object.entries(node.value)) {
              next.push({
                normalizedPath: `${node.normalizedPath}${formatMockPropertySegment(k)}`,
                value: v,
              });
            }
          }
        }
        current = next;
        continue;
      }

      if (trimmed[i] === "'" || trimmed[i] === '"') {
        const quote = trimmed[i];
        i++;
        let key = '';
        let closed = false;
        while (i < trimmed.length) {
          if (trimmed[i] === '\\' && i + 1 < trimmed.length) {
            key += trimmed[i + 1];
            i += 2;
            continue;
          }
          if (trimmed[i] === quote) {
            closed = true;
            i++;
            break;
          }
          key += trimmed[i++];
        }
        if (!closed) {
          return fail('Unterminated quoted property name.', bracketStart);
        }
        while (i < trimmed.length && /\s/.test(trimmed[i])) {
          i++;
        }
        if (trimmed[i] !== ']') {
          return fail("Expected ']' after quoted property name.", i);
        }
        i++;
        const next: MockMatchNode[] = [];
        for (const node of current) {
          if (isPlainObject(node.value) && Object.prototype.hasOwnProperty.call(node.value, key)) {
            next.push({
              normalizedPath: `${node.normalizedPath}${formatMockPropertySegment(key)}`,
              value: node.value[key],
            });
          }
        }
        current = next;
        continue;
      }

      const closeIdx = trimmed.indexOf(']', i);
      if (closeIdx === -1) {
        return fail("Unclosed '[' selector.", bracketStart);
      }
      const inside = trimmed.slice(i, closeIdx).trim();
      i = closeIdx + 1;

      if (/^-?\d+$/.test(inside)) {
        const index = Number(inside);
        const next: MockMatchNode[] = [];
        for (const node of current) {
          if (Array.isArray(node.value)) {
            const resolvedIdx = index < 0 ? node.value.length + index : index;
            if (resolvedIdx >= 0 && resolvedIdx < node.value.length) {
              next.push({
                normalizedPath: `${node.normalizedPath}[${resolvedIdx}]`,
                value: node.value[resolvedIdx],
              });
            }
          }
        }
        current = next;
        continue;
      }

      return fail(`Unsupported bracket selector '${inside}' in mock mode.`, bracketStart);
    }

    return fail(`Unexpected token '${trimmed[i]}' at position ${i}.`, i);
  }

  return { isSuccess: true, matches: current };
}

function tokenizeMockCurl(input: string): string[] {
  const normalized = input.replace(/[\\`^]\r?\n/g, ' ');
  const tokens: string[] = [];
  let current = '';
  let hasToken = false;
  let i = 0;

  while (i < normalized.length) {
    const c = normalized[i];
    if (/\s/.test(c)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      i++;
      continue;
    }
    if (c === "'") {
      hasToken = true;
      i++;
      while (i < normalized.length) {
        if (normalized[i] === "'") {
          if (normalized[i + 1] === "'") {
            current += "'";
            i += 2;
            continue;
          }
          i++;
          break;
        }
        current += normalized[i++];
      }
      continue;
    }
    if (c === '"') {
      hasToken = true;
      i++;
      while (i < normalized.length && normalized[i] !== '"') {
        if ((normalized[i] === '\\' || normalized[i] === '`') && i + 1 < normalized.length) {
          current += normalized[i + 1];
          i += 2;
        } else {
          current += normalized[i++];
        }
      }
      i++;
      continue;
    }
    hasToken = true;
    current += normalized[i++];
  }

  if (hasToken) {
    tokens.push(current);
  }
  return tokens;
}

import type { IBackendBridge, InvokeOptions } from './photinoBridge';
import {
  IpcErrorCodes,
  IpcEventNames,
  RpcClientError,
  type BootstrapDto,
  type CancelExecutionParams,
  type DeleteEnvironmentParams,
  type DeleteRequestParams,
  type ExecuteRequestParams,
  type ExecuteRequestResultDto,
  type GlobalConfigDto,
  type InitializeWorkspaceParams,
  type InspectVariablesParams,
  type InspectVariablesResultDto,
  type IpcEventMap,
  type IpcEventName,
  type MoveOrRenameRequestParams,
  type OpenWorkspaceParams,
  type PersistedEnvironmentDto,
  type PersistedFolderDto,
  type PersistedRequestDto,
  type PickDirectoryParams,
  type PreviewResolveParams,
  type RemoveRuntimeVariableParams,
  type RequestDto,
  type RevealSecretParams,
  type RpcMethod,
  type RpcMethodMap,
  type SaveEnvironmentParams,
  type SaveFolderParams,
  type SaveGlobalConfigParams,
  type SaveRequestParams,
  type SaveWorkspaceConfigParams,
  type SetActiveEnvironmentParams,
  type SetRuntimeVariableParams,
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
        { key: 'appName', value: 'Senda Mock', isSecret: false, hasValue: true, enabled: true },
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
    diagnostics: [],
  };
}

export class MockBackendBridge implements IBackendBridge {
  readonly mode = 'mock' as const;

  private globalConfig: GlobalConfigDto = {
    variables: [
      { key: 'globalUserAgent', value: 'Senda-Mock/0.1', isSecret: false, hasValue: true, enabled: true },
    ],
    recentWorkspaces: [
      {
        name: 'Demo API Workspace',
        rootPath: '/mock/senda-demo',
        lastOpenedAtUtc: new Date().toISOString(),
      },
    ],
  };

  private workspace: WorkspaceSnapshotDto | null = createDemoWorkspace();
  private readonly runtimeVariables = new Map<string, { value: string; isSecret: boolean }>();
  private readonly secretStore = new Map<string, string>([
    ['env-dev:apiToken', 'mock-dev-secret-token'],
    ['env-prod:apiToken', 'mock-prod-secret-token'],
  ]);
  private readonly responseBodies = new Map<string, string>();
  private readonly activeExecutions = new Map<string, () => void>();
  private readonly listeners = new Map<string, Set<(payload: unknown) => void>>();
  private responseSeq = 1;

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
    this.listeners.clear();
  }

  private async dispatch(method: RpcMethod, params: unknown): Promise<unknown> {
    switch (method) {
      case 'app.getBootstrap': {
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
        this.runtimeVariables.clear();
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
        const resolved = this.resolveRequestMock(input.request, input.environmentId ?? null);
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

  private resolveRequestMock(request: RequestDto, environmentId: string | null) {
    const inspected = this.inspectVariables(environmentId);
    const varMap = new Map(inspected.variables.map((v) => [v.key, v]));
    const unresolved = new Set<string>();
    const resolvedVars = new Map<string, { key: string; sourceLayer: string; isSecret: boolean; preview: string | null }>();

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
        return found.isSecret ? '***' : found.previewValue;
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
            { id: 1, name: 'Ada Lovelace', role: 'Architect', active: true },
            { id: 2, name: 'Grace Hopper', role: 'Compiler Lead', active: true },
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
}

import {
  IpcErrorCodes,
  IpcEventNames,
  RpcClientError,
  type GlobalConfigDto,
  type HttpHistoryEntryDto,
  type InspectVariablesResultDto,
  type IpcEventMap,
  type IpcEventName,
  type LoadHistoryEntryDto,
  type LoadTestLiveSnapshotDto,
  type LoadTestSummaryDto,
  type LoadTimeSeriesPointDto,
  type RunnerProgressDto,
  type RunnerRunStatus,
  type RunnerStepOutcomeDto,
  type RunnerSummaryDto,
  type VariableItemDto,
  type WorkspaceSnapshotDto,
} from '../types';
import { cloneValue, createDemoWorkspace, createInitialGlobalConfig } from './mockSeedData';

export interface MockRunState {
  runId: string;
  status: RunnerRunStatus;
  progress: RunnerProgressDto;
  summary: RunnerSummaryDto | null;
  outcomes: RunnerStepOutcomeDto[];
  outcomesTruncated: boolean;
}

export interface MockLoadTestState {
  status: string;
  elapsedSeconds: number;
  totalDurationSeconds: number;
  timeSeries: LoadTimeSeriesPointDto[];
  liveSnapshot: LoadTestLiveSnapshotDto | null;
  summary: LoadTestSummaryDto | null;
}

export type MockHandlerFn = (params: unknown) => unknown | Promise<unknown>;

export class MockContext {
  globalConfig: GlobalConfigDto = createInitialGlobalConfig();
  workspace: WorkspaceSnapshotDto | null = createDemoWorkspace();
  readonly runtimeVariables = new Map<string, { value: string; isSecret: boolean }>();
  readonly secretStore = new Map<string, string>([
    ['env-dev:apiToken', 'mock-dev-secret-token'],
    ['env-prod:apiToken', 'mock-prod-secret-token'],
  ]);
  readonly responseBodies = new Map<string, string>();
  readonly activeExecutions = new Map<string, () => void>();
  readonly mockRuns = new Map<string, MockRunState>();
  activeMockRun: { runId: string; cancel: () => void } | null = null;
  activeMockLoadTest: { runId: string; cancel: () => void } | null = null;
  readonly mockLoadTests = new Map<string, MockLoadTestState>();
  mockLoadHistory: LoadHistoryEntryDto[] = [];
  httpHistory: HttpHistoryEntryDto[] = [];
  activeMockTerminal: { commandId: string; cancel: () => void } | null = null;
  readonly listeners = new Map<string, Set<(payload: unknown) => void>>();
  responseSeq = 1;
  runSeq = 1;

  requireWorkspace(): WorkspaceSnapshotDto {
    if (!this.workspace) {
      throw new RpcClientError(IpcErrorCodes.WorkspaceNotOpen, 'No workspace is currently open.');
    }
    return this.workspace;
  }

  getRequiredResponseBody(responseId: string): string {
    const body = this.responseBodies.get(responseId);
    if (body === undefined) {
      throw new RpcClientError(IpcErrorCodes.NotFound, `Response '${responseId}' was not found.`);
    }
    return body;
  }

  recordRecent(name: string, rootPath: string): void {
    const next = [
      { name, rootPath, lastOpenedAtUtc: new Date().toISOString() },
      ...this.globalConfig.recentWorkspaces.filter((r) => r.rootPath !== rootPath),
    ].slice(0, 10);
    this.globalConfig.recentWorkspaces = next;
    this.globalConfig.lastActiveWorkspacePath = rootPath;
  }

  preserveSecretValues(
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
      return {
        ...item,
        value: null,
        hasValue: Boolean(prev?.hasValue || this.secretStore.has(secretKey)),
      };
    });
  }

  inspectVariables(environmentId: string | null): InspectVariablesResultDto {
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

    const record = (
      layer: string,
      key: string,
      value: string | null,
      isSecret: boolean,
      hasValue: boolean,
    ) => {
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
            record(
              'Environment',
              v.key,
              v.value,
              Boolean(v.isSecret),
              Boolean(v.hasValue ?? v.value),
            );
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

  emitEvent<E extends IpcEventName>(event: E, payload: IpcEventMap[E]): void {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) {
      return;
    }

    const cloned = cloneValue(payload);
    for (const listener of [...set]) {
      listener(cloned);
    }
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

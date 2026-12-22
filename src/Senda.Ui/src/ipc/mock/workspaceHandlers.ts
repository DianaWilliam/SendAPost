import {
  IpcErrorCodes,
  RpcClientError,
  type BootstrapDto,
  type DeleteEnvironmentParams,
  type DeleteRequestParams,
  type InitializeWorkspaceParams,
  type InspectVariablesParams,
  type MoveOrRenameRequestParams,
  type OpenInExplorerParams,
  type OpenWorkspaceParams,
  type PersistedEnvironmentDto,
  type PersistedFolderDto,
  type PersistedRequestDto,
  type PickDirectoryParams,
  type RemoveRecentWorkspaceParams,
  type RemoveRuntimeVariableParams,
  type RevealSecretParams,
  type SaveAppSettingsParams,
  type SaveEnvironmentParams,
  type SaveFolderParams,
  type SaveGlobalConfigParams,
  type SaveRequestParams,
  type SaveWorkspaceConfigParams,
  type SetActiveEnvironmentParams,
  type SetRuntimeVariableParams,
  type WorkspaceSnapshotDto,
} from '../types';
import type { MockContext, MockHandlerFn } from './mockContext';
import { cloneValue, createDemoWorkspace, slugify } from './mockSeedData';

export function createWorkspaceHandlers(ctx: MockContext): Record<string, MockHandlerFn> {
  return {
    'app.getBootstrap': () => {
      if (!ctx.workspace && ctx.globalConfig.lastActiveWorkspacePath) {
        ctx.workspace = createDemoWorkspace(ctx.globalConfig.lastActiveWorkspacePath);
      }
      const bootstrap: BootstrapDto = {
        platform: 'browser-mock',
        globalConfig: ctx.globalConfig,
        activeWorkspace: ctx.workspace,
      };
      return bootstrap;
    },

    'global.saveConfig': (params) => {
      const input = params as SaveGlobalConfigParams;
      const normalizedVars = ctx.preserveSecretValues(
        input.config.variables,
        ctx.globalConfig.variables,
        'global',
      );
      ctx.globalConfig = {
        variables: normalizedVars,
        recentWorkspaces: input.replaceRecentWorkspaces
          ? input.config.recentWorkspaces
          : ctx.globalConfig.recentWorkspaces,
        lastActiveWorkspacePath: ctx.globalConfig.lastActiveWorkspacePath,
      };
      return ctx.globalConfig;
    },

    'workspace.pickDirectory': (params) => {
      const input = (params ?? {}) as PickDirectoryParams;
      return {
        selectedPath: input.defaultPath?.trim() || '/mock/senda-demo',
      };
    },

    'workspace.init': (params) => {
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
      ctx.workspace = fresh;
      ctx.recordRecent(fresh.config.name, fresh.rootPath);
      return fresh;
    },

    'workspace.open': (params) => {
      const input = params as OpenWorkspaceParams;
      const rootPath = input.rootPath.trim();
      ctx.workspace = createDemoWorkspace(rootPath);
      ctx.recordRecent(ctx.workspace.config.name, rootPath);
      return ctx.workspace;
    },

    'workspace.getSnapshot': () => ctx.workspace,

    'workspace.close': () => {
      ctx.workspace = null;
      ctx.globalConfig.lastActiveWorkspacePath = null;
      ctx.runtimeVariables.clear();
      if (ctx.activeMockRun) {
        ctx.activeMockRun.cancel();
      }
      if (ctx.activeMockTerminal) {
        ctx.activeMockTerminal.cancel();
      }
      return { closed: true };
    },

    'workspace.saveConfig': (params) => {
      const ws = ctx.requireWorkspace();
      const input = params as SaveWorkspaceConfigParams;
      const normalizedVars = ctx.preserveSecretValues(
        input.config.variables,
        ws.config.variables,
        'workspace',
      );
      ws.config = {
        ...cloneValue(input.config),
        variables: normalizedVars,
      };
      return ws;
    },

    'workspace.removeRecent': (params) => {
      const input = params as RemoveRecentWorkspaceParams;
      const target = input.rootPath.trim().toLowerCase();
      ctx.globalConfig.recentWorkspaces = ctx.globalConfig.recentWorkspaces.filter(
        (entry) => entry.rootPath.trim().toLowerCase() !== target,
      );
      return cloneValue(ctx.globalConfig);
    },

    'workspace.clearRecent': () => {
      ctx.globalConfig.recentWorkspaces = [];
      return cloneValue(ctx.globalConfig);
    },

    'workspace.openInExplorer': (params) => {
      const input = (params as OpenInExplorerParams | undefined) ?? {};
      const targetPath = input.rootPath ?? ctx.workspace?.rootPath ?? '';
      return { opened: Boolean(targetPath), path: targetPath };
    },

    'settings.save': (params) => {
      const input = params as SaveAppSettingsParams;
      ctx.globalConfig.settings = cloneValue(input.settings);
      return cloneValue(ctx.globalConfig);
    },

    'environment.save': (params) => {
      const ws = ctx.requireWorkspace();
      const input = params as SaveEnvironmentParams;
      const existingIndex = ws.environments.findIndex(
        (item) =>
          item.relativePath === input.existingRelativePath ||
          item.environment.id === input.environment.id,
      );

      const normalizedVars = ctx.preserveSecretValues(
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
    },

    'environment.delete': (params) => {
      const ws = ctx.requireWorkspace();
      const input = params as DeleteEnvironmentParams;
      ws.environments = ws.environments.filter((item) => item.relativePath !== input.relativePath);
      if (ws.activeEnvironmentId && !ws.environments.some((e) => e.environment.id === ws.activeEnvironmentId)) {
        ws.activeEnvironmentId = null;
      }
      return { deleted: true, snapshot: ws };
    },

    'environment.setActive': (params) => {
      const ws = ctx.requireWorkspace();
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
    },

    'request.save': (params) => {
      const ws = ctx.requireWorkspace();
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
    },

    'request.delete': (params) => {
      const ws = ctx.requireWorkspace();
      const input = params as DeleteRequestParams;
      ws.requests = ws.requests.filter((item) => item.relativePath !== input.relativePath);
      return { deleted: true, snapshot: ws };
    },

    'request.moveOrRename': (params) => {
      const ws = ctx.requireWorkspace();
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
    },

    'folder.save': (params) => {
      const ws = ctx.requireWorkspace();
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
    },

    'variables.inspect': (params) => {
      const input = (params ?? {}) as InspectVariablesParams;
      return ctx.inspectVariables(input.environmentId ?? ctx.workspace?.activeEnvironmentId ?? null);
    },

    'variables.setRuntime': (params) => {
      const input = params as SetRuntimeVariableParams;
      ctx.runtimeVariables.set(input.key, {
        value: input.value,
        isSecret: Boolean(input.isSecret),
      });
      return { updated: true };
    },

    'variables.removeRuntime': (params) => {
      const input = params as RemoveRuntimeVariableParams;
      return { removed: ctx.runtimeVariables.delete(input.key) };
    },

    'variables.clearRuntime': () => {
      ctx.runtimeVariables.clear();
      return { cleared: true };
    },

    'secrets.reveal': (params) => {
      const input = params as RevealSecretParams;
      const scopeKey =
        input.scope === 'environment'
          ? `${input.environmentId ?? ''}:${input.key}`
          : `${input.scope}:${input.key}`;
      return { value: ctx.secretStore.get(scopeKey) ?? null };
    },

    'workspace.previewImport': () => ({
      isSuccess: true,
      detectedFormat: 'PostmanV21',
      sourceName: 'Mock Import',
      folderCount: 0,
      requestCount: 0,
      variableCount: 0,
      folders: [],
      requests: [],
      warnings: [],
      slugCollisions: [],
    }),

    'workspace.applyImport': () => ({
      isSuccess: true,
      createdFolders: 0,
      createdRequests: 0,
      createdEnvironmentName: null,
      warnings: [],
      snapshot: ctx.workspace,
    }),
  };
}

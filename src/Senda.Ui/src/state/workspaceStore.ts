import { create } from 'zustand';
import { sendaClient } from '../ipc/client';
import type {
  EnvironmentDto,
  GlobalConfigDto,
  InspectVariablesResultDto,
  RequestDto,
  SaveItemResultDto,
  SecretScope,
  VariableItemDto,
  WorkspaceChangedEventDto,
  WorkspaceConfigDto,
  WorkspaceSnapshotDto,
} from '../ipc/types';
import { extractErrorMessage } from '../utils/formatters';
import {
  getParentFolderRelativePath,
  getRequestFileBaseName,
  normalizeCollectionFolderPath,
  slugifySegment,
} from '../utils/treeBuilder';
import { attachLoadTestSubscriptions, useLoadTestStore } from './loadTestStore';
import { useRequestEditorStore } from './requestEditorStore';
import { attachRunnerSubscriptions, useRunnerStore } from './runnerStore';
import { useSettingsStore } from './settingsStore';
import { useTabsStore } from './tabsStore';
import { attachTerminalSubscriptions, useTerminalStore } from './terminalStore';
import { useUiStore } from './uiStore';

let workspaceChangedUnsubscribe: (() => void) | null = null;
let hasBootstrapped = false;
let bootstrapPromise: Promise<void> | null = null;

export function resetWorkspaceBootstrapGuardForTests(): void {
  hasBootstrapped = false;
  bootstrapPromise = null;
}

export interface SaveRequestOptions {
  folderRelativePath?: string | null;
  nameOverride?: string;
  skipFolderPrompt?: boolean;
}

interface WorkspaceState {
  platform: string;
  bridgeMode: 'photino' | 'mock';
  globalConfig: GlobalConfigDto | null;
  workspace: WorkspaceSnapshotDto | null;
  inspectedVariables: InspectVariablesResultDto | null;
  selectedRequestPath: string | null;
  isBootstrapping: boolean;
  isLoadingWorkspace: boolean;
  isSaving: boolean;
  errorMessage: string | null;

  bootstrap: () => Promise<void>;
  pickDirectory: (title?: string, defaultPath?: string) => Promise<string | null>;
  openWorkspace: (rootPath: string) => Promise<void>;
  initializeWorkspace: (rootPath: string, workspaceName: string) => Promise<void>;
  closeWorkspace: () => Promise<void>;
  removeRecentWorkspace: (rootPath: string) => Promise<void>;
  clearRecentWorkspaces: () => Promise<void>;
  openWorkspaceInExplorer: (rootPath?: string | null) => Promise<void>;
  setActiveEnvironment: (environmentId: string | null) => Promise<void>;
  refreshVariables: (environmentIdOverride?: string | null) => Promise<void>;
  selectRequest: (relativePath: string) => void;
  selectRequestById: (requestId: string) => void;
  createRequest: (folderRelativePath?: string | null, name?: string) => Promise<void>;
  duplicateRequest: (relativePath: string) => Promise<void>;
  importCurlCommand: (
    curlCommand: string,
    mode?: 'newTab' | 'replaceActiveIfEmpty',
  ) => Promise<{ ok: boolean; errorMessage?: string; warnings?: string[] }>;
  createFolder: (parentFolderRelativePath: string | null, folderName: string) => Promise<void>;
  saveActiveRequest: () => Promise<void>;
  saveRequestById: (requestId: string, options?: SaveRequestOptions) => Promise<boolean>;
  saveAllDirtyRequests: () => Promise<boolean>;
  closeTabAndSync: (requestId: string, mode?: 'request' | 'discard' | 'save') => Promise<void>;
  closeBatchTabsAndSync: (mode: 'others' | 'saved' | 'all', keepRequestId?: string) => void;
  deleteRequest: (relativePath: string) => Promise<void>;
  moveRequest: (currentRelativePath: string, targetFolderRelativePath: string | null) => Promise<void>;
  renameRequest: (
    currentRelativePath: string,
    newName: string,
    targetFolderRelativePath?: string | null,
  ) => Promise<void>;
  applyWorkspaceChanged: (event: WorkspaceChangedEventDto) => Promise<void>;
  reloadActiveRequestFromExternal: () => void;
  saveGlobalConfig: (variables: VariableItemDto[]) => Promise<boolean>;
  saveWorkspaceConfig: (config: WorkspaceConfigDto) => Promise<boolean>;
  saveEnvironment: (
    environment: EnvironmentDto,
    existingRelativePath?: string | null,
  ) => Promise<SaveItemResultDto | null>;
  deleteEnvironment: (relativePath: string, environmentId?: string | null) => Promise<boolean>;
  setRuntimeVariable: (key: string, value: string, isSecret?: boolean) => Promise<boolean>;
  removeRuntimeVariable: (key: string) => Promise<boolean>;
  clearRuntimeVariables: () => Promise<boolean>;
  revealSecret: (
    scope: SecretScope,
    key: string,
    environmentId?: string | null,
  ) => Promise<string | null>;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  platform: 'unknown',
  bridgeMode: sendaClient.mode,
  globalConfig: null,
  workspace: null,
  inspectedVariables: null,
  selectedRequestPath: null,
  isBootstrapping: true,
  isLoadingWorkspace: false,
  isSaving: false,
  errorMessage: null,

  bootstrap: async () => {
    if (hasBootstrapped) {
      return;
    }

    if (bootstrapPromise) {
      return bootstrapPromise;
    }

    const runBootstrap = async () => {
      set({ isBootstrapping: true, errorMessage: null });

      if (!workspaceChangedUnsubscribe) {
        workspaceChangedUnsubscribe = sendaClient.subscribeWorkspaceChanged((event) => {
          void get().applyWorkspaceChanged(event);
        });
      }
      attachRunnerSubscriptions();
      attachLoadTestSubscriptions();
      attachTerminalSubscriptions();

      try {
        const boot = await sendaClient.app.getBootstrap();
        const activeWorkspace = boot.activeWorkspace ?? null;
        useSettingsStore.getState().hydrateFromGlobalConfig(boot.globalConfig.settings);

        useRequestEditorStore.getState().resetAll();
        useRunnerStore.getState().resetAll();
        useLoadTestStore.getState().resetAll();
        useTerminalStore.getState().resetForWorkspace(activeWorkspace?.rootPath ?? null);

        const ephemeralDrafts = activeWorkspace
          ? useRequestEditorStore.getState().hydrateEphemeralDrafts(activeWorkspace.rootPath)
          : [];
        const ephemeralIds = new Set(ephemeralDrafts.map((d) => d.draft.id));

        const activeTabId = activeWorkspace
          ? useTabsStore.getState().hydrateForWorkspace(activeWorkspace, ephemeralIds)
          : null;
        if (!activeWorkspace) {
          useTabsStore.getState().resetAll();
        }
        const initialRequest = activeWorkspace && activeTabId
          ? activeWorkspace.requests.find((r) => r.request.id === activeTabId) ?? null
          : null;

        set({
          platform: boot.platform,
          bridgeMode: sendaClient.mode,
          globalConfig: boot.globalConfig,
          workspace: activeWorkspace,
          selectedRequestPath: initialRequest?.relativePath ?? null,
          isBootstrapping: false,
        });

        if (initialRequest) {
          useRequestEditorStore.getState().loadRequest(initialRequest);
        } else if (activeTabId) {
          useRequestEditorStore.getState().loadEphemeralById(activeTabId);
        }

        if (boot.startupWarning) {
          useUiStore.getState().addToast('info', boot.startupWarning);
        }

        hasBootstrapped = true;
        await get().refreshVariables(activeWorkspace?.activeEnvironmentId ?? null);
        if (activeWorkspace) {
          void useLoadTestStore.getState().loadHistory();
        }
      } catch (error) {
        const message = extractErrorMessage(error);
        set({ isBootstrapping: false, errorMessage: message });
        useUiStore.getState().addToast('error', message);
      } finally {
        bootstrapPromise = null;
      }
    };

    bootstrapPromise = runBootstrap();
    return bootstrapPromise;
  },

  pickDirectory: async (title, defaultPath) => {
    try {
      const result = await sendaClient.workspace.pickDirectory({ title, defaultPath });
      return result.selectedPath;
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      return null;
    }
  },

  openWorkspace: async (rootPath) => {
    const trimmed = rootPath.trim();
    if (!trimmed) {
      useUiStore.getState().addToast('error', 'Please select or enter a workspace folder path.');
      return;
    }

    set({ isLoadingWorkspace: true, errorMessage: null });
    try {
      const snapshot = await sendaClient.workspace.open({ rootPath: trimmed });
      const boot = await sendaClient.app.getBootstrap();

      useRequestEditorStore.getState().resetAll();
      useRunnerStore.getState().resetAll();
      useLoadTestStore.getState().resetAll();
      useTerminalStore.getState().resetForWorkspace(snapshot.rootPath);

      const ephemeralDrafts = useRequestEditorStore
        .getState()
        .hydrateEphemeralDrafts(snapshot.rootPath);
      const ephemeralIds = new Set(ephemeralDrafts.map((d) => d.draft.id));
      const activeTabId = useTabsStore.getState().hydrateForWorkspace(snapshot, ephemeralIds);
      const initialRequest = activeTabId
        ? snapshot.requests.find((r) => r.request.id === activeTabId) ?? null
        : null;

      set({
        globalConfig: boot.globalConfig,
        workspace: snapshot,
        selectedRequestPath: initialRequest?.relativePath ?? null,
        isLoadingWorkspace: false,
      });

      if (initialRequest) {
        useRequestEditorStore.getState().loadRequest(initialRequest);
      } else if (activeTabId) {
        useRequestEditorStore.getState().loadEphemeralById(activeTabId);
      }

      await get().refreshVariables(snapshot.activeEnvironmentId ?? null);
      void useLoadTestStore.getState().loadHistory();
      useUiStore.getState().addToast('success', `Opened workspace "${snapshot.config.name}".`);
    } catch (error) {
      const message = extractErrorMessage(error);
      set({ isLoadingWorkspace: false, errorMessage: message });
      try {
        const refreshedBoot = await sendaClient.app.getBootstrap();
        set({ globalConfig: refreshedBoot.globalConfig });
      } catch {
        // Keep primary error message visible.
      }
      useUiStore.getState().addToast('error', message);
    }
  },

  removeRecentWorkspace: async (rootPath) => {
    try {
      const updated = await sendaClient.workspace.removeRecent({ rootPath });
      set({ globalConfig: updated });
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  clearRecentWorkspaces: async () => {
    try {
      const updated = await sendaClient.workspace.clearRecent();
      set({ globalConfig: updated });
      useUiStore.getState().addToast('info', 'Recent workspaces cleared.');
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  openWorkspaceInExplorer: async (rootPath) => {
    try {
      await sendaClient.workspace.openInExplorer({
        rootPath: rootPath ?? get().workspace?.rootPath ?? null,
      });
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      try {
        const refreshedBoot = await sendaClient.app.getBootstrap();
        set({ globalConfig: refreshedBoot.globalConfig });
      } catch {
        // Ignore refresh error.
      }
    }
  },

  initializeWorkspace: async (rootPath, workspaceName) => {
    const trimmedPath = rootPath.trim();
    const trimmedName = workspaceName.trim();
    if (!trimmedPath || !trimmedName) {
      useUiStore
        .getState()
        .addToast('error', 'Workspace folder path and workspace name are required.');
      return;
    }

    set({ isLoadingWorkspace: true, errorMessage: null });
    try {
      const snapshot = await sendaClient.workspace.init({
        rootPath: trimmedPath,
        workspaceName: trimmedName,
      });
      const boot = await sendaClient.app.getBootstrap();

      set({
        globalConfig: boot.globalConfig,
        workspace: snapshot,
        selectedRequestPath: null,
        isLoadingWorkspace: false,
      });

      useRequestEditorStore.getState().resetAll();
      useRequestEditorStore.getState().hydrateEphemeralDrafts(snapshot.rootPath);
      useRunnerStore.getState().resetAll();
      useTerminalStore.getState().resetForWorkspace(snapshot.rootPath);
      useTabsStore.getState().hydrateForWorkspace(snapshot);
      await get().refreshVariables(snapshot.activeEnvironmentId ?? null);
      useUiStore.getState().addToast('success', `Created workspace "${snapshot.config.name}".`);
    } catch (error) {
      const message = extractErrorMessage(error);
      set({ isLoadingWorkspace: false, errorMessage: message });
      useUiStore.getState().addToast('error', message);
    }
  },

  closeWorkspace: async () => {
    set({ isLoadingWorkspace: true });
    try {
      await sendaClient.workspace.close();
      set({
        workspace: null,
        inspectedVariables: null,
        selectedRequestPath: null,
        isLoadingWorkspace: false,
      });
      useRequestEditorStore.getState().resetAll();
      useRunnerStore.getState().resetAll();
      useLoadTestStore.getState().resetAll();
      useTerminalStore.getState().resetForWorkspace(null);
      useTabsStore.getState().resetAll();
      useUiStore.getState().setActiveView('editor');
    } catch (error) {
      set({ isLoadingWorkspace: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  setActiveEnvironment: async (environmentId) => {
    const currentWorkspace = get().workspace;
    if (!currentWorkspace) {
      return;
    }

    try {
      const result = await sendaClient.environment.setActive({ environmentId });
      set({
        workspace: {
          ...currentWorkspace,
          activeEnvironmentId: result.activeEnvironmentId,
        },
      });
      await get().refreshVariables(result.activeEnvironmentId);
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  refreshVariables: async (environmentIdOverride) => {
    try {
      const envId =
        environmentIdOverride !== undefined
          ? environmentIdOverride
          : get().workspace?.activeEnvironmentId ?? null;
      const inspected = await sendaClient.variables.inspect({ environmentId: envId });
      set({ inspectedVariables: inspected });
    } catch (error) {
      console.warn('[workspaceStore] variables.inspect failed:', error);
    }
  },

  selectRequest: (relativePath) => {
    const workspace = get().workspace;
    if (!workspace) {
      return;
    }

    const found = workspace.requests.find((r) => r.relativePath === relativePath);
    if (!found) {
      return;
    }

    useTabsStore.getState().openTab(found.request.id);
    set({ selectedRequestPath: found.relativePath });
    useRequestEditorStore.getState().loadRequest(found);
  },

  selectRequestById: (requestId) => {
    const workspace = get().workspace;
    if (!workspace) {
      return;
    }

    const found = workspace.requests.find((r) => r.request.id === requestId);
    if (found) {
      useTabsStore.getState().openTab(found.request.id);
      set({ selectedRequestPath: found.relativePath });
      useRequestEditorStore.getState().loadRequest(found);
      return;
    }

    const dirtyEntry = useRequestEditorStore.getState().dirtyDraftsById[requestId];
    if (dirtyEntry?.isEphemeral) {
      useTabsStore.getState().openTab(requestId);
      set({ selectedRequestPath: null });
      useRequestEditorStore.getState().loadEphemeralById(requestId);
    }
  },

  createRequest: async (folderRelativePath = null, name = 'New Request') => {
    const workspace = get().workspace;
    if (!workspace) {
      return;
    }

    const normalizedFolder = folderRelativePath
      ? normalizeCollectionFolderPath(folderRelativePath) || null
      : null;

    const newRequest: RequestDto = {
      id: crypto.randomUUID(),
      name: name.trim() || 'New Request',
      method: 'GET',
      urlTemplate: '',
      queryParams: [],
      headers: [],
      body: { type: 'none' },
      transport: null,
    };

    useRequestEditorStore.getState().openEphemeralDraft(newRequest, normalizedFolder);
    useTabsStore.getState().openTab(newRequest.id);
    set({ selectedRequestPath: null });
  },

  duplicateRequest: async (relativePath) => {
    const workspace = get().workspace;
    if (!workspace) {
      return;
    }

    const existing = workspace.requests.find((r) => r.relativePath === relativePath);
    if (!existing) {
      return;
    }

    const cloned: RequestDto = {
      ...structuredClone(existing.request),
      id: crypto.randomUUID(),
      name: `${existing.request.name} (Copy)`,
    };
    const folderRelativePath = getParentFolderRelativePath(relativePath) || null;

    useRequestEditorStore.getState().openEphemeralDraft(cloned, folderRelativePath);
    useTabsStore.getState().openTab(cloned.id);
    set({ selectedRequestPath: null });
    useUiStore.getState().addToast('info', `Duplicated "${existing.request.name}" as unsaved draft.`);
  },

  importCurlCommand: async (curlCommand, mode = 'newTab') => {
    const workspace = get().workspace;
    if (!workspace) {
      return { ok: false, errorMessage: 'No workspace is open.' };
    }

    try {
      const result = await sendaClient.request.importCurl({ curlCommand });
      if (!result.isSuccess || !result.request) {
        const message = result.errorMessage ?? 'Failed to import cURL command.';
        useUiStore.getState().addToast('error', message);
        return { ok: false, errorMessage: message, warnings: result.warnings };
      }

      const editor = useRequestEditorStore.getState();
      const activeDraft = editor.draft;
      const isActiveEmpty =
        activeDraft !== null &&
        !activeDraft.urlTemplate.trim() &&
        (activeDraft.queryParams?.length ?? 0) === 0 &&
        (activeDraft.headers?.length ?? 0) === 0 &&
        (!activeDraft.body?.type || activeDraft.body.type === 'none');

      if (mode === 'replaceActiveIfEmpty' && isActiveEmpty) {
        editor.replaceActiveDraftFromImport(result.request);
      } else {
        editor.openEphemeralDraft(result.request, null);
        useTabsStore.getState().openTab(result.request.id);
        set({ selectedRequestPath: null });
      }

      useUiStore.getState().setActiveView('editor');
      useUiStore.getState().addToast('success', `Imported "${result.request.name}" from cURL.`);
      if (result.warnings.length > 0) {
        useUiStore.getState().addToast('info', result.warnings[0]);
      }
      return { ok: true, warnings: result.warnings };
    } catch (error) {
      const message = extractErrorMessage(error);
      useUiStore.getState().addToast('error', message);
      return { ok: false, errorMessage: message };
    }
  },

  createFolder: async (parentFolderRelativePath, folderName) => {
    const trimmed = folderName.trim();
    if (!trimmed) {
      useUiStore.getState().addToast('error', 'Folder name cannot be empty.');
      return;
    }

    const parentNormalized = normalizeCollectionFolderPath(parentFolderRelativePath);
    const slug = slugifySegment(trimmed);
    const folderRelativePath = parentNormalized ? `${parentNormalized}/${slug}` : slug;

    set({ isSaving: true });
    try {
      const saved = await sendaClient.folder.save({
        folder: {
          id: crypto.randomUUID(),
          name: trimmed,
          relativePath: folderRelativePath,
          itemOrder: [],
        },
      });

      set({
        workspace: saved.snapshot,
        isSaving: false,
      });
      useUiStore.getState().addToast('success', `Created folder "${trimmed}".`);
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  saveActiveRequest: async () => {
    const activeDraft = useRequestEditorStore.getState().draft;
    if (!activeDraft) {
      return;
    }
    await get().saveRequestById(activeDraft.id);
  },

  saveRequestById: async (requestId, options) => {
    const workspace = get().workspace;
    if (!workspace) {
      return false;
    }

    const editorState = useRequestEditorStore.getState();
    const isActive = editorState.draft?.id === requestId;
    const dirtyEntry = editorState.dirtyDraftsById[requestId];
    const targetDraft = isActive ? editorState.draft : dirtyEntry?.draft ?? null;
    const existingRelativePath = isActive
      ? editorState.sourceRelativePath
      : dirtyEntry?.sourceRelativePath ?? null;
    const isEphemeral = isActive ? editorState.isEphemeral : Boolean(dirtyEntry?.isEphemeral);
    const defaultFolder = isActive
      ? editorState.defaultFolderRelativePath
      : dirtyEntry?.defaultFolderRelativePath ?? null;

    if (!targetDraft) {
      return false;
    }

    if (
      isEphemeral &&
      !options?.skipFolderPrompt &&
      options?.folderRelativePath === undefined &&
      !defaultFolder
    ) {
      useUiStore.getState().setSaveRequestModalTarget({ requestId, closeTabAfterSave: false });
      return false;
    }

    const effectiveRequest: RequestDto =
      options?.nameOverride && options.nameOverride.trim()
        ? { ...targetDraft, name: options.nameOverride.trim() }
        : targetDraft;

    const folderRelativePath =
      options?.folderRelativePath !== undefined
        ? normalizeCollectionFolderPath(options.folderRelativePath) || null
        : existingRelativePath
          ? getParentFolderRelativePath(existingRelativePath) || null
          : defaultFolder;

    set({ isSaving: true });
    try {
      const saved = await sendaClient.request.save({
        request: effectiveRequest,
        folderRelativePath,
        existingRelativePath,
      });

      set({
        workspace: saved.snapshot,
        selectedRequestPath: isActive ? saved.relativePath : get().selectedRequestPath,
        isSaving: false,
      });

      const persisted = saved.snapshot.requests.find((r) => r.relativePath === saved.relativePath);
      useRequestEditorStore
        .getState()
        .markSaved(saved.relativePath, persisted?.request ?? effectiveRequest);

      useUiStore.getState().addToast('success', 'Request saved.');
      return true;
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      return false;
    }
  },

  saveAllDirtyRequests: async () => {
    const dirtyIds = Object.keys(useRequestEditorStore.getState().dirtyDraftsById);
    for (const requestId of dirtyIds) {
      const ok = await get().saveRequestById(requestId, { skipFolderPrompt: true });
      if (!ok) {
        return false;
      }
    }
    return true;
  },

  closeTabAndSync: async (requestId, mode = 'request') => {
    const editorState = useRequestEditorStore.getState();
    const dirtyEntry = editorState.dirtyDraftsById[requestId];
    const isDirty = Boolean(dirtyEntry);

    const confirmUnsaved = useSettingsStore.getState().settings.general.confirmUnsavedTabClose;
    if (mode === 'request' && isDirty && confirmUnsaved) {
      useTabsStore.getState().requestCloseTab(requestId, true);
      return;
    }

    if (mode === 'request' && isDirty && !confirmUnsaved) {
      mode = 'discard';
    }

    if (mode === 'save' && isDirty) {
      if (dirtyEntry?.isEphemeral && !dirtyEntry.defaultFolderRelativePath) {
        useTabsStore.getState().cancelPendingClose();
        useUiStore.getState().setSaveRequestModalTarget({ requestId, closeTabAfterSave: true });
        return;
      }

      const savedOk = await get().saveRequestById(requestId);
      if (!savedOk) {
        return;
      }
    }

    const workspace = get().workspace;
    const persisted = workspace?.requests.find((r) => r.request.id === requestId) ?? null;

    if (mode === 'discard' && isDirty) {
      useRequestEditorStore.getState().discardDraft(requestId, persisted);
    }

    const nextActiveId = useTabsStore.getState().closeTabImmediate(requestId);
    const nextPersisted = nextActiveId
      ? get().workspace?.requests.find((r) => r.request.id === nextActiveId) ?? null
      : null;

    if (nextPersisted) {
      set({ selectedRequestPath: nextPersisted.relativePath });
      useRequestEditorStore.getState().loadRequest(nextPersisted);
    } else if (nextActiveId && useRequestEditorStore.getState().loadEphemeralById(nextActiveId)) {
      set({ selectedRequestPath: null });
    } else {
      set({ selectedRequestPath: null });
      useRequestEditorStore.getState().clearEditor();
    }
  },

  closeBatchTabsAndSync: (mode, keepRequestId) => {
    const dirtyIds = new Set(Object.keys(useRequestEditorStore.getState().dirtyDraftsById));
    const tabs = useTabsStore.getState();
    let nextActiveId: string | null = null;
    let skippedDirtyCount = 0;

    if (mode === 'others' && keepRequestId) {
      const result = tabs.closeOtherTabs(keepRequestId, dirtyIds);
      nextActiveId = result.nextActiveId;
      skippedDirtyCount = result.skippedDirtyCount;
    } else if (mode === 'saved') {
      nextActiveId = tabs.closeSavedTabs(dirtyIds).nextActiveId;
    } else {
      const result = tabs.closeAllTabs(dirtyIds);
      nextActiveId = result.nextActiveId;
      skippedDirtyCount = result.skippedDirtyCount;
    }

    const nextPersisted = nextActiveId
      ? get().workspace?.requests.find((r) => r.request.id === nextActiveId) ?? null
      : null;

    if (nextPersisted) {
      set({ selectedRequestPath: nextPersisted.relativePath });
      useRequestEditorStore.getState().loadRequest(nextPersisted);
    } else if (nextActiveId && useRequestEditorStore.getState().loadEphemeralById(nextActiveId)) {
      set({ selectedRequestPath: null });
    } else {
      set({ selectedRequestPath: null });
      useRequestEditorStore.getState().clearEditor();
    }

    if (skippedDirtyCount > 0) {
      useUiStore
        .getState()
        .addToast(
          'info',
          `Kept ${skippedDirtyCount} unsaved tab${skippedDirtyCount === 1 ? '' : 's'} open.`,
        );
    }
  },

  deleteRequest: async (relativePath) => {
    const deletedRequestId = get().workspace?.requests.find(
      (r) => r.relativePath === relativePath,
    )?.request.id;

    set({ isSaving: true });
    try {
      const result = await sendaClient.request.delete({ relativePath });
      if (deletedRequestId) {
        useRequestEditorStore.getState().removeRequestState(deletedRequestId);
        useRunnerStore.getState().removeStepsByRequestId(deletedRequestId);
        useLoadTestStore.getState().removeStepsByRequestId(deletedRequestId);
      }

      const nextActiveTabId = deletedRequestId
        ? useTabsStore.getState().closeTabImmediate(deletedRequestId)
        : useTabsStore.getState().activeTabId;

      const activePath = get().selectedRequestPath;
      let nextSelectedPath = activePath;

      if (activePath === relativePath) {
        const nextPersisted = nextActiveTabId
          ? result.snapshot.requests.find((r) => r.request.id === nextActiveTabId) ?? null
          : null;
        nextSelectedPath = nextPersisted?.relativePath ?? null;
        if (nextPersisted) {
          useRequestEditorStore.getState().loadRequest(nextPersisted);
        } else {
          useRequestEditorStore.getState().clearEditor();
        }
      }

      set({
        workspace: result.snapshot,
        selectedRequestPath: nextSelectedPath,
        isSaving: false,
      });
      useUiStore.getState().addToast('info', 'Request deleted.');
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  moveRequest: async (currentRelativePath, targetFolderRelativePath) => {
    const workspace = get().workspace;
    if (!workspace) {
      return;
    }

    const existing = workspace.requests.find((r) => r.relativePath === currentRelativePath);
    if (!existing) {
      return;
    }

    const currentFolder = getParentFolderRelativePath(currentRelativePath);
    const targetFolder = normalizeCollectionFolderPath(targetFolderRelativePath);
    if (currentFolder === targetFolder) {
      return;
    }

    const fileBaseName = getRequestFileBaseName(currentRelativePath) || existing.request.name;
    const isActive = get().selectedRequestPath === currentRelativePath;

    set({ isSaving: true });
    try {
      const moved = await sendaClient.request.moveOrRename({
        currentRelativePath,
        targetFolderRelativePath: targetFolder || null,
        newFileBaseName: fileBaseName,
      });

      set({
        workspace: moved.snapshot,
        selectedRequestPath: isActive ? moved.relativePath : get().selectedRequestPath,
        isSaving: false,
      });

      useRequestEditorStore.getState().applyMoveToRequest(existing.request.id, moved.relativePath);
      useUiStore
        .getState()
        .addToast('success', `Moved "${existing.request.name}" to ${targetFolder || 'root'}.`);
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  renameRequest: async (currentRelativePath, newName, targetFolderRelativePath) => {
    const trimmed = newName.trim();
    if (!trimmed) {
      return;
    }

    const workspace = get().workspace;
    if (!workspace) {
      return;
    }

    const existing = workspace.requests.find((r) => r.relativePath === currentRelativePath);
    if (!existing) {
      return;
    }

    const targetFolder =
      targetFolderRelativePath !== undefined
        ? normalizeCollectionFolderPath(targetFolderRelativePath)
        : getParentFolderRelativePath(currentRelativePath);

    const requestId = existing.request.id;
    const hasDirtyDraft = Boolean(useRequestEditorStore.getState().dirtyDraftsById[requestId]);

    set({ isSaving: true });
    try {
      const moved = await sendaClient.request.moveOrRename({
        currentRelativePath,
        targetFolderRelativePath: targetFolder || null,
        newFileBaseName: trimmed,
      });

      const updatedRequest: RequestDto = {
        ...existing.request,
        name: trimmed,
      };

      const saved = await sendaClient.request.save({
        request: updatedRequest,
        folderRelativePath: targetFolder || null,
        existingRelativePath: moved.relativePath,
      });

      const isActive = get().selectedRequestPath === currentRelativePath;
      set({
        workspace: saved.snapshot,
        selectedRequestPath: isActive ? saved.relativePath : get().selectedRequestPath,
        isSaving: false,
      });

      if (hasDirtyDraft) {
        useRequestEditorStore
          .getState()
          .applyRenameToRequest(requestId, saved.relativePath, trimmed);
      } else if (isActive) {
        const persisted = saved.snapshot.requests.find((r) => r.relativePath === saved.relativePath);
        if (persisted) {
          useRequestEditorStore.getState().markSaved(saved.relativePath, persisted.request);
        }
      }

      useUiStore.getState().addToast('success', `Renamed to "${trimmed}".`);
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  applyWorkspaceChanged: async (event) => {
    const currentSelected = get().selectedRequestPath;
    const prevRequests = get().workspace?.requests ?? [];
    const nextRequestIds = new Set(event.snapshot.requests.map((r) => r.request.id));
    for (const prev of prevRequests) {
      if (!nextRequestIds.has(prev.request.id)) {
        useRunnerStore.getState().removeStepsByRequestId(prev.request.id);
        useLoadTestStore.getState().removeStepsByRequestId(prev.request.id);
      }
    }

    useRequestEditorStore.getState().reconcileWithWorkspace(event.snapshot);
    const dirtyIds = new Set(Object.keys(useRequestEditorStore.getState().dirtyDraftsById));
    useTabsStore.getState().reconcileWithWorkspace(event.snapshot, dirtyIds);

    const reconciledPath = useRequestEditorStore.getState().sourceRelativePath;
    let nextSelectedPath: string | null = null;

    if (
      reconciledPath &&
      event.snapshot.requests.some((r) => r.relativePath === reconciledPath)
    ) {
      nextSelectedPath = reconciledPath;
    } else if (
      currentSelected &&
      event.snapshot.requests.some((r) => r.relativePath === currentSelected)
    ) {
      nextSelectedPath = currentSelected;
    }

    set({
      workspace: event.snapshot,
      selectedRequestPath: nextSelectedPath,
    });

    useTerminalStore.getState().scheduleGitRefresh();
    await get().refreshVariables(event.snapshot.activeEnvironmentId ?? null);
  },

  reloadActiveRequestFromExternal: () => {
    useRequestEditorStore.getState().reloadFromExternal();
    set({
      selectedRequestPath: useRequestEditorStore.getState().sourceRelativePath,
    });
  },

  saveGlobalConfig: async (variables) => {
    const currentGlobal = get().globalConfig;
    set({ isSaving: true });
    try {
      const updated = await sendaClient.global.saveConfig({
        config: {
          variables,
          recentWorkspaces: currentGlobal?.recentWorkspaces ?? [],
          settings: useSettingsStore.getState().settings,
        },
        replaceRecentWorkspaces: false,
      });
      set({ globalConfig: updated, isSaving: false });
      await get().refreshVariables();
      useUiStore.getState().addToast('success', 'Global variables saved.');
      return true;
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      return false;
    }
  },

  saveWorkspaceConfig: async (config) => {
    set({ isSaving: true });
    try {
      const snapshot = await sendaClient.workspace.saveConfig({ config });
      set({ workspace: snapshot, isSaving: false });
      await get().refreshVariables(snapshot.activeEnvironmentId ?? null);
      useUiStore.getState().addToast('success', 'Workspace variables saved.');
      return true;
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      return false;
    }
  },

  saveEnvironment: async (environment, existingRelativePath = null) => {
    set({ isSaving: true });
    try {
      const saved = await sendaClient.environment.save({
        environment,
        existingRelativePath,
      });
      set({ workspace: saved.snapshot, isSaving: false });
      await get().refreshVariables(saved.snapshot.activeEnvironmentId ?? null);
      useUiStore.getState().addToast('success', `Saved environment "${environment.name}".`);
      return saved;
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      return null;
    }
  },

  deleteEnvironment: async (relativePath, environmentId = null) => {
    set({ isSaving: true });
    try {
      const result = await sendaClient.environment.delete({
        relativePath,
        environmentId,
      });
      set({ workspace: result.snapshot, isSaving: false });
      await get().refreshVariables(result.snapshot.activeEnvironmentId ?? null);
      useUiStore.getState().addToast('info', 'Environment deleted.');
      return true;
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      return false;
    }
  },

  setRuntimeVariable: async (key, value, isSecret = false) => {
    const trimmedKey = key.trim();
    if (!trimmedKey) {
      useUiStore.getState().addToast('error', 'Variable key is required.');
      return false;
    }

    try {
      await sendaClient.variables.setRuntime({
        key: trimmedKey,
        value,
        isSecret,
      });
      await get().refreshVariables();
      useUiStore.getState().addToast('success', `Updated runtime variable "${trimmedKey}".`);
      return true;
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      return false;
    }
  },

  removeRuntimeVariable: async (key) => {
    try {
      await sendaClient.variables.removeRuntime({ key });
      await get().refreshVariables();
      return true;
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      return false;
    }
  },

  clearRuntimeVariables: async () => {
    try {
      await sendaClient.variables.clearRuntime();
      await get().refreshVariables();
      useUiStore.getState().addToast('info', 'Cleared all runtime variables.');
      return true;
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      return false;
    }
  },

  revealSecret: async (scope, key, environmentId = null) => {
    try {
      const result = await sendaClient.secrets.reveal({
        scope,
        key,
        environmentId,
      });
      return result.value ?? null;
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      return null;
    }
  },
}));

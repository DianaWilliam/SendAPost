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
  normalizeCollectionFolderPath,
  slugifySegment,
} from '../utils/treeBuilder';
import { useRequestEditorStore } from './requestEditorStore';
import { attachRunnerSubscriptions, useRunnerStore } from './runnerStore';
import { useTabsStore } from './tabsStore';
import { useUiStore } from './uiStore';

let workspaceChangedUnsubscribe: (() => void) | null = null;
let hasBootstrapped = false;
let bootstrapPromise: Promise<void> | null = null;

export function resetWorkspaceBootstrapGuardForTests(): void {
  hasBootstrapped = false;
  bootstrapPromise = null;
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
  setActiveEnvironment: (environmentId: string | null) => Promise<void>;
  refreshVariables: (environmentIdOverride?: string | null) => Promise<void>;
  selectRequest: (relativePath: string) => void;
  selectRequestById: (requestId: string) => void;
  createRequest: (folderRelativePath?: string | null, name?: string) => Promise<void>;
  duplicateRequest: (relativePath: string) => Promise<void>;
  createFolder: (parentFolderRelativePath: string | null, folderName: string) => Promise<void>;
  saveActiveRequest: () => Promise<void>;
  saveRequestById: (requestId: string) => Promise<boolean>;
  closeTabAndSync: (requestId: string, mode?: 'request' | 'discard' | 'save') => Promise<void>;
  closeBatchTabsAndSync: (mode: 'others' | 'saved' | 'all', keepRequestId?: string) => void;
  deleteRequest: (relativePath: string) => Promise<void>;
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

      try {
        const boot = await sendaClient.app.getBootstrap();
        const activeWorkspace = boot.activeWorkspace ?? null;

        useRequestEditorStore.getState().resetAll();
        useRunnerStore.getState().resetAll();

        const activeTabId = activeWorkspace
          ? useTabsStore.getState().hydrateForWorkspace(activeWorkspace)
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
        }

        hasBootstrapped = true;
        await get().refreshVariables(activeWorkspace?.activeEnvironmentId ?? null);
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

      const activeTabId = useTabsStore.getState().hydrateForWorkspace(snapshot);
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
      }

      await get().refreshVariables(snapshot.activeEnvironmentId ?? null);
      useUiStore.getState().addToast('success', `Opened workspace "${snapshot.config.name}".`);
    } catch (error) {
      const message = extractErrorMessage(error);
      set({ isLoadingWorkspace: false, errorMessage: message });
      useUiStore.getState().addToast('error', message);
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
      useRunnerStore.getState().resetAll();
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
    if (!found) {
      return;
    }

    useTabsStore.getState().openTab(found.request.id);
    set({ selectedRequestPath: found.relativePath });
    useRequestEditorStore.getState().loadRequest(found);
  },

  createRequest: async (folderRelativePath = null, name = 'New Request') => {
    const workspace = get().workspace;
    if (!workspace) {
      return;
    }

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

    set({ isSaving: true });
    try {
      const normalizedFolder = normalizeCollectionFolderPath(folderRelativePath);
      const saved = await sendaClient.request.save({
        request: newRequest,
        folderRelativePath: normalizedFolder || null,
        existingRelativePath: null,
      });

      set({
        workspace: saved.snapshot,
        selectedRequestPath: saved.relativePath,
        isSaving: false,
      });

      const persisted = saved.snapshot.requests.find((r) => r.relativePath === saved.relativePath);
      useTabsStore.getState().openTab(newRequest.id);
      if (persisted) {
        useRequestEditorStore.getState().loadRequest(persisted);
      }
      useUiStore.getState().addToast('success', `Created "${newRequest.name}".`);
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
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

    set({ isSaving: true });
    try {
      const saved = await sendaClient.request.save({
        request: cloned,
        folderRelativePath,
        existingRelativePath: null,
      });

      set({
        workspace: saved.snapshot,
        selectedRequestPath: saved.relativePath,
        isSaving: false,
      });

      useTabsStore.getState().openTab(cloned.id);
      const persisted = saved.snapshot.requests.find((r) => r.relativePath === saved.relativePath);
      if (persisted) {
        useRequestEditorStore.getState().loadRequest(persisted);
      }
      useUiStore.getState().addToast('success', `Duplicated "${existing.request.name}".`);
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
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

  saveRequestById: async (requestId) => {
    const workspace = get().workspace;
    if (!workspace) {
      return false;
    }

    const editorState = useRequestEditorStore.getState();
    const isActive = editorState.draft?.id === requestId;
    const targetDraft = isActive
      ? editorState.draft
      : editorState.dirtyDraftsById[requestId]?.draft ?? null;
    const existingRelativePath = isActive
      ? editorState.sourceRelativePath
      : editorState.dirtyDraftsById[requestId]?.sourceRelativePath ?? null;

    if (!targetDraft) {
      return false;
    }

    const folderRelativePath = existingRelativePath
      ? getParentFolderRelativePath(existingRelativePath) || null
      : null;

    set({ isSaving: true });
    try {
      const saved = await sendaClient.request.save({
        request: targetDraft,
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
        .markSaved(saved.relativePath, persisted?.request ?? targetDraft);

      useUiStore.getState().addToast('success', 'Request saved.');
      return true;
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      return false;
    }
  },

  closeTabAndSync: async (requestId, mode = 'request') => {
    const editorState = useRequestEditorStore.getState();
    const isDirty = Boolean(editorState.dirtyDraftsById[requestId]);

    if (mode === 'request' && isDirty) {
      useTabsStore.getState().requestCloseTab(requestId, true);
      return;
    }

    if (mode === 'save' && isDirty) {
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

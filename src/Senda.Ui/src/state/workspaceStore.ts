import { create } from 'zustand';
import { sendaClient } from '../ipc/client';
import type {
  GlobalConfigDto,
  InspectVariablesResultDto,
  RequestDto,
  WorkspaceChangedEventDto,
  WorkspaceSnapshotDto,
} from '../ipc/types';
import { extractErrorMessage } from '../utils/formatters';
import {
  getParentFolderRelativePath,
  normalizeCollectionFolderPath,
  slugifySegment,
} from '../utils/treeBuilder';
import { useRequestEditorStore } from './requestEditorStore';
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
  createRequest: (folderRelativePath?: string | null, name?: string) => Promise<void>;
  createFolder: (parentFolderRelativePath: string | null, folderName: string) => Promise<void>;
  saveActiveRequest: () => Promise<void>;
  deleteRequest: (relativePath: string) => Promise<void>;
  renameRequest: (
    currentRelativePath: string,
    newName: string,
    targetFolderRelativePath?: string | null,
  ) => Promise<void>;
  applyWorkspaceChanged: (event: WorkspaceChangedEventDto) => Promise<void>;
  reloadActiveRequestFromExternal: () => void;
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

      try {
        const boot = await sendaClient.app.getBootstrap();
        const activeWorkspace = boot.activeWorkspace ?? null;
        const firstRequest = activeWorkspace?.requests[0] ?? null;

        set({
          platform: boot.platform,
          bridgeMode: sendaClient.mode,
          globalConfig: boot.globalConfig,
          workspace: activeWorkspace,
          selectedRequestPath: firstRequest?.relativePath ?? null,
          isBootstrapping: false,
        });

        useRequestEditorStore.getState().resetAll();
        if (firstRequest) {
          useRequestEditorStore.getState().loadRequest(firstRequest);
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
      const firstRequest = snapshot.requests[0] ?? null;

      set({
        globalConfig: boot.globalConfig,
        workspace: snapshot,
        selectedRequestPath: firstRequest?.relativePath ?? null,
        isLoadingWorkspace: false,
      });

      useRequestEditorStore.getState().resetAll();
      if (firstRequest) {
        useRequestEditorStore.getState().loadRequest(firstRequest);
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
      if (persisted) {
        useRequestEditorStore.getState().loadRequest(persisted);
      }
      useUiStore.getState().addToast('success', `Created "${newRequest.name}".`);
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
    const editorState = useRequestEditorStore.getState();
    const workspace = get().workspace;
    if (!workspace || !editorState.draft) {
      return;
    }

    const existingRelativePath = editorState.sourceRelativePath;
    const folderRelativePath = existingRelativePath
      ? getParentFolderRelativePath(existingRelativePath) || null
      : null;

    set({ isSaving: true });
    try {
      const saved = await sendaClient.request.save({
        request: editorState.draft,
        folderRelativePath,
        existingRelativePath,
      });

      set({
        workspace: saved.snapshot,
        selectedRequestPath: saved.relativePath,
        isSaving: false,
      });

      const persisted = saved.snapshot.requests.find((r) => r.relativePath === saved.relativePath);
      useRequestEditorStore
        .getState()
        .markSaved(saved.relativePath, persisted?.request ?? editorState.draft);

      useUiStore.getState().addToast('success', 'Request saved.');
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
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
      }

      const activePath = get().selectedRequestPath;
      let nextSelectedPath = activePath;

      if (activePath === relativePath) {
        const nextFirst = result.snapshot.requests[0] ?? null;
        nextSelectedPath = nextFirst?.relativePath ?? null;
        if (nextFirst) {
          useRequestEditorStore.getState().loadRequest(nextFirst);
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
}));

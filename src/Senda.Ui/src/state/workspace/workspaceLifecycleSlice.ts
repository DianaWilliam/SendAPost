import { translate } from '../../i18n/translator';
import { sendaClient } from '../../ipc/client';
import { extractErrorMessage } from '../../utils/formatters';
import { attachLoadTestSubscriptions, useLoadTestStore } from '../loadTestStore';
import { useRequestEditorStore } from '../requestEditorStore';
import { attachRunnerSubscriptions, useRunnerStore } from '../runnerStore';
import { useSettingsStore } from '../settingsStore';
import { useTabsStore } from '../tabsStore';
import { attachTerminalSubscriptions, useTerminalStore } from '../terminalStore';
import { useUiStore } from '../uiStore';
import type { WorkspaceLifecycleSlice, WorkspaceSliceCreator } from './types';

let workspaceChangedUnsubscribe: (() => void) | null = null;
let hasBootstrapped = false;
let bootstrapPromise: Promise<void> | null = null;

export function resetWorkspaceBootstrapGuardForTests(): void {
  hasBootstrapped = false;
  bootstrapPromise = null;
}

export const createWorkspaceLifecycleSlice: WorkspaceSliceCreator<WorkspaceLifecycleSlice> = (
  set,
  get,
) => ({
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
        const initialRequest =
          activeWorkspace && activeTabId
            ? (activeWorkspace.requests.find((r) => r.request.id === activeTabId) ?? null)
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
    const language = useSettingsStore.getState().settings.language;
    const trimmed = rootPath.trim();
    if (!trimmed) {
      useUiStore.getState().addToast('error', translate(language, 'workspace.toastFolderRequired'));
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
        ? (snapshot.requests.find((r) => r.request.id === activeTabId) ?? null)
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
      useUiStore.getState().addToast(
        'success',
        translate(useSettingsStore.getState().settings.language, 'workspace.toastOpened', {
          name: snapshot.config.name,
        }),
      );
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
      useUiStore
        .getState()
        .addToast(
          'info',
          translate(useSettingsStore.getState().settings.language, 'workspace.toastClearedRecent'),
        );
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
    const language = useSettingsStore.getState().settings.language;
    const trimmedPath = rootPath.trim();
    const trimmedName = workspaceName.trim();
    if (!trimmedPath || !trimmedName) {
      useUiStore
        .getState()
        .addToast('error', translate(language, 'workspace.toastPathAndNameRequired'));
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
      useUiStore.getState().addToast(
        'success',
        translate(useSettingsStore.getState().settings.language, 'workspace.toastCreated', {
          name: snapshot.config.name,
        }),
      );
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

    if (reconciledPath && event.snapshot.requests.some((r) => r.relativePath === reconciledPath)) {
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
});

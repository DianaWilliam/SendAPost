import { translate } from '../../i18n/translator';
import { sendaClient } from '../../ipc/client';
import { extractErrorMessage } from '../../utils/formatters';
import { useSettingsStore } from '../settingsStore';
import { useUiStore } from '../uiStore';
import type { VariablesSlice, WorkspaceSliceCreator } from './types';

export const createVariablesSlice: WorkspaceSliceCreator<VariablesSlice> = (set, get) => ({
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
          : (get().workspace?.activeEnvironmentId ?? null);
      const inspected = await sendaClient.variables.inspect({ environmentId: envId });
      set({ inspectedVariables: inspected });
    } catch (error) {
      console.warn('[workspaceStore] variables.inspect failed:', error);
    }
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
      useUiStore
        .getState()
        .addToast(
          'success',
          translate(useSettingsStore.getState().settings.language, 'variables.toastGlobalSaved'),
        );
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
      useUiStore
        .getState()
        .addToast(
          'success',
          translate(useSettingsStore.getState().settings.language, 'variables.toastWorkspaceSaved'),
        );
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
      useUiStore.getState().addToast(
        'success',
        translate(useSettingsStore.getState().settings.language, 'variables.toastEnvSaved', {
          name: environment.name,
        }),
      );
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
      useUiStore
        .getState()
        .addToast(
          'info',
          translate(useSettingsStore.getState().settings.language, 'variables.toastEnvDeleted'),
        );
      return true;
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      return false;
    }
  },

  setRuntimeVariable: async (key, value, isSecret = false) => {
    const language = useSettingsStore.getState().settings.language;
    const trimmedKey = key.trim();
    if (!trimmedKey) {
      useUiStore.getState().addToast('error', translate(language, 'variables.toastKeyRequired'));
      return false;
    }

    try {
      await sendaClient.variables.setRuntime({
        key: trimmedKey,
        value,
        isSecret,
      });
      await get().refreshVariables();
      useUiStore
        .getState()
        .addToast(
          'success',
          translate(language, 'variables.toastRuntimeUpdated', { key: trimmedKey }),
        );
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
      useUiStore
        .getState()
        .addToast(
          'info',
          translate(useSettingsStore.getState().settings.language, 'variables.toastRuntimeCleared'),
        );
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
});

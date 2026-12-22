import { translate } from '../../i18n/translator';
import { sendaClient } from '../../ipc/client';
import type { RequestDto } from '../../ipc/types';
import { extractErrorMessage } from '../../utils/formatters';
import {
  getParentFolderRelativePath,
  getRequestFileBaseName,
  normalizeCollectionFolderPath,
  slugifySegment,
} from '../../utils/treeBuilder';
import { useLoadTestStore } from '../loadTestStore';
import { useRequestEditorStore } from '../requestEditorStore';
import { useRunnerStore } from '../runnerStore';
import { useSettingsStore } from '../settingsStore';
import { useTabsStore } from '../tabsStore';
import { useUiStore } from '../uiStore';
import type { RequestCrudSlice, WorkspaceSliceCreator } from './types';

export const createRequestCrudSlice: WorkspaceSliceCreator<RequestCrudSlice> = (set, get) => ({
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

  createRequest: async (folderRelativePath = null, name) => {
    const workspace = get().workspace;
    if (!workspace) {
      return;
    }

    const defaultName = translate(
      useSettingsStore.getState().settings.language,
      'request.defaultName',
    );
    const normalizedFolder = folderRelativePath
      ? normalizeCollectionFolderPath(folderRelativePath) || null
      : null;

    const newRequest: RequestDto = {
      id: crypto.randomUUID(),
      name: (name ?? defaultName).trim() || defaultName,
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
    useUiStore.getState().addToast(
      'info',
      translate(useSettingsStore.getState().settings.language, 'request.toastDuplicated', {
        name: existing.request.name,
      }),
    );
  },

  importCurlCommand: async (curlCommand, mode = 'newTab') => {
    const workspace = get().workspace;
    const language = useSettingsStore.getState().settings.language;
    if (!workspace) {
      return {
        ok: false,
        errorMessage: translate(language, 'workspace.toastNoOpen'),
      };
    }

    try {
      const result = await sendaClient.request.importCurl({ curlCommand });
      if (!result.isSuccess || !result.request) {
        const message = result.errorMessage ?? translate(language, 'request.toastImportCurlFailed');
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
      useUiStore
        .getState()
        .addToast(
          'success',
          translate(language, 'request.toastImportedCurl', { name: result.request.name }),
        );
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
    const language = useSettingsStore.getState().settings.language;
    const trimmed = folderName.trim();
    if (!trimmed) {
      useUiStore.getState().addToast('error', translate(language, 'sidebar.toastFolderEmpty'));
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
      useUiStore
        .getState()
        .addToast('success', translate(language, 'sidebar.toastFolderCreated', { name: trimmed }));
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
    const targetDraft = isActive ? editorState.draft : (dirtyEntry?.draft ?? null);
    const existingRelativePath = isActive
      ? editorState.sourceRelativePath
      : (dirtyEntry?.sourceRelativePath ?? null);
    const isEphemeral = isActive ? editorState.isEphemeral : Boolean(dirtyEntry?.isEphemeral);
    const defaultFolder = isActive
      ? editorState.defaultFolderRelativePath
      : (dirtyEntry?.defaultFolderRelativePath ?? null);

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

      useUiStore
        .getState()
        .addToast(
          'success',
          translate(useSettingsStore.getState().settings.language, 'request.toastSaved'),
        );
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
      ? (get().workspace?.requests.find((r) => r.request.id === nextActiveId) ?? null)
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
      ? (get().workspace?.requests.find((r) => r.request.id === nextActiveId) ?? null)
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
      const language = useSettingsStore.getState().settings.language;
      const key =
        skippedDirtyCount === 1 ? 'tabs.toastKeptUnsavedSingular' : 'tabs.toastKeptUnsavedPlural';
      useUiStore
        .getState()
        .addToast('info', translate(language, key, { count: skippedDirtyCount }));
    }
  },

  deleteRequest: async (relativePath) => {
    const deletedRequestId = get().workspace?.requests.find((r) => r.relativePath === relativePath)
      ?.request.id;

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
          ? (result.snapshot.requests.find((r) => r.request.id === nextActiveTabId) ?? null)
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
      useUiStore
        .getState()
        .addToast(
          'info',
          translate(useSettingsStore.getState().settings.language, 'request.toastDeleted'),
        );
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
      const language = useSettingsStore.getState().settings.language;
      useUiStore.getState().addToast(
        'success',
        translate(language, 'request.toastMoved', {
          name: existing.request.name,
          folder: targetFolder || translate(language, 'request.rootFolderName'),
        }),
      );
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
        const persisted = saved.snapshot.requests.find(
          (r) => r.relativePath === saved.relativePath,
        );
        if (persisted) {
          useRequestEditorStore.getState().markSaved(saved.relativePath, persisted.request);
        }
      }

      useUiStore.getState().addToast(
        'success',
        translate(useSettingsStore.getState().settings.language, 'request.toastRenamed', {
          name: trimmed,
        }),
      );
    } catch (error) {
      set({ isSaving: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },
});

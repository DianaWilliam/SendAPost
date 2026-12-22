import { create } from 'zustand';
import { sendaClient } from '../ipc/client';
import type {
  ExecuteRequestResultDto,
  GetResponseBodyResultDto,
  PersistedRequestDto,
  RequestDto,
  WorkspaceSnapshotDto,
} from '../ipc/types';
import { extractErrorMessage } from '../utils/formatters';
import {
  loadWorkspaceEphemeralDrafts,
  saveWorkspaceEphemeralDrafts,
  type PersistedEphemeralDraft,
} from '../utils/storage';
import { useResponseInspectionStore } from './responseInspectionStore';
import { useUiStore } from './uiStore';

export type RequestTab = 'params' | 'headers' | 'body' | 'auth' | 'vars';
export type ResponseTab = 'body' | 'table' | 'jsonpath' | 'headers' | 'resolution';

export interface DirtyDraftEntry {
  draft: RequestDto;
  sourceRelativePath: string | null;
  isEphemeral?: boolean;
  defaultFolderRelativePath?: string | null;
}

function persistEphemeralDrafts(
  workspaceRootPath: string | null,
  dirtyDraftsById: Record<string, DirtyDraftEntry>,
): void {
  if (!workspaceRootPath) {
    return;
  }

  const ephemeral: PersistedEphemeralDraft[] = Object.values(dirtyDraftsById)
    .filter((entry) => entry.isEphemeral)
    .map((entry) => ({
      draft: entry.draft,
      defaultFolderRelativePath: entry.defaultFolderRelativePath ?? null,
    }));

  saveWorkspaceEphemeralDrafts(workspaceRootPath, ephemeral);
}

export interface RequestExecutionState {
  activeExecutionId: string | null;
  isExecuting: boolean;
  lastResult: ExecuteRequestResultDto | null;
  loadedChunk: GetResponseBodyResultDto | null;
  loadedBodyText: string;
  isLoadingChunk: boolean;
}

function createEmptyExecutionState(): RequestExecutionState {
  return {
    activeExecutionId: null,
    isExecuting: false,
    lastResult: null,
    loadedChunk: null,
    loadedBodyText: '',
    isLoadingChunk: false,
  };
}

function normalizeRequestDraft(request: RequestDto): RequestDto {
  const cloned = structuredClone(request);
  return {
    id: cloned.id,
    name: cloned.name,
    method: (cloned.method ?? 'GET').toUpperCase(),
    urlTemplate: cloned.urlTemplate ?? '',
    pathParams: cloned.pathParams ?? [],
    queryParams: cloned.queryParams ?? [],
    headers: cloned.headers ?? [],
    variables: cloned.variables ?? [],
    body: cloned.body ?? { type: 'none' },
    transport: cloned.transport ?? null,
    auth: cloned.auth ?? null,
  };
}

interface RequestEditorState {
  workspaceRootPath: string | null;
  sourceRelativePath: string | null;
  draft: RequestDto | null;
  isDirty: boolean;
  isEphemeral: boolean;
  defaultFolderRelativePath: string | null;
  hasExternalConflict: boolean;
  externalRequest: RequestDto | null;
  externalRelativePath: string | null;
  activeExecutionId: string | null;
  isExecuting: boolean;
  lastResult: ExecuteRequestResultDto | null;
  loadedChunk: GetResponseBodyResultDto | null;
  loadedBodyText: string;
  isLoadingChunk: boolean;
  activeRequestTab: RequestTab;
  activeResponseTab: ResponseTab;
  dirtyDraftsById: Record<string, DirtyDraftEntry>;
  executionsByRequestId: Record<string, RequestExecutionState>;

  hydrateEphemeralDrafts: (workspaceRootPath: string) => PersistedEphemeralDraft[];
  openEphemeralDraft: (draft: RequestDto, defaultFolderRelativePath?: string | null) => void;
  loadEphemeralById: (requestId: string) => boolean;
  replaceActiveDraftFromImport: (imported: RequestDto) => void;
  loadRequest: (persisted: PersistedRequestDto) => void;
  clearEditor: () => void;
  resetAll: () => void;
  removeRequestState: (requestId: string) => void;
  applyRenameToRequest: (requestId: string, newRelativePath: string, newName: string) => void;
  applyMoveToRequest: (requestId: string, newRelativePath: string) => void;
  updateDraft: (updater: (current: RequestDto) => RequestDto) => void;
  markSaved: (newRelativePath: string, savedRequest: RequestDto) => void;
  discardDraft: (requestId: string, persisted?: PersistedRequestDto | null) => void;
  reconcileWithWorkspace: (snapshot: WorkspaceSnapshotDto | null) => void;
  reloadFromExternal: () => void;
  keepLocalChanges: () => void;
  setActiveRequestTab: (tab: RequestTab) => void;
  setActiveResponseTab: (tab: ResponseTab) => void;
  executeActiveRequest: (environmentId: string | null) => Promise<void>;
  cancelActiveExecution: () => Promise<void>;
  loadResponseBodyChunk: (
    responseId: string,
    offset?: number,
    maxLength?: number,
    append?: boolean,
  ) => Promise<void>;
}

export const useRequestEditorStore = create<RequestEditorState>((set, get) => ({
  workspaceRootPath: null,
  sourceRelativePath: null,
  draft: null,
  isDirty: false,
  isEphemeral: false,
  defaultFolderRelativePath: null,
  hasExternalConflict: false,
  externalRequest: null,
  externalRelativePath: null,
  activeExecutionId: null,
  isExecuting: false,
  lastResult: null,
  loadedChunk: null,
  loadedBodyText: '',
  isLoadingChunk: false,
  activeRequestTab: 'params',
  activeResponseTab: 'body',
  dirtyDraftsById: {},
  executionsByRequestId: {},

  hydrateEphemeralDrafts: (workspaceRootPath) => {
    const persisted = loadWorkspaceEphemeralDrafts(workspaceRootPath);
    const nextDirty: Record<string, DirtyDraftEntry> = { ...get().dirtyDraftsById };

    for (const item of persisted) {
      const normalized = normalizeRequestDraft(item.draft);
      nextDirty[normalized.id] = {
        draft: normalized,
        sourceRelativePath: null,
        isEphemeral: true,
        defaultFolderRelativePath: item.defaultFolderRelativePath ?? null,
      };
    }

    set({
      workspaceRootPath,
      dirtyDraftsById: nextDirty,
    });
    return persisted;
  },

  openEphemeralDraft: (draft, defaultFolderRelativePath = null) => {
    const normalized = normalizeRequestDraft(draft);
    const execState = get().executionsByRequestId[normalized.id] ?? createEmptyExecutionState();
    const nextDirty: Record<string, DirtyDraftEntry> = {
      ...get().dirtyDraftsById,
      [normalized.id]: {
        draft: normalized,
        sourceRelativePath: null,
        isEphemeral: true,
        defaultFolderRelativePath: defaultFolderRelativePath ?? null,
      },
    };

    set({
      sourceRelativePath: null,
      draft: normalized,
      isDirty: true,
      isEphemeral: true,
      defaultFolderRelativePath: defaultFolderRelativePath ?? null,
      hasExternalConflict: false,
      externalRequest: null,
      externalRelativePath: null,
      activeExecutionId: execState.activeExecutionId,
      isExecuting: execState.isExecuting,
      lastResult: execState.lastResult,
      loadedChunk: execState.loadedChunk,
      loadedBodyText: execState.loadedBodyText,
      isLoadingChunk: execState.isLoadingChunk,
      dirtyDraftsById: nextDirty,
    });
    persistEphemeralDrafts(get().workspaceRootPath, nextDirty);
  },

  loadEphemeralById: (requestId) => {
    const entry = get().dirtyDraftsById[requestId];
    if (!entry || !entry.isEphemeral) {
      return false;
    }

    const execState = get().executionsByRequestId[requestId] ?? createEmptyExecutionState();
    set({
      sourceRelativePath: null,
      draft: normalizeRequestDraft(entry.draft),
      isDirty: true,
      isEphemeral: true,
      defaultFolderRelativePath: entry.defaultFolderRelativePath ?? null,
      hasExternalConflict: false,
      externalRequest: null,
      externalRelativePath: null,
      activeExecutionId: execState.activeExecutionId,
      isExecuting: execState.isExecuting,
      lastResult: execState.lastResult,
      loadedChunk: execState.loadedChunk,
      loadedBodyText: execState.loadedBodyText,
      isLoadingChunk: execState.isLoadingChunk,
    });
    return true;
  },

  replaceActiveDraftFromImport: (imported) => {
    const current = get().draft;
    if (!current) {
      return;
    }

    const merged = normalizeRequestDraft({
      ...imported,
      id: current.id,
    });
    const existingDirty = get().dirtyDraftsById[current.id];
    const isEphemeral = existingDirty?.isEphemeral ?? get().isEphemeral;
    const defaultFolderRelativePath =
      existingDirty?.defaultFolderRelativePath ?? get().defaultFolderRelativePath;
    const sourceRelativePath = isEphemeral ? null : get().sourceRelativePath;

    const nextDirty: Record<string, DirtyDraftEntry> = {
      ...get().dirtyDraftsById,
      [current.id]: {
        draft: merged,
        sourceRelativePath,
        isEphemeral,
        defaultFolderRelativePath,
      },
    };

    set({
      draft: merged,
      isDirty: true,
      dirtyDraftsById: nextDirty,
    });

    if (isEphemeral) {
      persistEphemeralDrafts(get().workspaceRootPath, nextDirty);
    }
  },

  loadRequest: (persisted) => {
    const requestId = persisted.request.id;
    const dirtyEntry = get().dirtyDraftsById[requestId];
    const execState = get().executionsByRequestId[requestId] ?? createEmptyExecutionState();

    set({
      sourceRelativePath: persisted.relativePath,
      draft: dirtyEntry
        ? normalizeRequestDraft(dirtyEntry.draft)
        : normalizeRequestDraft(persisted.request),
      isDirty: Boolean(dirtyEntry),
      isEphemeral: false,
      defaultFolderRelativePath: null,
      hasExternalConflict: false,
      externalRequest: null,
      externalRelativePath: null,
      activeExecutionId: execState.activeExecutionId,
      isExecuting: execState.isExecuting,
      lastResult: execState.lastResult,
      loadedChunk: execState.loadedChunk,
      loadedBodyText: execState.loadedBodyText,
      isLoadingChunk: execState.isLoadingChunk,
    });
  },

  clearEditor: () => {
    const emptyExec = createEmptyExecutionState();
    set({
      sourceRelativePath: null,
      draft: null,
      isDirty: false,
      isEphemeral: false,
      defaultFolderRelativePath: null,
      hasExternalConflict: false,
      externalRequest: null,
      externalRelativePath: null,
      ...emptyExec,
    });
  },

  resetAll: () => {
    useResponseInspectionStore.getState().clear();
    const emptyExec = createEmptyExecutionState();
    set({
      workspaceRootPath: null,
      sourceRelativePath: null,
      draft: null,
      isDirty: false,
      isEphemeral: false,
      defaultFolderRelativePath: null,
      hasExternalConflict: false,
      externalRequest: null,
      externalRelativePath: null,
      ...emptyExec,
      dirtyDraftsById: {},
      executionsByRequestId: {},
    });
  },

  removeRequestState: (requestId) => {
    set((state) => {
      const removedWasEphemeral = Boolean(state.dirtyDraftsById[requestId]?.isEphemeral);
      const nextDirty = { ...state.dirtyDraftsById };
      delete nextDirty[requestId];
      const nextExecs = { ...state.executionsByRequestId };
      delete nextExecs[requestId];

      if (removedWasEphemeral) {
        persistEphemeralDrafts(state.workspaceRootPath, nextDirty);
      }

      const isActive = state.draft?.id === requestId;
      if (!isActive) {
        return {
          dirtyDraftsById: nextDirty,
          executionsByRequestId: nextExecs,
        };
      }

      return {
        sourceRelativePath: null,
        draft: null,
        isDirty: false,
        isEphemeral: false,
        defaultFolderRelativePath: null,
        hasExternalConflict: false,
        externalRequest: null,
        externalRelativePath: null,
        ...createEmptyExecutionState(),
        dirtyDraftsById: nextDirty,
        executionsByRequestId: nextExecs,
      };
    });
  },

  applyRenameToRequest: (requestId, newRelativePath, newName) => {
    set((state) => {
      const existingDirty = state.dirtyDraftsById[requestId];
      const nextDirty = { ...state.dirtyDraftsById };

      if (existingDirty) {
        nextDirty[requestId] = {
          draft: { ...existingDirty.draft, name: newName },
          sourceRelativePath: newRelativePath,
        };
      }

      if (state.draft?.id !== requestId) {
        return { dirtyDraftsById: nextDirty };
      }

      return {
        sourceRelativePath: newRelativePath,
        draft: { ...state.draft, name: newName },
        dirtyDraftsById: nextDirty,
      };
    });
  },

  applyMoveToRequest: (requestId, newRelativePath) => {
    set((state) => {
      const existingDirty = state.dirtyDraftsById[requestId];
      const nextDirty = { ...state.dirtyDraftsById };

      if (existingDirty) {
        nextDirty[requestId] = {
          ...existingDirty,
          sourceRelativePath: newRelativePath,
        };
      }

      if (state.draft?.id !== requestId) {
        return { dirtyDraftsById: nextDirty };
      }

      return {
        sourceRelativePath: newRelativePath,
        dirtyDraftsById: nextDirty,
      };
    });
  },

  updateDraft: (updater) => {
    const current = get().draft;
    if (!current) {
      return;
    }

    const nextDraft = updater(current);
    const sourceRelativePath = get().sourceRelativePath;
    const isEphemeral = get().isEphemeral;
    const defaultFolderRelativePath = get().defaultFolderRelativePath;

    set((state) => {
      const nextDirty: Record<string, DirtyDraftEntry> = {
        ...state.dirtyDraftsById,
        [nextDraft.id]: {
          draft: nextDraft,
          sourceRelativePath: isEphemeral ? null : sourceRelativePath,
          isEphemeral,
          defaultFolderRelativePath: isEphemeral ? defaultFolderRelativePath : null,
        },
      };
      if (isEphemeral) {
        persistEphemeralDrafts(state.workspaceRootPath, nextDirty);
      }
      return {
        draft: nextDraft,
        isDirty: true,
        dirtyDraftsById: nextDirty,
      };
    });
  },

  markSaved: (newRelativePath, savedRequest) => {
    set((state) => {
      const wasEphemeral = Boolean(state.dirtyDraftsById[savedRequest.id]?.isEphemeral);
      const nextDirty = { ...state.dirtyDraftsById };
      delete nextDirty[savedRequest.id];

      if (wasEphemeral) {
        persistEphemeralDrafts(state.workspaceRootPath, nextDirty);
      }

      if (state.draft?.id !== savedRequest.id) {
        return { dirtyDraftsById: nextDirty };
      }

      return {
        sourceRelativePath: newRelativePath,
        draft: normalizeRequestDraft(savedRequest),
        isDirty: false,
        isEphemeral: false,
        defaultFolderRelativePath: null,
        hasExternalConflict: false,
        externalRequest: null,
        externalRelativePath: null,
        dirtyDraftsById: nextDirty,
      };
    });
  },

  discardDraft: (requestId, persisted) => {
    set((state) => {
      const wasEphemeral = Boolean(state.dirtyDraftsById[requestId]?.isEphemeral);
      const nextDirty = { ...state.dirtyDraftsById };
      delete nextDirty[requestId];

      if (wasEphemeral) {
        persistEphemeralDrafts(state.workspaceRootPath, nextDirty);
      }

      if (state.draft?.id !== requestId) {
        return { dirtyDraftsById: nextDirty };
      }

      if (!persisted) {
        return {
          sourceRelativePath: null,
          draft: null,
          isDirty: false,
          isEphemeral: false,
          defaultFolderRelativePath: null,
          hasExternalConflict: false,
          externalRequest: null,
          externalRelativePath: null,
          ...createEmptyExecutionState(),
          dirtyDraftsById: nextDirty,
        };
      }

      return {
        sourceRelativePath: persisted.relativePath,
        draft: normalizeRequestDraft(persisted.request),
        isDirty: false,
        isEphemeral: false,
        defaultFolderRelativePath: null,
        hasExternalConflict: false,
        externalRequest: null,
        externalRelativePath: null,
        dirtyDraftsById: nextDirty,
      };
    });
  },

  reconcileWithWorkspace: (snapshot) => {
    if (!snapshot) {
      get().resetAll();
      return;
    }

    const requestsById = new Map(snapshot.requests.map((item) => [item.request.id, item]));
    const currentDirty = get().dirtyDraftsById;
    let dirtyMapChanged = false;
    const syncedDirty: Record<string, DirtyDraftEntry> = { ...currentDirty };

    for (const [id, entry] of Object.entries(currentDirty)) {
      if (entry.isEphemeral) {
        continue;
      }
      const persisted = requestsById.get(id);
      if (persisted && persisted.relativePath !== entry.sourceRelativePath) {
        syncedDirty[id] = {
          ...entry,
          sourceRelativePath: persisted.relativePath,
        };
        dirtyMapChanged = true;
      }
    }

    if (dirtyMapChanged) {
      set({ dirtyDraftsById: syncedDirty });
    }

    const { sourceRelativePath, draft, isDirty, isEphemeral } = get();
    if (!draft || isEphemeral) {
      return;
    }

    const found =
      snapshot.requests.find((item) => item.relativePath === sourceRelativePath) ??
      snapshot.requests.find((item) => item.request.id === draft.id);

    if (!found) {
      if (isDirty) {
        set({
          hasExternalConflict: true,
          externalRequest: null,
          externalRelativePath: null,
        });
      } else {
        get().clearEditor();
      }
      return;
    }

    const normalizedIncoming = normalizeRequestDraft(found.request);
    if (!isDirty) {
      set({
        sourceRelativePath: found.relativePath,
        draft: normalizedIncoming,
        hasExternalConflict: false,
        externalRequest: null,
        externalRelativePath: null,
      });
      return;
    }

    const normalizedDraft = normalizeRequestDraft(draft);
    const sameContent =
      JSON.stringify(normalizedDraft) === JSON.stringify(normalizedIncoming) &&
      sourceRelativePath === found.relativePath;

    if (!sameContent) {
      set({
        hasExternalConflict: true,
        externalRequest: normalizedIncoming,
        externalRelativePath: found.relativePath,
      });
    }
  },

  reloadFromExternal: () => {
    const { draft, externalRequest, externalRelativePath } = get();
    const activeId = draft?.id;

    set((state) => {
      const nextDirty = { ...state.dirtyDraftsById };
      if (activeId) {
        delete nextDirty[activeId];
      }
      return { dirtyDraftsById: nextDirty };
    });

    if (!externalRequest) {
      get().clearEditor();
      return;
    }

    set({
      sourceRelativePath: externalRelativePath ?? get().sourceRelativePath,
      draft: normalizeRequestDraft(externalRequest),
      isDirty: false,
      hasExternalConflict: false,
      externalRequest: null,
      externalRelativePath: null,
    });
  },

  keepLocalChanges: () => {
    set({
      hasExternalConflict: false,
      externalRequest: null,
      externalRelativePath: null,
    });
  },

  setActiveRequestTab: (tab) => set({ activeRequestTab: tab }),
  setActiveResponseTab: (tab) => set({ activeResponseTab: tab }),

  executeActiveRequest: async (environmentId) => {
    const draft = get().draft;
    if (!draft) {
      return;
    }

    const requestId = draft.id;
    const prevExec = get().executionsByRequestId[requestId] ?? createEmptyExecutionState();
    const previousId = prevExec.activeExecutionId;
    if (previousId) {
      void sendaClient.request.cancel({ executionId: previousId }).catch(() => {});
    }

    const executionId = crypto.randomUUID();
    const startedExec: RequestExecutionState = {
      ...prevExec,
      activeExecutionId: executionId,
      isExecuting: true,
      loadedChunk: null,
      loadedBodyText: '',
      isLoadingChunk: false,
    };

    set((state) => {
      const isStillActive = state.draft?.id === requestId;
      return {
        executionsByRequestId: {
          ...state.executionsByRequestId,
          [requestId]: startedExec,
        },
        ...(isStillActive
          ? {
              activeExecutionId: executionId,
              isExecuting: true,
              loadedChunk: null,
              loadedBodyText: '',
              isLoadingChunk: false,
            }
          : {}),
      };
    });

    try {
      const result = await sendaClient.request.execute({
        request: draft,
        executionId,
        environmentId,
      });

      set((state) => {
        const currentExec = state.executionsByRequestId[requestId];
        if (!currentExec || currentExec.activeExecutionId !== executionId) {
          return state;
        }

        const updatedExec: RequestExecutionState = {
          ...currentExec,
          lastResult: result,
        };
        const isStillActive = state.draft?.id === requestId;

        return {
          executionsByRequestId: {
            ...state.executionsByRequestId,
            [requestId]: updatedExec,
          },
          ...(isStillActive
            ? {
                lastResult: result,
                activeResponseTab: 'body' as ResponseTab,
              }
            : {}),
        };
      });
    } catch (error) {
      const currentExec = get().executionsByRequestId[requestId];
      if (currentExec?.activeExecutionId === executionId) {
        useUiStore.getState().addToast('error', extractErrorMessage(error));
      }
    } finally {
      set((state) => {
        const currentExec = state.executionsByRequestId[requestId];
        if (!currentExec || currentExec.activeExecutionId !== executionId) {
          return state;
        }

        const finalizedExec: RequestExecutionState = {
          ...currentExec,
          activeExecutionId: null,
          isExecuting: false,
        };
        const isStillActive = state.draft?.id === requestId;

        return {
          executionsByRequestId: {
            ...state.executionsByRequestId,
            [requestId]: finalizedExec,
          },
          ...(isStillActive
            ? {
                activeExecutionId: null,
                isExecuting: false,
              }
            : {}),
        };
      });
    }
  },

  cancelActiveExecution: async () => {
    const requestId = get().draft?.id;
    const executionId = requestId
      ? (get().executionsByRequestId[requestId]?.activeExecutionId ?? null)
      : null;
    if (!executionId) {
      return;
    }

    try {
      await sendaClient.request.cancel({ executionId });
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  loadResponseBodyChunk: async (responseId, offset = 0, maxLength = 262144, append = false) => {
    const requestId = get().draft?.id;
    if (!requestId) {
      return;
    }

    set((state) => {
      const currentExec = state.executionsByRequestId[requestId] ?? createEmptyExecutionState();
      const isStillActive = state.draft?.id === requestId;
      return {
        executionsByRequestId: {
          ...state.executionsByRequestId,
          [requestId]: { ...currentExec, isLoadingChunk: true },
        },
        ...(isStillActive ? { isLoadingChunk: true } : {}),
      };
    });

    try {
      const chunk = await sendaClient.response.getBody({
        responseId,
        offset,
        maxLength,
      });

      set((state) => {
        const currentExec = state.executionsByRequestId[requestId];
        if (!currentExec || currentExec.lastResult?.response?.responseId !== responseId) {
          return state;
        }

        const nextBodyText = append
          ? `${currentExec.loadedBodyText}${chunk.textContent ?? ''}`
          : (chunk.textContent ?? '');
        const updatedExec: RequestExecutionState = {
          ...currentExec,
          loadedChunk: chunk,
          loadedBodyText: nextBodyText,
        };
        const isStillActive = state.draft?.id === requestId;

        return {
          executionsByRequestId: {
            ...state.executionsByRequestId,
            [requestId]: updatedExec,
          },
          ...(isStillActive
            ? {
                loadedChunk: chunk,
                loadedBodyText: nextBodyText,
              }
            : {}),
        };
      });
    } catch (error) {
      const currentExec = get().executionsByRequestId[requestId];
      if (currentExec?.lastResult?.response?.responseId === responseId) {
        useUiStore.getState().addToast('error', extractErrorMessage(error));
      }
    } finally {
      set((state) => {
        const currentExec = state.executionsByRequestId[requestId];
        if (!currentExec) {
          return state;
        }
        const isStillActive = state.draft?.id === requestId;
        return {
          executionsByRequestId: {
            ...state.executionsByRequestId,
            [requestId]: { ...currentExec, isLoadingChunk: false },
          },
          ...(isStillActive ? { isLoadingChunk: false } : {}),
        };
      });
    }
  },
}));

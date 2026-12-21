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
import { useResponseInspectionStore } from './responseInspectionStore';
import { useUiStore } from './uiStore';

export type RequestTab = 'params' | 'headers' | 'body';
export type ResponseTab = 'body' | 'table' | 'jsonpath' | 'headers' | 'resolution';

export interface DirtyDraftEntry {
  draft: RequestDto;
  sourceRelativePath: string | null;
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
    queryParams: cloned.queryParams ?? [],
    headers: cloned.headers ?? [],
    body: cloned.body ?? { type: 'none' },
    transport: cloned.transport ?? null,
  };
}

interface RequestEditorState {
  sourceRelativePath: string | null;
  draft: RequestDto | null;
  isDirty: boolean;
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

  loadRequest: (persisted: PersistedRequestDto) => void;
  clearEditor: () => void;
  resetAll: () => void;
  removeRequestState: (requestId: string) => void;
  applyRenameToRequest: (requestId: string, newRelativePath: string, newName: string) => void;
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
  sourceRelativePath: null,
  draft: null,
  isDirty: false,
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
      sourceRelativePath: null,
      draft: null,
      isDirty: false,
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
      const nextDirty = { ...state.dirtyDraftsById };
      delete nextDirty[requestId];
      const nextExecs = { ...state.executionsByRequestId };
      delete nextExecs[requestId];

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

  updateDraft: (updater) => {
    const current = get().draft;
    if (!current) {
      return;
    }

    const nextDraft = updater(current);
    const sourceRelativePath = get().sourceRelativePath;

    set((state) => ({
      draft: nextDraft,
      isDirty: true,
      dirtyDraftsById: {
        ...state.dirtyDraftsById,
        [nextDraft.id]: {
          draft: nextDraft,
          sourceRelativePath,
        },
      },
    }));
  },

  markSaved: (newRelativePath, savedRequest) => {
    set((state) => {
      const nextDirty = { ...state.dirtyDraftsById };
      delete nextDirty[savedRequest.id];

      if (state.draft?.id !== savedRequest.id) {
        return { dirtyDraftsById: nextDirty };
      }

      return {
        sourceRelativePath: newRelativePath,
        draft: normalizeRequestDraft(savedRequest),
        isDirty: false,
        hasExternalConflict: false,
        externalRequest: null,
        externalRelativePath: null,
        dirtyDraftsById: nextDirty,
      };
    });
  },

  discardDraft: (requestId, persisted) => {
    set((state) => {
      const nextDirty = { ...state.dirtyDraftsById };
      delete nextDirty[requestId];

      if (state.draft?.id !== requestId) {
        return { dirtyDraftsById: nextDirty };
      }

      if (!persisted) {
        return {
          sourceRelativePath: null,
          draft: null,
          isDirty: false,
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

    const { sourceRelativePath, draft, isDirty } = get();
    if (!draft) {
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
      ? get().executionsByRequestId[requestId]?.activeExecutionId ?? null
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

import { create } from 'zustand';
import { translate } from '../i18n/translator';
import { sendaClient } from '../ipc/client';
import { IpcErrorCodes, RpcClientError, type InspectResponseResultDto } from '../ipc/types';
import { extractErrorMessage } from '../utils/formatters';
import { useSettingsStore } from './settingsStore';

const MAX_INSPECTION_CACHE_ENTRIES = 12;
const inFlightInspections = new Map<string, Promise<InspectResponseResultDto | null>>();

export interface ResponseInspectionEntry {
  data: InspectResponseResultDto | null;
  isLoading: boolean;
  error: string | null;
  expired: boolean;
}

interface ResponseInspectionState {
  entries: Record<string, ResponseInspectionEntry>;
  order: string[];
  ensureInspected: (responseId: string) => Promise<InspectResponseResultDto | null>;
  markExpired: (responseId: string) => void;
  clear: () => void;
}

function upsertEntryWithLru(
  entries: Record<string, ResponseInspectionEntry>,
  order: string[],
  responseId: string,
  entry: ResponseInspectionEntry,
): { entries: Record<string, ResponseInspectionEntry>; order: string[] } {
  const nextOrder = [...order.filter((id) => id !== responseId), responseId];
  const nextEntries: Record<string, ResponseInspectionEntry> = {
    ...entries,
    [responseId]: entry,
  };

  while (nextOrder.length > MAX_INSPECTION_CACHE_ENTRIES) {
    const evicted = nextOrder.shift();
    if (evicted) {
      delete nextEntries[evicted];
    }
  }

  return { entries: nextEntries, order: nextOrder };
}

export const useResponseInspectionStore = create<ResponseInspectionState>((set, get) => ({
  entries: {},
  order: [],

  ensureInspected: async (responseId) => {
    const existing = get().entries[responseId];
    if (existing?.data || existing?.expired) {
      return existing.data;
    }

    const active = inFlightInspections.get(responseId);
    if (active) {
      return active;
    }

    set((state) =>
      upsertEntryWithLru(state.entries, state.order, responseId, {
        data: state.entries[responseId]?.data ?? null,
        isLoading: true,
        error: null,
        expired: false,
      }),
    );

    const promise = (async () => {
      try {
        const data = await sendaClient.response.inspect({ responseId });
        set((state) => {
          // Avoid resurrecting entries if clear() ran while this request was in flight.
          if (!state.order.includes(responseId)) {
            return state;
          }
          return upsertEntryWithLru(state.entries, state.order, responseId, {
            data,
            isLoading: false,
            error: null,
            expired: false,
          });
        });
        return data;
      } catch (error) {
        const isNotFound = error instanceof RpcClientError && error.code === IpcErrorCodes.NotFound;
        set((state) => {
          if (!state.order.includes(responseId)) {
            return state;
          }
          return upsertEntryWithLru(state.entries, state.order, responseId, {
            data: null,
            isLoading: false,
            error: isNotFound
              ? translate(useSettingsStore.getState().settings.language, 'response.expiredCache')
              : extractErrorMessage(error),
            expired: isNotFound,
          });
        });
        return null;
      } finally {
        inFlightInspections.delete(responseId);
      }
    })();

    inFlightInspections.set(responseId, promise);
    return promise;
  },

  markExpired: (responseId) => {
    set((state) =>
      upsertEntryWithLru(state.entries, state.order, responseId, {
        data: state.entries[responseId]?.data ?? null,
        isLoading: false,
        error: translate(useSettingsStore.getState().settings.language, 'response.expiredCache'),
        expired: true,
      }),
    );
  },

  clear: () => {
    inFlightInspections.clear();
    set({ entries: {}, order: [] });
  },
}));

import { create } from 'zustand';

export type ToastKind = 'info' | 'success' | 'error';
export type EnvironmentsModalTab = 'environments' | 'workspace' | 'global';

export interface ToastItem {
  id: string;
  kind: ToastKind;
  message: string;
}

interface UiState {
  toasts: ToastItem[];
  showDiagnostics: boolean;
  environmentsModalTab: EnvironmentsModalTab | null;
  showVariablesDrawer: boolean;
  addToast: (kind: ToastKind, message: string) => void;
  dismissToast: (id: string) => void;
  setShowDiagnostics: (show: boolean) => void;
  openEnvironmentsModal: (tab?: EnvironmentsModalTab) => void;
  closeEnvironmentsModal: () => void;
  setShowVariablesDrawer: (show: boolean) => void;
}

export const useUiStore = create<UiState>((set) => ({
  toasts: [],
  showDiagnostics: false,
  environmentsModalTab: null,
  showVariablesDrawer: false,

  addToast: (kind, message) => {
    const id = `toast-${crypto.randomUUID()}`;
    set((state) => ({
      toasts: [...state.toasts, { id, kind, message }],
    }));

    setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((item) => item.id !== id),
      }));
    }, 4000);
  },

  dismissToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((item) => item.id !== id),
    }));
  },

  setShowDiagnostics: (show) => {
    set({ showDiagnostics: show });
  },

  openEnvironmentsModal: (tab = 'environments') => {
    set({ environmentsModalTab: tab });
  },

  closeEnvironmentsModal: () => {
    set({ environmentsModalTab: null });
  },

  setShowVariablesDrawer: (show) => {
    set({ showVariablesDrawer: show });
  },
}));

import { create } from 'zustand';
import {
  DEFAULT_SPLIT_RATIO,
  clampSidebarWidth,
  clampSplitRatio,
  loadLayoutPrefs,
  saveLayoutPrefs,
  type SplitOrientation,
} from '../utils/storage';

export type { SplitOrientation };
export type ToastKind = 'info' | 'success' | 'error';
export type EnvironmentsModalTab = 'environments' | 'workspace' | 'global';
export type AppWorkspaceView = 'editor' | 'runner';

const initialLayout = loadLayoutPrefs();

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
  activeView: AppWorkspaceView;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  splitRatio: number;
  splitOrientation: SplitOrientation;
  showCommandPalette: boolean;
  commandPaletteInitialQuery: string;
  showShortcutsModal: boolean;
  addToast: (kind: ToastKind, message: string) => void;
  dismissToast: (id: string) => void;
  setShowDiagnostics: (show: boolean) => void;
  openEnvironmentsModal: (tab?: EnvironmentsModalTab) => void;
  closeEnvironmentsModal: () => void;
  setShowVariablesDrawer: (show: boolean) => void;
  setActiveView: (view: AppWorkspaceView) => void;
  setSidebarWidth: (width: number) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setSplitRatio: (ratio: number) => void;
  resetSplitRatio: () => void;
  setSplitOrientation: (orientation: SplitOrientation) => void;
  toggleSplitOrientation: () => void;
  openCommandPalette: (initialQuery?: string) => void;
  closeCommandPalette: () => void;
  setShowShortcutsModal: (show: boolean) => void;
}

export const useUiStore = create<UiState>((set, get) => ({
  toasts: [],
  showDiagnostics: false,
  environmentsModalTab: null,
  showVariablesDrawer: false,
  activeView: 'editor',
  sidebarWidth: initialLayout.sidebarWidth,
  sidebarCollapsed: initialLayout.sidebarCollapsed,
  splitRatio: initialLayout.splitRatio,
  splitOrientation: initialLayout.splitOrientation,
  showCommandPalette: false,
  commandPaletteInitialQuery: '',
  showShortcutsModal: false,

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

  setActiveView: (view) => {
    set({ activeView: view });
  },

  setSidebarWidth: (width) => {
    const nextWidth = clampSidebarWidth(width);
    set({ sidebarWidth: nextWidth });
    const state = get();
    saveLayoutPrefs({
      sidebarWidth: nextWidth,
      sidebarCollapsed: state.sidebarCollapsed,
      splitRatio: state.splitRatio,
      splitOrientation: state.splitOrientation,
    });
  },

  setSidebarCollapsed: (collapsed) => {
    set({ sidebarCollapsed: collapsed });
    const state = get();
    saveLayoutPrefs({
      sidebarWidth: state.sidebarWidth,
      sidebarCollapsed: collapsed,
      splitRatio: state.splitRatio,
      splitOrientation: state.splitOrientation,
    });
  },

  toggleSidebarCollapsed: () => {
    const next = !get().sidebarCollapsed;
    get().setSidebarCollapsed(next);
  },

  setSplitRatio: (ratio) => {
    const nextRatio = clampSplitRatio(ratio);
    set({ splitRatio: nextRatio });
    const state = get();
    saveLayoutPrefs({
      sidebarWidth: state.sidebarWidth,
      sidebarCollapsed: state.sidebarCollapsed,
      splitRatio: nextRatio,
      splitOrientation: state.splitOrientation,
    });
  },

  resetSplitRatio: () => {
    get().setSplitRatio(DEFAULT_SPLIT_RATIO);
  },

  setSplitOrientation: (orientation) => {
    set({ splitOrientation: orientation });
    const state = get();
    saveLayoutPrefs({
      sidebarWidth: state.sidebarWidth,
      sidebarCollapsed: state.sidebarCollapsed,
      splitRatio: state.splitRatio,
      splitOrientation: orientation,
    });
  },

  toggleSplitOrientation: () => {
    const next: SplitOrientation =
      get().splitOrientation === 'horizontal' ? 'vertical' : 'horizontal';
    get().setSplitOrientation(next);
  },

  openCommandPalette: (initialQuery = '') => {
    set({ showCommandPalette: true, commandPaletteInitialQuery: initialQuery });
  },

  closeCommandPalette: () => {
    set({ showCommandPalette: false, commandPaletteInitialQuery: '' });
  },

  setShowShortcutsModal: (show) => {
    set({ showShortcutsModal: show });
  },
}));

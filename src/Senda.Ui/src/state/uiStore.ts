import { create } from 'zustand';
import {
  DEFAULT_SPLIT_RATIO,
  clampSidebarWidth,
  clampSplitRatio,
  clampTerminalHeight,
  loadLayoutPrefs,
  saveLayoutPrefs,
  type SplitOrientation,
} from '../utils/storage';

export type { SplitOrientation };
export type ToastKind = 'info' | 'success' | 'error';
export type EnvironmentsModalTab = 'environments' | 'workspace' | 'global';
export type AppWorkspaceView = 'editor' | 'runner' | 'load';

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
  terminalOpen: boolean;
  terminalHeight: number;
  showCommandPalette: boolean;
  commandPaletteInitialQuery: string;
  showShortcutsModal: boolean;
  showSettingsModal: boolean;
  showCreateWorkspaceModal: boolean;
  showImportCurlModal: boolean;
  showImportCollectionModal: boolean;
  showExportCurlModal: boolean;
  showHistoryPanel: boolean;
  saveRequestModalTarget: { requestId: string; closeTabAfterSave: boolean } | null;
  moveRequestModalPath: string | null;
  pendingWorkspaceAction:
    | { kind: 'open'; rootPath: string; name: string }
    | { kind: 'close' }
    | null;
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
  setTerminalOpen: (open: boolean) => void;
  toggleTerminalOpen: () => void;
  setTerminalHeight: (height: number) => void;
  openCommandPalette: (initialQuery?: string) => void;
  closeCommandPalette: () => void;
  setShowShortcutsModal: (show: boolean) => void;
  setShowSettingsModal: (show: boolean) => void;
  setShowCreateWorkspaceModal: (show: boolean) => void;
  setShowImportCurlModal: (show: boolean) => void;
  setShowImportCollectionModal: (show: boolean) => void;
  setShowExportCurlModal: (show: boolean) => void;
  setShowHistoryPanel: (show: boolean) => void;
  setSaveRequestModalTarget: (
    target: { requestId: string; closeTabAfterSave: boolean } | null,
  ) => void;
  setMoveRequestModalPath: (relativePath: string | null) => void;
  setPendingWorkspaceAction: (
    action: { kind: 'open'; rootPath: string; name: string } | { kind: 'close' } | null,
  ) => void;
}

function persistLayout(state: UiState): void {
  saveLayoutPrefs({
    sidebarWidth: state.sidebarWidth,
    sidebarCollapsed: state.sidebarCollapsed,
    splitRatio: state.splitRatio,
    splitOrientation: state.splitOrientation,
    terminalOpen: state.terminalOpen,
    terminalHeight: state.terminalHeight,
  });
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
  terminalOpen: initialLayout.terminalOpen,
  terminalHeight: initialLayout.terminalHeight,
  showCommandPalette: false,
  commandPaletteInitialQuery: '',
  showShortcutsModal: false,
  showSettingsModal: false,
  showCreateWorkspaceModal: false,
  showImportCurlModal: false,
  showImportCollectionModal: false,
  showExportCurlModal: false,
  showHistoryPanel: false,
  saveRequestModalTarget: null,
  moveRequestModalPath: null,
  pendingWorkspaceAction: null,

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
    persistLayout(get());
  },

  setSidebarCollapsed: (collapsed) => {
    set({ sidebarCollapsed: collapsed });
    persistLayout(get());
  },

  toggleSidebarCollapsed: () => {
    const next = !get().sidebarCollapsed;
    get().setSidebarCollapsed(next);
  },

  setSplitRatio: (ratio) => {
    const nextRatio = clampSplitRatio(ratio);
    set({ splitRatio: nextRatio });
    persistLayout(get());
  },

  resetSplitRatio: () => {
    get().setSplitRatio(DEFAULT_SPLIT_RATIO);
  },

  setSplitOrientation: (orientation) => {
    set({ splitOrientation: orientation });
    persistLayout(get());
  },

  toggleSplitOrientation: () => {
    const next: SplitOrientation =
      get().splitOrientation === 'horizontal' ? 'vertical' : 'horizontal';
    get().setSplitOrientation(next);
  },

  setTerminalOpen: (open) => {
    set({ terminalOpen: open });
    persistLayout(get());
  },

  toggleTerminalOpen: () => {
    get().setTerminalOpen(!get().terminalOpen);
  },

  setTerminalHeight: (height) => {
    const nextHeight = clampTerminalHeight(height);
    set({ terminalHeight: nextHeight });
    persistLayout(get());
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

  setShowSettingsModal: (show) => {
    set({ showSettingsModal: show });
  },

  setShowCreateWorkspaceModal: (show) => {
    set({ showCreateWorkspaceModal: show });
  },

  setShowImportCurlModal: (show) => {
    set({ showImportCurlModal: show });
  },

  setShowImportCollectionModal: (show) => {
    set({ showImportCollectionModal: show });
  },

  setShowExportCurlModal: (show) => {
    set({ showExportCurlModal: show });
  },

  setShowHistoryPanel: (show) => {
    set({ showHistoryPanel: show });
  },

  setSaveRequestModalTarget: (target) => {
    set({ saveRequestModalTarget: target });
  },

  setMoveRequestModalPath: (relativePath) => {
    set({ moveRequestModalPath: relativePath });
  },

  setPendingWorkspaceAction: (action) => {
    set({ pendingWorkspaceAction: action });
  },
}));

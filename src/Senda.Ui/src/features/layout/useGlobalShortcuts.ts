import { useEffect } from 'react';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useTabsStore } from '../../state/tabsStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';

export function useGlobalShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const ui = useUiStore.getState();
      const workspace = useWorkspaceStore.getState().workspace;
      const key = event.key.toLowerCase();
      const mod = (event.ctrlKey || event.metaKey) && !event.altKey;
      const altOnly = event.altKey && !event.ctrlKey && !event.metaKey;

      // Command Palette: Ctrl+K, Ctrl+P, Ctrl+Shift+P
      if (mod && (key === 'k' || key === 'p')) {
        event.preventDefault();
        event.stopPropagation();
        if (ui.showCommandPalette && !(event.shiftKey && key === 'p')) {
          ui.closeCommandPalette();
        } else {
          ui.openCommandPalette(event.shiftKey && key === 'p' ? '>' : '');
        }
        return;
      }

      // Keyboard Shortcuts Cheatsheet: Ctrl+/
      if (mod && key === '/') {
        event.preventDefault();
        event.stopPropagation();
        ui.setShowShortcutsModal(!ui.showShortcutsModal);
        return;
      }

      // Settings: Ctrl+,
      if (mod && event.key === ',') {
        event.preventDefault();
        event.stopPropagation();
        ui.setShowSettingsModal(!ui.showSettingsModal);
        return;
      }

      const blockingModalOpen =
        ui.showCommandPalette ||
        ui.showShortcutsModal ||
        ui.showSettingsModal ||
        ui.showImportCurlModal ||
        ui.showImportCollectionModal ||
        ui.showExportCurlModal ||
        ui.showHistoryPanel ||
        ui.saveRequestModalTarget !== null ||
        ui.environmentsModalTab !== null;

      if (!workspace) {
        return;
      }

      // Toggle Sidebar: Ctrl+B
      if (mod && key === 'b') {
        event.preventDefault();
        event.stopPropagation();
        ui.toggleSidebarCollapsed();
        return;
      }

      // Toggle Terminal: Ctrl+`
      if (mod && (event.code === 'Backquote' || event.key === '`')) {
        event.preventDefault();
        event.stopPropagation();
        ui.toggleTerminalOpen();
        return;
      }

      // Toggle Split Orientation: Ctrl+\
      if (mod && event.key === '\\' && ui.activeView === 'editor') {
        event.preventDefault();
        event.stopPropagation();
        ui.toggleSplitOrientation();
        return;
      }

      // Save Active Request: Ctrl+S
      if (mod && key === 's') {
        if (!useRequestEditorStore.getState().draft) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        void useWorkspaceStore.getState().saveActiveRequest();
        return;
      }

      if (blockingModalOpen) {
        return;
      }

      // Send Active Request: Ctrl+Enter (capture phase beats CodeMirror newline binding)
      if (mod && event.key === 'Enter' && ui.activeView === 'editor') {
        const editor = useRequestEditorStore.getState();
        if (!editor.draft || editor.isExecuting) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        void editor.executeActiveRequest(workspace.activeEnvironmentId ?? null);
        return;
      }

      // New Request: Ctrl+N
      if (mod && key === 'n') {
        event.preventDefault();
        event.stopPropagation();
        ui.setActiveView('editor');
        void useWorkspaceStore.getState().createRequest(null);
        return;
      }

      // Close Active Tab: Ctrl+W or Alt+W
      if (((mod && key === 'w') || (altOnly && key === 'w')) && ui.activeView === 'editor') {
        const activeTabId = useTabsStore.getState().activeTabId;
        if (!activeTabId) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        void useWorkspaceStore.getState().closeTabAndSync(activeTabId, 'request');
        return;
      }

      // Cycle Tabs: Alt+ArrowLeft / Alt+ArrowRight
      if (
        altOnly &&
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
        ui.activeView === 'editor'
      ) {
        const tabs = useTabsStore.getState();
        if (tabs.openTabIds.length <= 1) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const nextId = tabs.cycleTab(event.key === 'ArrowLeft' ? -1 : 1);
        if (nextId) {
          useWorkspaceStore.getState().selectRequestById(nextId);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, []);
}

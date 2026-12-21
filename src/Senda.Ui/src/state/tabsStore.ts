import { create } from 'zustand';
import type { WorkspaceSnapshotDto } from '../ipc/types';
import { loadWorkspaceTabs, saveWorkspaceTabs } from '../utils/storage';

interface TabsState {
  workspaceRootPath: string | null;
  openTabIds: string[];
  activeTabId: string | null;
  pendingCloseTabId: string | null;

  hydrateForWorkspace: (
    snapshot: WorkspaceSnapshotDto,
    ephemeralIds?: ReadonlySet<string>,
  ) => string | null;
  openTab: (requestId: string) => void;
  requestCloseTab: (requestId: string, isDirty: boolean) => boolean;
  cancelPendingClose: () => void;
  closeTabImmediate: (requestId: string) => string | null;
  closeOtherTabs: (
    keepRequestId: string,
    dirtyIds: ReadonlySet<string>,
  ) => { nextActiveId: string | null; skippedDirtyCount: number };
  closeSavedTabs: (dirtyIds: ReadonlySet<string>) => { nextActiveId: string | null };
  closeAllTabs: (
    dirtyIds: ReadonlySet<string>,
  ) => { nextActiveId: string | null; skippedDirtyCount: number };
  cycleTab: (delta: -1 | 1) => string | null;
  reconcileWithWorkspace: (
    snapshot: WorkspaceSnapshotDto,
    dirtyIds: ReadonlySet<string>,
  ) => string | null;
  resetAll: () => void;
}

function persistIfBound(
  workspaceRootPath: string | null,
  openTabIds: string[],
  activeTabId: string | null,
): void {
  if (!workspaceRootPath) {
    return;
  }
  saveWorkspaceTabs(workspaceRootPath, { openTabIds, activeTabId });
}

export const useTabsStore = create<TabsState>((set, get) => ({
  workspaceRootPath: null,
  openTabIds: [],
  activeTabId: null,
  pendingCloseTabId: null,

  hydrateForWorkspace: (snapshot, ephemeralIds) => {
    const validIds = new Set(snapshot.requests.map((r) => r.request.id));
    if (ephemeralIds) {
      for (const id of ephemeralIds) {
        validIds.add(id);
      }
    }
    const persisted = loadWorkspaceTabs(snapshot.rootPath);

    let openTabIds: string[] = [];
    let activeTabId: string | null = null;

    if (persisted) {
      const seen = new Set<string>();
      for (const id of persisted.openTabIds) {
        if (validIds.has(id) && !seen.has(id)) {
          seen.add(id);
          openTabIds.push(id);
        }
      }

      if (persisted.activeTabId && openTabIds.includes(persisted.activeTabId)) {
        activeTabId = persisted.activeTabId;
      } else {
        activeTabId = openTabIds[0] ?? null;
      }
    }

    if (openTabIds.length === 0 && snapshot.requests.length > 0) {
      const firstId = snapshot.requests[0].request.id;
      openTabIds = [firstId];
      activeTabId = firstId;
    }

    set({
      workspaceRootPath: snapshot.rootPath,
      openTabIds,
      activeTabId,
      pendingCloseTabId: null,
    });
    persistIfBound(snapshot.rootPath, openTabIds, activeTabId);
    return activeTabId;
  },

  openTab: (requestId) => {
    if (!requestId) {
      return;
    }

    const { workspaceRootPath, openTabIds, pendingCloseTabId } = get();
    const nextTabs = openTabIds.includes(requestId) ? openTabIds : [...openTabIds, requestId];

    set({
      openTabIds: nextTabs,
      activeTabId: requestId,
      pendingCloseTabId: pendingCloseTabId === requestId ? pendingCloseTabId : null,
    });
    persistIfBound(workspaceRootPath, nextTabs, requestId);
  },

  requestCloseTab: (requestId, isDirty) => {
    if (isDirty) {
      set({ pendingCloseTabId: requestId });
      return false;
    }

    get().closeTabImmediate(requestId);
    return true;
  },

  cancelPendingClose: () => {
    set({ pendingCloseTabId: null });
  },

  closeTabImmediate: (requestId) => {
    const { workspaceRootPath, openTabIds, activeTabId, pendingCloseTabId } = get();
    const index = openTabIds.indexOf(requestId);
    if (index === -1) {
      if (pendingCloseTabId === requestId) {
        set({ pendingCloseTabId: null });
      }
      return activeTabId;
    }

    const nextTabs = openTabIds.filter((id) => id !== requestId);
    let nextActiveId = activeTabId;

    if (activeTabId === requestId) {
      if (nextTabs.length === 0) {
        nextActiveId = null;
      } else if (index < nextTabs.length) {
        nextActiveId = nextTabs[index];
      } else {
        nextActiveId = nextTabs[nextTabs.length - 1];
      }
    }

    set({
      openTabIds: nextTabs,
      activeTabId: nextActiveId,
      pendingCloseTabId: pendingCloseTabId === requestId ? null : pendingCloseTabId,
    });
    persistIfBound(workspaceRootPath, nextTabs, nextActiveId);
    return nextActiveId;
  },

  closeOtherTabs: (keepRequestId, dirtyIds) => {
    const { workspaceRootPath, openTabIds, activeTabId } = get();
    let skippedDirtyCount = 0;

    const nextTabs = openTabIds.filter((id) => {
      if (id === keepRequestId) {
        return true;
      }
      if (dirtyIds.has(id)) {
        skippedDirtyCount++;
        return true;
      }
      return false;
    });

    const nextActiveId = nextTabs.includes(keepRequestId)
      ? keepRequestId
      : activeTabId && nextTabs.includes(activeTabId)
        ? activeTabId
        : nextTabs[0] ?? null;

    set({
      openTabIds: nextTabs,
      activeTabId: nextActiveId,
      pendingCloseTabId: null,
    });
    persistIfBound(workspaceRootPath, nextTabs, nextActiveId);
    return { nextActiveId, skippedDirtyCount };
  },

  closeSavedTabs: (dirtyIds) => {
    const { workspaceRootPath, openTabIds, activeTabId } = get();
    const nextTabs = openTabIds.filter((id) => dirtyIds.has(id));
    const nextActiveId =
      activeTabId && nextTabs.includes(activeTabId) ? activeTabId : nextTabs[0] ?? null;

    set({
      openTabIds: nextTabs,
      activeTabId: nextActiveId,
      pendingCloseTabId: null,
    });
    persistIfBound(workspaceRootPath, nextTabs, nextActiveId);
    return { nextActiveId };
  },

  closeAllTabs: (dirtyIds) => {
    const { workspaceRootPath, openTabIds, activeTabId } = get();
    const nextTabs = openTabIds.filter((id) => dirtyIds.has(id));
    const skippedDirtyCount = nextTabs.length;
    const nextActiveId =
      activeTabId && nextTabs.includes(activeTabId) ? activeTabId : nextTabs[0] ?? null;

    set({
      openTabIds: nextTabs,
      activeTabId: nextActiveId,
      pendingCloseTabId: null,
    });
    persistIfBound(workspaceRootPath, nextTabs, nextActiveId);
    return { nextActiveId, skippedDirtyCount };
  },

  cycleTab: (delta) => {
    const { workspaceRootPath, openTabIds, activeTabId } = get();
    if (openTabIds.length === 0) {
      return null;
    }

    const currentIdx = activeTabId ? openTabIds.indexOf(activeTabId) : -1;
    const nextIdx =
      currentIdx === -1
        ? 0
        : (currentIdx + delta + openTabIds.length) % openTabIds.length;
    const nextActiveId = openTabIds[nextIdx];

    set({ activeTabId: nextActiveId });
    persistIfBound(workspaceRootPath, openTabIds, nextActiveId);
    return nextActiveId;
  },

  reconcileWithWorkspace: (snapshot, dirtyIds) => {
    const { openTabIds, activeTabId, pendingCloseTabId } = get();
    const validIds = new Set(snapshot.requests.map((r) => r.request.id));
    const nextTabs = openTabIds.filter((id) => validIds.has(id) || dirtyIds.has(id));

    let nextActiveId = activeTabId;
    if (nextActiveId && !nextTabs.includes(nextActiveId)) {
      nextActiveId = nextTabs[0] ?? null;
    }

    const nextPending =
      pendingCloseTabId && nextTabs.includes(pendingCloseTabId) ? pendingCloseTabId : null;

    set({
      workspaceRootPath: snapshot.rootPath,
      openTabIds: nextTabs,
      activeTabId: nextActiveId,
      pendingCloseTabId: nextPending,
    });
    persistIfBound(snapshot.rootPath, nextTabs, nextActiveId);
    return nextActiveId;
  },

  resetAll: () => {
    set({
      workspaceRootPath: null,
      openTabIds: [],
      activeTabId: null,
      pendingCloseTabId: null,
    });
  },
}));

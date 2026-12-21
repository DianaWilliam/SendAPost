import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceSnapshotDto } from '../ipc/types';
import { TABS_STORAGE_KEY } from '../utils/storage';
import { useTabsStore } from './tabsStore';

function makeSnapshot(rootPath: string, requestIds: string[]): WorkspaceSnapshotDto {
  return {
    rootPath,
    config: { id: 'ws-1', name: 'Test WS', defaultTransport: null, variables: [] },
    activeEnvironmentId: null,
    environments: [],
    folders: [],
    requests: requestIds.map((id) => ({
      relativePath: `collections/${id}.request.json`,
      request: { id, name: `Req ${id}`, method: 'GET', urlTemplate: 'https://api.test' },
    })),
    diagnostics: [],
  };
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe('tabsStore', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: storage });
    useTabsStore.getState().resetAll();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('hydrates from localStorage, filters stale IDs, and seeds first request when empty', () => {
    const ws = makeSnapshot('C:\\work\\api', ['a', 'b', 'c']);
    const firstActive = useTabsStore.getState().hydrateForWorkspace(ws);
    expect(firstActive).toBe('a');
    expect(useTabsStore.getState().openTabIds).toEqual(['a']);

    useTabsStore.getState().openTab('b');
    useTabsStore.getState().openTab('c');
    expect(useTabsStore.getState().activeTabId).toBe('c');

    // Simulate reload where 'b' was deleted on disk.
    useTabsStore.getState().resetAll();
    const reloaded = makeSnapshot('C:\\work\\api', ['a', 'c']);
    const nextActive = useTabsStore.getState().hydrateForWorkspace(reloaded);
    expect(nextActive).toBe('c');
    expect(useTabsStore.getState().openTabIds).toEqual(['a', 'c']);
    expect(window.localStorage.getItem(TABS_STORAGE_KEY)).toBeTruthy();
  });

  it('gates closing dirty tabs with pendingCloseTabId and picks neighbor on close', () => {
    const ws = makeSnapshot('/ws', ['r1', 'r2', 'r3']);
    useTabsStore.getState().hydrateForWorkspace(ws);
    useTabsStore.getState().openTab('r2');
    useTabsStore.getState().openTab('r3');

    expect(useTabsStore.getState().requestCloseTab('r3', true)).toBe(false);
    expect(useTabsStore.getState().pendingCloseTabId).toBe('r3');

    useTabsStore.getState().cancelPendingClose();
    expect(useTabsStore.getState().pendingCloseTabId).toBeNull();

    const nextActive = useTabsStore.getState().closeTabImmediate('r3');
    expect(nextActive).toBe('r2');
    expect(useTabsStore.getState().openTabIds).toEqual(['r1', 'r2']);
  });

  it('supports batch closing while preserving dirty tabs, cycling, and reconciling', () => {
    const ws = makeSnapshot('/ws', ['r1', 'r2', 'r3']);
    useTabsStore.getState().hydrateForWorkspace(ws);
    useTabsStore.getState().openTab('r2');
    useTabsStore.getState().openTab('r3');

    const dirty = new Set(['r2']);
    const others = useTabsStore.getState().closeOtherTabs('r1', dirty);
    expect(others.skippedDirtyCount).toBe(1);
    expect(useTabsStore.getState().openTabIds).toEqual(['r1', 'r2']);

    expect(useTabsStore.getState().cycleTab(1)).toBe('r2');
    expect(useTabsStore.getState().cycleTab(1)).toBe('r1');

    const savedOnly = useTabsStore.getState().closeSavedTabs(dirty);
    expect(savedOnly.nextActiveId).toBe('r2');
    expect(useTabsStore.getState().openTabIds).toEqual(['r2']);

    const all = useTabsStore.getState().closeAllTabs(dirty);
    expect(all.skippedDirtyCount).toBe(1);
    expect(useTabsStore.getState().openTabIds).toEqual(['r2']);

    // External delete keeps dirty tab alive for conflict resolution banner.
    const emptyWs = makeSnapshot('/ws', []);
    useTabsStore.getState().reconcileWithWorkspace(emptyWs, dirty);
    expect(useTabsStore.getState().openTabIds).toEqual(['r2']);
  });

  it('keeps ephemeral draft IDs during hydrateForWorkspace', () => {
    const ws = makeSnapshot('/ws-eph', ['saved-1']);
    useTabsStore.getState().hydrateForWorkspace(ws);
    useTabsStore.getState().openTab('draft-1');
    expect(useTabsStore.getState().activeTabId).toBe('draft-1');

    useTabsStore.getState().resetAll();
    const active = useTabsStore.getState().hydrateForWorkspace(ws, new Set(['draft-1']));
    expect(active).toBe('draft-1');
    expect(useTabsStore.getState().openTabIds).toEqual(['saved-1', 'draft-1']);
  });
});

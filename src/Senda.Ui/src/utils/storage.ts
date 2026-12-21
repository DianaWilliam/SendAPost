export type SplitOrientation = 'horizontal' | 'vertical';

export interface LayoutPrefs {
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  splitRatio: number;
  splitOrientation: SplitOrientation;
}

export interface PersistedWorkspaceTabs {
  openTabIds: string[];
  activeTabId: string | null;
}

interface StoredTabsMapEntry extends PersistedWorkspaceTabs {
  updatedAt: number;
}

type StoredTabsMap = Record<string, StoredTabsMapEntry>;

export const LAYOUT_STORAGE_KEY = 'senda:layout:v1';
export const TABS_STORAGE_KEY = 'senda:tabs:v1';

export const MIN_SIDEBAR_WIDTH = 200;
export const MAX_SIDEBAR_WIDTH = 480;
export const DEFAULT_SIDEBAR_WIDTH = 256;

export const MIN_SPLIT_RATIO = 0.2;
export const MAX_SPLIT_RATIO = 0.8;
export const DEFAULT_SPLIT_RATIO = 0.5;

const MAX_STORED_WORKSPACES = 25;

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) {
    return DEFAULT_SIDEBAR_WIDTH;
  }
  return Math.round(Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, width)));
}

export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) {
    return DEFAULT_SPLIT_RATIO;
  }
  const clamped = Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio));
  return Math.round(clamped * 1000) / 1000;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

export function normalizeWorkspaceKey(rootPath: string): string {
  return rootPath.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

export function loadLayoutPrefs(): LayoutPrefs {
  const defaults: LayoutPrefs = {
    sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
    sidebarCollapsed: false,
    splitRatio: DEFAULT_SPLIT_RATIO,
    splitOrientation: 'horizontal',
  };

  const storage = getSafeStorage();
  if (!storage) {
    return defaults;
  }

  try {
    const raw = storage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) {
      return defaults;
    }

    const parsed = JSON.parse(raw) as Partial<LayoutPrefs>;
    return {
      sidebarWidth:
        typeof parsed.sidebarWidth === 'number'
          ? clampSidebarWidth(parsed.sidebarWidth)
          : defaults.sidebarWidth,
      sidebarCollapsed:
        typeof parsed.sidebarCollapsed === 'boolean'
          ? parsed.sidebarCollapsed
          : defaults.sidebarCollapsed,
      splitRatio:
        typeof parsed.splitRatio === 'number'
          ? clampSplitRatio(parsed.splitRatio)
          : defaults.splitRatio,
      splitOrientation:
        parsed.splitOrientation === 'vertical' ? 'vertical' : 'horizontal',
    };
  } catch {
    return defaults;
  }
}

export function saveLayoutPrefs(prefs: LayoutPrefs): void {
  const storage = getSafeStorage();
  if (!storage) {
    return;
  }

  try {
    const normalized: LayoutPrefs = {
      sidebarWidth: clampSidebarWidth(prefs.sidebarWidth),
      sidebarCollapsed: Boolean(prefs.sidebarCollapsed),
      splitRatio: clampSplitRatio(prefs.splitRatio),
      splitOrientation: prefs.splitOrientation === 'vertical' ? 'vertical' : 'horizontal',
    };
    storage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota or restricted context failures.
  }
}

function readTabsMap(storage: Storage): StoredTabsMap {
  try {
    const raw = storage.getItem(TABS_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as StoredTabsMap;
  } catch {
    return {};
  }
}

export function loadWorkspaceTabs(rootPath: string): PersistedWorkspaceTabs | null {
  const trimmed = rootPath.trim();
  if (!trimmed) {
    return null;
  }

  const storage = getSafeStorage();
  if (!storage) {
    return null;
  }

  const map = readTabsMap(storage);
  const entry = map[normalizeWorkspaceKey(trimmed)];
  if (!entry || !Array.isArray(entry.openTabIds)) {
    return null;
  }

  const openTabIds = entry.openTabIds.filter((id): id is string => typeof id === 'string' && id.length > 0);
  const activeTabId = typeof entry.activeTabId === 'string' && entry.activeTabId.length > 0
    ? entry.activeTabId
    : null;

  return { openTabIds, activeTabId };
}

export function saveWorkspaceTabs(rootPath: string, state: PersistedWorkspaceTabs): void {
  const trimmed = rootPath.trim();
  if (!trimmed) {
    return;
  }

  const storage = getSafeStorage();
  if (!storage) {
    return;
  }

  try {
    const map = readTabsMap(storage);
    const key = normalizeWorkspaceKey(trimmed);
    map[key] = {
      openTabIds: [...state.openTabIds],
      activeTabId: state.activeTabId,
      updatedAt: Date.now(),
    };

    const entries = Object.entries(map);
    if (entries.length > MAX_STORED_WORKSPACES) {
      entries.sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0));
      const trimmedMap: StoredTabsMap = {};
      for (const [k, v] of entries.slice(0, MAX_STORED_WORKSPACES)) {
        trimmedMap[k] = v;
      }
      storage.setItem(TABS_STORAGE_KEY, JSON.stringify(trimmedMap));
      return;
    }

    storage.setItem(TABS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or restricted context failures.
  }
}

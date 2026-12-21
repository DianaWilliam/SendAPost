import type { RequestDto } from '../ipc/types';

export type SplitOrientation = 'horizontal' | 'vertical';

export interface LayoutPrefs {
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  splitRatio: number;
  splitOrientation: SplitOrientation;
  terminalOpen: boolean;
  terminalHeight: number;
}

export interface PersistedWorkspaceTabs {
  openTabIds: string[];
  activeTabId: string | null;
}

interface StoredTabsMapEntry extends PersistedWorkspaceTabs {
  updatedAt: number;
}

type StoredTabsMap = Record<string, StoredTabsMapEntry>;

export interface PersistedEphemeralDraft {
  draft: RequestDto;
  defaultFolderRelativePath: string | null;
}

interface StoredEphemeralDraftsMapEntry {
  drafts: PersistedEphemeralDraft[];
  updatedAt: number;
}

type StoredEphemeralDraftsMap = Record<string, StoredEphemeralDraftsMapEntry>;

export const LAYOUT_STORAGE_KEY = 'senda:layout:v1';
export const TABS_STORAGE_KEY = 'senda:tabs:v1';
export const EPHEMERAL_DRAFTS_STORAGE_KEY = 'senda:ephemeral-drafts:v1';

export const MIN_SIDEBAR_WIDTH = 200;
export const MAX_SIDEBAR_WIDTH = 480;
export const DEFAULT_SIDEBAR_WIDTH = 256;

export const MIN_SPLIT_RATIO = 0.2;
export const MAX_SPLIT_RATIO = 0.8;
export const DEFAULT_SPLIT_RATIO = 0.5;

export const MIN_TERMINAL_HEIGHT = 140;
export const MAX_TERMINAL_HEIGHT = 560;
export const DEFAULT_TERMINAL_HEIGHT = 240;

const MAX_STORED_WORKSPACES = 25;

export function clampTerminalHeight(height: number): number {
  if (!Number.isFinite(height)) {
    return DEFAULT_TERMINAL_HEIGHT;
  }
  return Math.round(Math.min(MAX_TERMINAL_HEIGHT, Math.max(MIN_TERMINAL_HEIGHT, height)));
}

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
    terminalOpen: false,
    terminalHeight: DEFAULT_TERMINAL_HEIGHT,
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
      terminalOpen:
        typeof parsed.terminalOpen === 'boolean'
          ? parsed.terminalOpen
          : defaults.terminalOpen,
      terminalHeight:
        typeof parsed.terminalHeight === 'number'
          ? clampTerminalHeight(parsed.terminalHeight)
          : defaults.terminalHeight,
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
      terminalOpen: Boolean(prefs.terminalOpen),
      terminalHeight: clampTerminalHeight(prefs.terminalHeight),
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

function readEphemeralDraftsMap(storage: Storage): StoredEphemeralDraftsMap {
  try {
    const raw = storage.getItem(EPHEMERAL_DRAFTS_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as StoredEphemeralDraftsMap;
  } catch {
    return {};
  }
}

export function loadWorkspaceEphemeralDrafts(rootPath: string): PersistedEphemeralDraft[] {
  const trimmed = rootPath.trim();
  if (!trimmed) {
    return [];
  }

  const storage = getSafeStorage();
  if (!storage) {
    return [];
  }

  const map = readEphemeralDraftsMap(storage);
  const entry = map[normalizeWorkspaceKey(trimmed)];
  if (!entry || !Array.isArray(entry.drafts)) {
    return [];
  }

  return entry.drafts.filter(
    (item): item is PersistedEphemeralDraft =>
      Boolean(item && item.draft && typeof item.draft.id === 'string' && item.draft.id.length > 0),
  );
}

export function saveWorkspaceEphemeralDrafts(
  rootPath: string,
  drafts: PersistedEphemeralDraft[],
): void {
  const trimmed = rootPath.trim();
  if (!trimmed) {
    return;
  }

  const storage = getSafeStorage();
  if (!storage) {
    return;
  }

  try {
    const map = readEphemeralDraftsMap(storage);
    const key = normalizeWorkspaceKey(trimmed);

    if (drafts.length === 0) {
      delete map[key];
    } else {
      map[key] = {
        drafts: drafts.map((item) => ({
          draft: item.draft,
          defaultFolderRelativePath: item.defaultFolderRelativePath ?? null,
        })),
        updatedAt: Date.now(),
      };
    }

    const entries = Object.entries(map);
    if (entries.length > MAX_STORED_WORKSPACES) {
      entries.sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0));
      const trimmedMap: StoredEphemeralDraftsMap = {};
      for (const [k, v] of entries.slice(0, MAX_STORED_WORKSPACES)) {
        trimmedMap[k] = v;
      }
      storage.setItem(EPHEMERAL_DRAFTS_STORAGE_KEY, JSON.stringify(trimmedMap));
      return;
    }

    storage.setItem(EPHEMERAL_DRAFTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or restricted context failures.
  }
}

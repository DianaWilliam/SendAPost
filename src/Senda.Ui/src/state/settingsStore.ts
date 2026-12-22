import { create } from 'zustand';
import { normalizeLanguage, translate } from '../i18n/translator';
import { sendaClient } from '../ipc/client';
import type { AppLanguageDto, AppSettingsDto, CustomThemeDto } from '../ipc/types';
import { applyThemeToDocument, parseThemeJson, serializeThemeJson } from '../themes/applyTheme';
import {
  DEFAULT_EDITOR_FONT_FAMILY,
  DEFAULT_EDITOR_FONT_SIZE,
  DEFAULT_UI_FONT_FAMILY,
  DEFAULT_UI_FONT_SIZE,
  normalizeEditorFontFamily,
  normalizeUiFontFamily,
} from '../themes/fonts';
import { resolveThemeById } from '../themes/presets';
import { DEFAULT_THEME_ID, type ThemeDefinition } from '../themes/themeTypes';

export const SETTINGS_CACHE_STORAGE_KEY = 'senda:settings-cache:v1';

export function createDefaultAppSettings(): AppSettingsDto {
  return {
    language: 'en',
    appearance: {
      activeThemeId: DEFAULT_THEME_ID,
      uiFontFamily: DEFAULT_UI_FONT_FAMILY,
      uiFontSize: DEFAULT_UI_FONT_SIZE,
      editorFontFamily: DEFAULT_EDITOR_FONT_FAMILY,
      editorFontSize: DEFAULT_EDITOR_FONT_SIZE,
      customThemes: [],
    },
    general: {
      reopenLastWorkspace: true,
      confirmUnsavedTabClose: true,
    },
    httpDefaults: {
      verifySsl: true,
      followRedirects: true,
      maxRedirects: 10,
      timeoutMs: 30_000,
      proxyUri: null,
      useCookies: false,
    },
    editor: {
      wordWrap: true,
      tabSize: 2,
      autoFormatResponseJson: true,
    },
    loadTest: {
      vuWarningThreshold: 100,
      rpsWarningThreshold: 1000,
      maxHistoryEntries: 50,
    },
  };
}

function normalizeSettings(raw: Partial<AppSettingsDto> | null | undefined): AppSettingsDto {
  const defaults = createDefaultAppSettings();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }

  return {
    language: normalizeLanguage(raw.language),
    appearance: {
      activeThemeId: raw.appearance?.activeThemeId || defaults.appearance.activeThemeId,
      uiFontFamily: normalizeUiFontFamily(
        raw.appearance?.uiFontFamily ?? defaults.appearance.uiFontFamily,
      ),
      uiFontSize: Math.max(
        13,
        Math.min(18, raw.appearance?.uiFontSize ?? defaults.appearance.uiFontSize),
      ),
      editorFontFamily: normalizeEditorFontFamily(
        raw.appearance?.editorFontFamily ?? defaults.appearance.editorFontFamily,
      ),
      editorFontSize: Math.max(
        10,
        Math.min(22, raw.appearance?.editorFontSize ?? defaults.appearance.editorFontSize),
      ),
      customThemes: Array.isArray(raw.appearance?.customThemes) ? raw.appearance.customThemes : [],
    },
    general: {
      reopenLastWorkspace: raw.general?.reopenLastWorkspace ?? defaults.general.reopenLastWorkspace,
      confirmUnsavedTabClose:
        raw.general?.confirmUnsavedTabClose ?? defaults.general.confirmUnsavedTabClose,
    },
    httpDefaults: {
      verifySsl: raw.httpDefaults?.verifySsl ?? defaults.httpDefaults.verifySsl,
      followRedirects: raw.httpDefaults?.followRedirects ?? defaults.httpDefaults.followRedirects,
      maxRedirects: Math.max(
        0,
        Math.min(50, raw.httpDefaults?.maxRedirects ?? defaults.httpDefaults.maxRedirects ?? 10),
      ),
      timeoutMs: Math.max(
        100,
        Math.min(600_000, raw.httpDefaults?.timeoutMs ?? defaults.httpDefaults.timeoutMs ?? 30_000),
      ),
      proxyUri: raw.httpDefaults?.proxyUri ?? null,
      useCookies: raw.httpDefaults?.useCookies ?? defaults.httpDefaults.useCookies,
    },
    editor: {
      wordWrap: raw.editor?.wordWrap ?? defaults.editor.wordWrap,
      tabSize: Math.max(2, Math.min(8, raw.editor?.tabSize ?? defaults.editor.tabSize)),
      autoFormatResponseJson:
        raw.editor?.autoFormatResponseJson ?? defaults.editor.autoFormatResponseJson,
    },
    loadTest: {
      vuWarningThreshold: Math.max(
        1,
        Math.min(500, raw.loadTest?.vuWarningThreshold ?? defaults.loadTest.vuWarningThreshold),
      ),
      rpsWarningThreshold: Math.max(
        1,
        Math.min(5000, raw.loadTest?.rpsWarningThreshold ?? defaults.loadTest.rpsWarningThreshold),
      ),
      maxHistoryEntries: Math.max(
        10,
        Math.min(200, raw.loadTest?.maxHistoryEntries ?? defaults.loadTest.maxHistoryEntries),
      ),
    },
  };
}

function toThemeDefinition(dto: CustomThemeDto): ThemeDefinition {
  return {
    id: dto.id,
    name: dto.name,
    baseMode: dto.baseMode === 'light' ? 'light' : 'dark',
    builtIn: false,
    colors: { ...dto.colors },
  };
}

function toCustomThemeDto(theme: ThemeDefinition): CustomThemeDto {
  return {
    id: theme.id,
    name: theme.name,
    baseMode: theme.baseMode,
    colors: { ...theme.colors },
  };
}

function loadCachedSettings(): AppSettingsDto {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultAppSettings();
  }

  try {
    const raw = window.localStorage.getItem(SETTINGS_CACHE_STORAGE_KEY);
    if (!raw) {
      return createDefaultAppSettings();
    }
    return normalizeSettings(JSON.parse(raw) as Partial<AppSettingsDto>);
  } catch {
    return createDefaultAppSettings();
  }
}

function cacheSettings(settings: AppSettingsDto): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }

  try {
    window.localStorage.setItem(SETTINGS_CACHE_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors.
  }
}

export function applySettingsTheme(settings: AppSettingsDto): void {
  const customDefs = settings.appearance.customThemes.map(toThemeDefinition);
  const theme = resolveThemeById(settings.appearance.activeThemeId, customDefs);
  applyThemeToDocument(theme, {
    uiFontFamily: settings.appearance.uiFontFamily,
    uiFontSize: settings.appearance.uiFontSize,
    editorFontFamily: settings.appearance.editorFontFamily,
    editorFontSize: settings.appearance.editorFontSize,
  });
}

export function applyDocumentLanguage(language: AppLanguageDto): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = normalizeLanguage(language);
  }
}

export function bootstrapThemeFromCache(): AppSettingsDto {
  const cached = loadCachedSettings();
  applySettingsTheme(cached);
  applyDocumentLanguage(cached.language);
  return cached;
}

interface SettingsState {
  settings: AppSettingsDto;
  isSaving: boolean;
  lastError: string | null;

  hydrateFromGlobalConfig: (serverSettings: AppSettingsDto | null | undefined) => void;
  updateSettings: (
    updater: (current: AppSettingsDto) => AppSettingsDto,
    persist?: boolean,
  ) => Promise<boolean>;
  setActiveTheme: (themeId: string) => Promise<boolean>;
  saveCustomTheme: (theme: ThemeDefinition, activate?: boolean) => Promise<boolean>;
  deleteCustomTheme: (themeId: string) => Promise<boolean>;
  duplicateThemeAsCustom: (sourceThemeId: string, name?: string) => Promise<ThemeDefinition | null>;
  importThemeJson: (
    rawJson: string,
  ) => Promise<{ ok: true; theme: ThemeDefinition } | { ok: false; error: string }>;
  exportThemeJson: (themeId: string) => string;
  resetDefaults: () => Promise<boolean>;
}

const initialSettings = loadCachedSettings();

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: initialSettings,
  isSaving: false,
  lastError: null,

  hydrateFromGlobalConfig: (serverSettings) => {
    if (!serverSettings) {
      const current = get().settings;
      applySettingsTheme(current);
      applyDocumentLanguage(current.language);
      return;
    }

    const normalized = normalizeSettings(serverSettings);
    set({ settings: normalized, lastError: null });
    cacheSettings(normalized);
    applySettingsTheme(normalized);
    applyDocumentLanguage(normalized.language);
  },

  updateSettings: async (updater, persist = true) => {
    const next = normalizeSettings(updater(get().settings));
    set({ settings: next, lastError: null });
    cacheSettings(next);
    applySettingsTheme(next);
    applyDocumentLanguage(next.language);

    if (!persist) {
      return true;
    }

    set({ isSaving: true });
    try {
      await sendaClient.settings.save({ settings: next });
      set({ isSaving: false });
      return true;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : translate(next.language, 'settings.toastSaveFailed');
      set({ isSaving: false, lastError: message });
      return false;
    }
  },

  setActiveTheme: async (themeId) => {
    return get().updateSettings((current) => ({
      ...current,
      appearance: {
        ...current.appearance,
        activeThemeId: themeId,
      },
    }));
  },

  saveCustomTheme: async (theme, activate = true) => {
    const dto = toCustomThemeDto({ ...theme, builtIn: false });
    return get().updateSettings((current) => {
      const existingIndex = current.appearance.customThemes.findIndex((t) => t.id === dto.id);
      const nextCustomThemes =
        existingIndex >= 0
          ? current.appearance.customThemes.map((t, idx) => (idx === existingIndex ? dto : t))
          : [...current.appearance.customThemes, dto];

      return {
        ...current,
        appearance: {
          ...current.appearance,
          customThemes: nextCustomThemes,
          activeThemeId: activate ? dto.id : current.appearance.activeThemeId,
        },
      };
    });
  },

  deleteCustomTheme: async (themeId) => {
    return get().updateSettings((current) => {
      const nextCustomThemes = current.appearance.customThemes.filter((t) => t.id !== themeId);
      const nextActive =
        current.appearance.activeThemeId === themeId
          ? DEFAULT_THEME_ID
          : current.appearance.activeThemeId;

      return {
        ...current,
        appearance: {
          ...current.appearance,
          customThemes: nextCustomThemes,
          activeThemeId: nextActive,
        },
      };
    });
  },

  duplicateThemeAsCustom: async (sourceThemeId, name) => {
    const current = get().settings;
    const customDefs = current.appearance.customThemes.map(toThemeDefinition);
    const source = resolveThemeById(sourceThemeId, customDefs);
    const id = `custom-${crypto.randomUUID().slice(0, 8)}`;
    const nextTheme: ThemeDefinition = {
      id,
      name: name?.trim() || `${source.name} Copy`,
      baseMode: source.baseMode,
      builtIn: false,
      colors: { ...source.colors },
    };

    const ok = await get().saveCustomTheme(nextTheme, true);
    return ok ? nextTheme : null;
  },

  importThemeJson: async (rawJson) => {
    const parsed = parseThemeJson(rawJson);
    if (!parsed.ok) {
      return parsed;
    }

    await get().saveCustomTheme(parsed.theme, true);
    return { ok: true, theme: parsed.theme };
  },

  exportThemeJson: (themeId) => {
    const customDefs = get().settings.appearance.customThemes.map(toThemeDefinition);
    const theme = resolveThemeById(themeId, customDefs);
    return serializeThemeJson(theme);
  },

  resetDefaults: async () => {
    return get().updateSettings(() => createDefaultAppSettings());
  },
}));

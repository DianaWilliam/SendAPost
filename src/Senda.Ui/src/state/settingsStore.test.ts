import { beforeEach, describe, expect, it } from 'vitest';
import { BUILT_IN_THEMES } from '../themes/presets';
import { createDefaultAppSettings, useSettingsStore } from './settingsStore';

describe('settingsStore', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      settings: createDefaultAppSettings(),
      isSaving: false,
      lastError: null,
    });
  });

  it('saves, activates, and deletes custom themes', async () => {
    const base = BUILT_IN_THEMES[0];
    const custom = {
      id: 'custom-test',
      name: 'Test Theme',
      baseMode: 'dark' as const,
      builtIn: false,
      colors: { ...base.colors, accent: '#ec4899' },
    };

    await useSettingsStore.getState().saveCustomTheme(custom, true);
    expect(useSettingsStore.getState().settings.appearance.activeThemeId).toBe('custom-test');
    expect(useSettingsStore.getState().settings.appearance.customThemes).toHaveLength(1);

    await useSettingsStore.getState().deleteCustomTheme('custom-test');
    expect(useSettingsStore.getState().settings.appearance.customThemes).toHaveLength(0);
    expect(useSettingsStore.getState().settings.appearance.activeThemeId).toBe('sendapost-dark');
  });

  it('hydrates and clamps out-of-range values from server config', () => {
    const defaults = createDefaultAppSettings();
    useSettingsStore.getState().hydrateFromGlobalConfig({
      ...defaults,
      appearance: { ...defaults.appearance, activeThemeId: 'dracula', editorFontSize: 99 },
      editor: { ...defaults.editor, tabSize: 1, wordWrap: false },
    });

    const state = useSettingsStore.getState().settings;
    expect(state.appearance.activeThemeId).toBe('dracula');
    expect(state.appearance.editorFontSize).toBe(22);
    expect(state.editor.tabSize).toBe(2);
    expect(state.editor.wordWrap).toBe(false);
  });
});

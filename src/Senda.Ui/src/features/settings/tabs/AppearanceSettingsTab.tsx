import { useMemo, useState } from 'react';
import { Check, Copy, Download, Plus, Trash2, Upload } from 'lucide-react';
import type { CustomThemeDto } from '../../../ipc/types';
import { useSettingsStore } from '../../../state/settingsStore';
import { useUiStore } from '../../../state/uiStore';
import { EDITOR_FONT_PRESETS, UI_FONT_PRESETS } from '../../../themes/fonts';
import { BUILT_IN_THEMES, resolveThemeById } from '../../../themes/presets';
import {
  THEME_COLOR_KEYS,
  type ThemeBaseMode,
  type ThemeColors,
  type ThemeDefinition,
} from '../../../themes/themeTypes';
import { type TranslationKey, useTranslation } from '../../../i18n';

const COLOR_GROUPS: Array<{
  titleKey: TranslationKey;
  keys: Array<{ key: keyof ThemeColors; labelKey: TranslationKey }>;
}> = [
  {
    titleKey: 'settings.colorGroupUi',
    keys: [
      { key: 'background', labelKey: 'settings.colorBackground' },
      { key: 'surface', labelKey: 'settings.colorSurface' },
      { key: 'surfaceElevated', labelKey: 'settings.colorElevated' },
      { key: 'border', labelKey: 'settings.colorBorder' },
      { key: 'text', labelKey: 'settings.colorText' },
      { key: 'textMuted', labelKey: 'settings.colorMutedText' },
      { key: 'accent', labelKey: 'settings.colorAccent' },
      { key: 'accentHover', labelKey: 'settings.colorAccentHover' },
    ],
  },
  {
    titleKey: 'settings.colorGroupEditor',
    keys: [
      { key: 'editorBackground', labelKey: 'settings.colorEditorBg' },
      { key: 'editorGutter', labelKey: 'settings.colorGutterBg' },
      { key: 'syntaxKey', labelKey: 'settings.colorJsonKey' },
      { key: 'syntaxString', labelKey: 'settings.colorString' },
      { key: 'syntaxNumber', labelKey: 'settings.colorNumber' },
      { key: 'syntaxBoolean', labelKey: 'settings.colorBoolean' },
      { key: 'syntaxKeyword', labelKey: 'settings.colorKeyword' },
    ],
  },
];

function toThemeDef(dto: CustomThemeDto): ThemeDefinition {
  return {
    id: dto.id,
    name: dto.name,
    baseMode: dto.baseMode === 'light' ? 'light' : 'dark',
    builtIn: false,
    colors: { ...dto.colors },
  };
}

export function AppearanceSettingsTab() {
  const { t } = useTranslation();
  const addToast = useUiStore((s) => s.addToast);
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const setActiveTheme = useSettingsStore((s) => s.setActiveTheme);
  const saveCustomTheme = useSettingsStore((s) => s.saveCustomTheme);
  const deleteCustomTheme = useSettingsStore((s) => s.deleteCustomTheme);
  const duplicateThemeAsCustom = useSettingsStore((s) => s.duplicateThemeAsCustom);
  const importThemeJson = useSettingsStore((s) => s.importThemeJson);
  const exportThemeJson = useSettingsStore((s) => s.exportThemeJson);

  const [editingTheme, setEditingTheme] = useState<ThemeDefinition | null>(null);
  const [importJsonText, setImportJsonText] = useState('');
  const [showImportPanel, setShowImportPanel] = useState(false);

  const customThemeDefs = useMemo(
    () => settings.appearance.customThemes.map(toThemeDef),
    [settings.appearance.customThemes],
  );

  const activeTheme = useMemo(
    () => resolveThemeById(settings.appearance.activeThemeId, customThemeDefs),
    [settings.appearance.activeThemeId, customThemeDefs],
  );

  const handleCreateCustomTheme = async () => {
    const created = await duplicateThemeAsCustom(activeTheme.id, `${activeTheme.name} Custom`);
    if (created) {
      setEditingTheme(created);
      addToast('success', t('settings.toastCreatedCustomTheme', { name: created.name }));
    }
  };

  const handleSaveEditedTheme = async () => {
    if (!editingTheme) {
      return;
    }
    if (!editingTheme.name.trim()) {
      addToast('error', t('settings.toastThemeNameEmpty'));
      return;
    }
    const ok = await saveCustomTheme(editingTheme, true);
    if (ok) {
      addToast('success', t('settings.toastSavedTheme', { name: editingTheme.name }));
    } else {
      addToast('error', t('settings.toastSaveThemeFailed'));
    }
  };

  const handleDeleteCustomTheme = async (themeId: string, name: string) => {
    const ok = await deleteCustomTheme(themeId);
    if (editingTheme?.id === themeId) {
      setEditingTheme(null);
    }
    if (ok) {
      addToast('info', t('settings.toastDeletedTheme', { name }));
    }
  };

  const handleExportTheme = async (themeId: string, name: string) => {
    const json = exportThemeJson(themeId);
    try {
      await navigator.clipboard.writeText(json);
      addToast('success', t('settings.toastCopiedThemeJson', { name }));
    } catch {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.theme.json`;
      a.click();
      URL.revokeObjectURL(url);
      addToast('success', t('settings.toastDownloadedThemeJson', { name }));
    }
  };

  const handleImportTheme = async () => {
    const result = await importThemeJson(importJsonText);
    if (!result.ok) {
      addToast('error', result.error);
      return;
    }
    setImportJsonText('');
    setShowImportPanel(false);
    setEditingTheme(result.theme);
    addToast('success', t('settings.toastImportedTheme', { name: result.theme.name }));
  };

  const updateThemeColor = (key: keyof ThemeColors, value: string) => {
    if (!editingTheme) {
      return;
    }
    setEditingTheme({
      ...editingTheme,
      colors: {
        ...editingTheme.colors,
        [key]: value,
      },
    });
  };

  const updateThemeBaseMode = (baseMode: ThemeBaseMode) => {
    if (!editingTheme) {
      return;
    }
    setEditingTheme({ ...editingTheme, baseMode });
  };

  const renderThemeCard = (theme: ThemeDefinition, isCustom: boolean) => {
    const isActive = settings.appearance.activeThemeId === theme.id;
    return (
      <div
        key={theme.id}
        className={`flex flex-col gap-2 rounded-lg border p-2.5 transition-colors ${
          isActive
            ? 'border-blue-500 bg-blue-500/10'
            : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
        }`}
      >
        <button
          type="button"
          onClick={() => void setActiveTheme(theme.id)}
          className="flex flex-col gap-2 text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-medium text-slate-100">{theme.name}</span>
            {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-blue-400" />}
          </div>
          <div className="flex overflow-hidden rounded border border-slate-700/60">
            <span className="h-4 flex-1" style={{ backgroundColor: theme.colors.background }} />
            <span className="h-4 flex-1" style={{ backgroundColor: theme.colors.surface }} />
            <span
              className="h-4 flex-1"
              style={{ backgroundColor: theme.colors.surfaceElevated }}
            />
            <span className="h-4 flex-1" style={{ backgroundColor: theme.colors.accent }} />
            <span className="h-4 flex-1" style={{ backgroundColor: theme.colors.syntaxString }} />
          </div>
        </button>

        <div className="flex items-center justify-between gap-1 text-[10px]">
          <span className="uppercase tracking-wider text-slate-500">
            {theme.baseMode === 'light' ? t('settings.modeLight') : t('settings.modeDark')}
          </span>
          <div className="flex items-center gap-1">
            {isCustom && (
              <>
                <button
                  type="button"
                  onClick={() => setEditingTheme({ ...theme, colors: { ...theme.colors } })}
                  className="rounded px-1.5 py-0.5 text-slate-300 hover:bg-slate-800"
                >
                  {t('common.edit')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteCustomTheme(theme.id, theme.name)}
                  className="rounded p-0.5 text-rose-400 hover:bg-rose-500/15"
                  aria-label={t('settings.deleteThemeAria', { name: theme.name })}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleExportTheme(theme.id, theme.name)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              title={t('settings.exportThemeTitle')}
              aria-label={t('settings.exportThemeAria', { name: theme.name })}
            >
              <Download className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">{t('settings.themesTitle')}</h3>
            <p className="text-[11px] text-slate-400">{t('settings.themesDesc')}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowImportPanel((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
            >
              <Upload className="h-3 w-3" />
              {t('settings.importJson')}
            </button>
            <button
              type="button"
              onClick={() => void handleCreateCustomTheme()}
              className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-500"
            >
              <Plus className="h-3 w-3" />
              {t('settings.newCustomTheme')}
            </button>
          </div>
        </div>

        {showImportPanel && (
          <div className="space-y-2 rounded-lg border border-slate-700 bg-slate-950/70 p-3">
            <div className="text-[11px] font-medium text-slate-300">
              {t('settings.pasteThemeJson', { count: THEME_COLOR_KEYS.length })}
            </div>
            <textarea
              rows={6}
              value={importJsonText}
              onChange={(e) => setImportJsonText(e.target.value)}
              placeholder='{"name":"My Theme","baseMode":"dark","colors":{...}}'
              className="w-full rounded border border-slate-700 bg-slate-950 p-2 font-mono text-[11px] text-slate-100 focus:border-blue-500 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportPanel(false)}
                className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void handleImportTheme()}
                className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-500"
              >
                {t('settings.importAndApply')}
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
          {BUILT_IN_THEMES.map((theme) => renderThemeCard(theme, false))}
        </div>
      </section>

      {customThemeDefs.length > 0 && (
        <section className="space-y-2">
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {t('settings.customThemesHeading', { count: customThemeDefs.length })}
          </h4>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
            {customThemeDefs.map((theme) => renderThemeCard(theme, true))}
          </div>
        </section>
      )}

      {editingTheme && (
        <section className="space-y-3 rounded-lg border border-blue-500/40 bg-slate-950/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-100">
              {t('settings.editingTheme', { name: editingTheme.name })}
            </h4>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleExportTheme(editingTheme.id, editingTheme.name)}
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
              >
                <Copy className="h-3 w-3" />
                {t('settings.copyJson')}
              </button>
              <button
                type="button"
                onClick={() => void handleSaveEditedTheme()}
                className="rounded bg-blue-600 px-3 py-1 text-[11px] font-medium text-white hover:bg-blue-500"
              >
                {t('settings.saveAndApply')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-[11px] text-slate-400">
              <span>{t('settings.themeName')}</span>
              <input
                type="text"
                value={editingTheme.name}
                onChange={(e) => setEditingTheme({ ...editingTheme, name: e.target.value })}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-[11px] text-slate-400">
              <span>{t('settings.baseMode')}</span>
              <select
                value={editingTheme.baseMode}
                onChange={(e) => updateThemeBaseMode(e.target.value === 'light' ? 'light' : 'dark')}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="dark">{t('settings.modeDark')}</option>
                <option value="light">{t('settings.modeLight')}</option>
              </select>
            </label>
          </div>

          {COLOR_GROUPS.map((group) => (
            <div key={group.titleKey} className="space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {t(group.titleKey)}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {group.keys.map(({ key, labelKey }) => (
                  <label
                    key={key}
                    className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900/70 px-2 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[10px] text-slate-300">{t(labelKey)}</div>
                      <div className="font-mono text-[9px] text-slate-500">
                        {editingTheme.colors[key]}
                      </div>
                    </div>
                    <input
                      type="color"
                      value={editingTheme.colors[key]}
                      onChange={(e) => updateThemeColor(key, e.target.value)}
                      className="h-6 w-7 shrink-0 cursor-pointer rounded border border-slate-700 bg-transparent p-0"
                    />
                  </label>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="space-y-4 border-t border-slate-800 pt-4">
        <div>
          <h4 className="text-xs font-semibold text-slate-200">{t('settings.typographyTitle')}</h4>
          <p className="text-[11px] text-slate-400">{t('settings.typographyDesc')}</p>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="space-y-1 text-[11px] text-slate-400">
            <span>{t('settings.uiFontFamily')}</span>
            <select
              value={settings.appearance.uiFontFamily}
              onChange={(e) =>
                void updateSettings((cur) => ({
                  ...cur,
                  appearance: { ...cur.appearance, uiFontFamily: e.target.value },
                }))
              }
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              {UI_FONT_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[11px] text-slate-400">
            <span>{t('settings.editorFontFamily')}</span>
            <select
              value={settings.appearance.editorFontFamily}
              onChange={(e) =>
                void updateSettings((cur) => ({
                  ...cur,
                  appearance: { ...cur.appearance, editorFontFamily: e.target.value },
                }))
              }
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              {EDITOR_FONT_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="font-medium text-slate-200">{t('settings.uiFontSize')}</div>
            <div className="text-[11px] text-slate-400">{t('settings.uiFontSizeDesc')}</div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={13}
              max={18}
              value={settings.appearance.uiFontSize}
              onChange={(e) =>
                void updateSettings((cur) => ({
                  ...cur,
                  appearance: { ...cur.appearance, uiFontSize: Number(e.target.value) },
                }))
              }
            />
            <span className="w-10 text-right font-mono text-xs text-slate-200">
              {settings.appearance.uiFontSize}px
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="font-medium text-slate-200">{t('settings.editorFontSize')}</div>
            <div className="text-[11px] text-slate-400">{t('settings.editorFontSizeDesc')}</div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={10}
              max={22}
              value={settings.appearance.editorFontSize}
              onChange={(e) =>
                void updateSettings((cur) => ({
                  ...cur,
                  appearance: { ...cur.appearance, editorFontSize: Number(e.target.value) },
                }))
              }
            />
            <span className="w-10 text-right font-mono text-xs text-slate-200">
              {settings.appearance.editorFontSize}px
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}

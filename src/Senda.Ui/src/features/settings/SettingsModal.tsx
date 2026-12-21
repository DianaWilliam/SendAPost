import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Code2,
  Copy,
  Download,
  Globe,
  Palette,
  Plus,
  RotateCcw,
  Settings,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { CustomThemeDto } from '../../ipc/types';
import { useSettingsStore } from '../../state/settingsStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { EDITOR_FONT_PRESETS, UI_FONT_PRESETS } from '../../themes/fonts';
import { BUILT_IN_THEMES, resolveThemeById } from '../../themes/presets';
import {
  THEME_COLOR_KEYS,
  type ThemeBaseMode,
  type ThemeColors,
  type ThemeDefinition,
} from '../../themes/themeTypes';

type SettingsTab = 'appearance' | 'general' | 'http' | 'editor' | 'load';

const SETTINGS_TABS: Array<{ id: SettingsTab; label: string; icon: typeof Palette }> = [
  { id: 'appearance', label: 'Appearance & Themes', icon: Palette },
  { id: 'general', label: 'General & Workspaces', icon: Settings },
  { id: 'http', label: 'HTTP & Network', icon: Globe },
  { id: 'editor', label: 'Editor', icon: Code2 },
  { id: 'load', label: 'Load Testing', icon: Activity },
];

const COLOR_GROUPS: Array<{ title: string; keys: Array<{ key: keyof ThemeColors; label: string }> }> = [
  {
    title: 'UI Palette',
    keys: [
      { key: 'background', label: 'Background' },
      { key: 'surface', label: 'Surface' },
      { key: 'surfaceElevated', label: 'Elevated' },
      { key: 'border', label: 'Border' },
      { key: 'text', label: 'Text' },
      { key: 'textMuted', label: 'Muted Text' },
      { key: 'accent', label: 'Accent' },
      { key: 'accentHover', label: 'Accent Hover' },
    ],
  },
  {
    title: 'Editor & Syntax',
    keys: [
      { key: 'editorBackground', label: 'Editor BG' },
      { key: 'editorGutter', label: 'Gutter BG' },
      { key: 'syntaxKey', label: 'JSON Key' },
      { key: 'syntaxString', label: 'String' },
      { key: 'syntaxNumber', label: 'Number' },
      { key: 'syntaxBoolean', label: 'Boolean / Null' },
      { key: 'syntaxKeyword', label: 'Keyword' },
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

export function SettingsModal() {
  const show = useUiStore((s) => s.showSettingsModal);
  const setShow = useUiStore((s) => s.setShowSettingsModal);
  const addToast = useUiStore((s) => s.addToast);

  const settings = useSettingsStore((s) => s.settings);
  const isSaving = useSettingsStore((s) => s.isSaving);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const setActiveTheme = useSettingsStore((s) => s.setActiveTheme);
  const saveCustomTheme = useSettingsStore((s) => s.saveCustomTheme);
  const deleteCustomTheme = useSettingsStore((s) => s.deleteCustomTheme);
  const duplicateThemeAsCustom = useSettingsStore((s) => s.duplicateThemeAsCustom);
  const importThemeJson = useSettingsStore((s) => s.importThemeJson);
  const exportThemeJson = useSettingsStore((s) => s.exportThemeJson);
  const resetDefaults = useSettingsStore((s) => s.resetDefaults);

  const clearRecentWorkspaces = useWorkspaceStore((s) => s.clearRecentWorkspaces);

  const [activeTab, setActiveTab] = useState<SettingsTab>('appearance');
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

  useEffect(() => {
    if (!show) {
      setShowImportPanel(false);
      setEditingTheme(null);
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setShow(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [show, setShow]);

  if (!show) {
    return null;
  }

  const handleCreateCustomTheme = async () => {
    const created = await duplicateThemeAsCustom(activeTheme.id, `${activeTheme.name} Custom`);
    if (created) {
      setEditingTheme(created);
      addToast('success', `Created custom theme "${created.name}".`);
    }
  };

  const handleSaveEditedTheme = async () => {
    if (!editingTheme) {
      return;
    }
    if (!editingTheme.name.trim()) {
      addToast('error', 'Theme name cannot be empty.');
      return;
    }
    const ok = await saveCustomTheme(editingTheme, true);
    if (ok) {
      addToast('success', `Saved theme "${editingTheme.name}".`);
    } else {
      addToast('error', 'Failed to save custom theme.');
    }
  };

  const handleDeleteCustomTheme = async (themeId: string, name: string) => {
    const ok = await deleteCustomTheme(themeId);
    if (editingTheme?.id === themeId) {
      setEditingTheme(null);
    }
    if (ok) {
      addToast('info', `Deleted custom theme "${name}".`);
    }
  };

  const handleExportTheme = async (themeId: string, name: string) => {
    const json = exportThemeJson(themeId);
    try {
      await navigator.clipboard.writeText(json);
      addToast('success', `Copied "${name}" theme JSON to clipboard.`);
    } catch {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.theme.json`;
      a.click();
      URL.revokeObjectURL(url);
      addToast('success', `Downloaded "${name}" theme JSON.`);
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
    addToast('success', `Imported theme "${result.theme.name}".`);
  };

  const handleClearUiCache = () => {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith('senda:') && key !== 'senda:settings-cache:v1') {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        window.localStorage.removeItem(key);
      }
      addToast('success', `Cleared ${keysToRemove.length} cached UI entries.`);
    } catch {
      addToast('error', 'Failed to clear local UI cache.');
    }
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
            <span className="h-4 flex-1" style={{ backgroundColor: theme.colors.surfaceElevated }} />
            <span className="h-4 flex-1" style={{ backgroundColor: theme.colors.accent }} />
            <span className="h-4 flex-1" style={{ backgroundColor: theme.colors.syntaxString }} />
          </div>
        </button>

        <div className="flex items-center justify-between gap-1 text-[10px]">
          <span className="uppercase tracking-wider text-slate-500">{theme.baseMode}</span>
          <div className="flex items-center gap-1">
            {isCustom && (
              <>
                <button
                  type="button"
                  onClick={() => setEditingTheme({ ...theme, colors: { ...theme.colors } })}
                  className="rounded px-1.5 py-0.5 text-slate-300 hover:bg-slate-800"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteCustomTheme(theme.id, theme.name)}
                  className="rounded p-0.5 text-rose-400 hover:bg-rose-500/15"
                  aria-label={`Delete ${theme.name}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleExportTheme(theme.id, theme.name)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              title="Export theme JSON"
              aria-label={`Export ${theme.name}`}
            >
              <Download className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setShow(false);
        }
      }}
    >
      <div
        role="dialog"
        aria-label="Settings"
        className="flex h-[min(86vh,680px)] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-100">Settings</h2>
            {isSaving && (
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                Saving...
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void resetDefaults().then(() => addToast('info', 'Settings reset to defaults.'))}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
            >
              <RotateCcw className="h-3 w-3" />
              Reset Defaults
            </button>
            <button
              type="button"
              onClick={() => setShow(false)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              aria-label="Close settings"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Sidebar Nav */}
          <nav className="w-52 shrink-0 border-r border-slate-800 bg-slate-950/40 p-2.5">
            <div className="space-y-1">
              {SETTINGS_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors ${
                      active
                        ? 'bg-blue-600/20 text-blue-200'
                        : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Content */}
          <div className="min-h-0 flex-1 overflow-y-auto p-5 text-xs">
            {activeTab === 'appearance' && (
              <div className="space-y-5">
                <section className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-100">Themes</h3>
                      <p className="text-[11px] text-slate-400">
                        Choose a built-in preset or create and import your own custom JSON theme.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowImportPanel((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                      >
                        <Upload className="h-3 w-3" />
                        Import JSON
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCreateCustomTheme()}
                        className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-500"
                      >
                        <Plus className="h-3 w-3" />
                        New Custom Theme
                      </button>
                    </div>
                  </div>

                  {showImportPanel && (
                    <div className="space-y-2 rounded-lg border border-slate-700 bg-slate-950/70 p-3">
                      <div className="text-[11px] font-medium text-slate-300">
                        Paste Theme JSON ({THEME_COLOR_KEYS.length} required #RRGGBB colors)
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
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleImportTheme()}
                          className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-500"
                        >
                          Import & Apply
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
                      Custom Themes ({customThemeDefs.length})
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
                        Editing Theme: {editingTheme.name}
                      </h4>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleExportTheme(editingTheme.id, editingTheme.name)}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
                        >
                          <Copy className="h-3 w-3" />
                          Copy JSON
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveEditedTheme()}
                          className="rounded bg-blue-600 px-3 py-1 text-[11px] font-medium text-white hover:bg-blue-500"
                        >
                          Save & Apply
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <label className="space-y-1 text-[11px] text-slate-400">
                        <span>Theme Name</span>
                        <input
                          type="text"
                          value={editingTheme.name}
                          onChange={(e) => setEditingTheme({ ...editingTheme, name: e.target.value })}
                          className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                        />
                      </label>
                      <label className="space-y-1 text-[11px] text-slate-400">
                        <span>Base Mode</span>
                        <select
                          value={editingTheme.baseMode}
                          onChange={(e) => updateThemeBaseMode(e.target.value === 'light' ? 'light' : 'dark')}
                          className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                        >
                          <option value="dark">Dark</option>
                          <option value="light">Light</option>
                        </select>
                      </label>
                    </div>

                    {COLOR_GROUPS.map((group) => (
                      <div key={group.title} className="space-y-2">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          {group.title}
                        </div>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {group.keys.map(({ key, label }) => (
                            <label
                              key={key}
                              className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900/70 px-2 py-1.5"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-[10px] text-slate-300">{label}</div>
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
                    <h4 className="text-xs font-semibold text-slate-200">Typography &amp; Density</h4>
                    <p className="text-[11px] text-slate-400">
                      Customize interface and editor fonts. Monospace presets use OS-installed fonts with automatic fallbacks.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <label className="space-y-1 text-[11px] text-slate-400">
                      <span>UI Font Family</span>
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
                      <span>Editor Font Family</span>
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
                      <div className="font-medium text-slate-200">UI Base Font Size</div>
                      <div className="text-[11px] text-slate-400">
                        Controls global UI density (default 15px matches compact Postman-like layout).
                      </div>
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
                      <div className="font-medium text-slate-200">Editor Font Size</div>
                      <div className="text-[11px] text-slate-400">
                        Applies to URL input, JSON/XML body editor, and response viewer.
                      </div>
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
            )}

            {activeTab === 'general' && (
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-100">General & Workspaces</h3>

                <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <div>
                    <div className="font-medium text-slate-200">Reopen last workspace on startup</div>
                    <div className="text-[11px] text-slate-400">
                      Automatically loads the previous workspace when SendAPost launches.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.general.reopenLastWorkspace}
                    onChange={(e) =>
                      void updateSettings((cur) => ({
                        ...cur,
                        general: { ...cur.general, reopenLastWorkspace: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <div>
                    <div className="font-medium text-slate-200">Confirm before closing unsaved tabs</div>
                    <div className="text-[11px] text-slate-400">
                      Shows a Save / Discard prompt when closing tabs with unsaved changes.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.general.confirmUnsavedTabClose}
                    onChange={(e) =>
                      void updateSettings((cur) => ({
                        ...cur,
                        general: { ...cur.general, confirmUnsavedTabClose: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-blue-600"
                  />
                </label>

                <div className="space-y-2 border-t border-slate-800 pt-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    History & Local Cache
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void clearRecentWorkspaces()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                      Clear Recent Workspaces
                    </button>
                    <button
                      type="button"
                      onClick={handleClearUiCache}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                      Clear Local UI Cache (Tabs & Drafts)
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'http' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">HTTP & Network Defaults</h3>
                  <p className="text-[11px] text-slate-400">
                    Applied as the default transport profile when initializing new workspaces.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1 text-[11px] text-slate-400">
                    <span>Default Timeout (ms)</span>
                    <input
                      type="number"
                      min={100}
                      max={600000}
                      step={500}
                      value={settings.httpDefaults.timeoutMs ?? 30000}
                      onChange={(e) =>
                        void updateSettings((cur) => ({
                          ...cur,
                          httpDefaults: {
                            ...cur.httpDefaults,
                            timeoutMs: Math.max(100, Math.min(600000, Number(e.target.value) || 30000)),
                          },
                        }))
                      }
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] text-slate-400">
                    <span>Max Redirects</span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={settings.httpDefaults.maxRedirects ?? 10}
                      onChange={(e) =>
                        void updateSettings((cur) => ({
                          ...cur,
                          httpDefaults: {
                            ...cur.httpDefaults,
                            maxRedirects: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
                          },
                        }))
                      }
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                    />
                  </label>
                </div>

                <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <div>
                    <div className="font-medium text-slate-200">Verify SSL / TLS Certificates</div>
                    <div className="text-[11px] text-slate-400">
                      Disable only for trusted local self-signed development endpoints.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.httpDefaults.verifySsl ?? true}
                    onChange={(e) =>
                      void updateSettings((cur) => ({
                        ...cur,
                        httpDefaults: { ...cur.httpDefaults, verifySsl: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <div>
                    <div className="font-medium text-slate-200">Follow Redirects</div>
                    <div className="text-[11px] text-slate-400">
                      Automatically follow HTTP 3xx responses.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.httpDefaults.followRedirects ?? true}
                    onChange={(e) =>
                      void updateSettings((cur) => ({
                        ...cur,
                        httpDefaults: { ...cur.httpDefaults, followRedirects: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <div>
                    <div className="font-medium text-slate-200">Use Cookies</div>
                    <div className="text-[11px] text-slate-400">
                      Enable cookie jar by default for new workspaces.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.httpDefaults.useCookies ?? false}
                    onChange={(e) =>
                      void updateSettings((cur) => ({
                        ...cur,
                        httpDefaults: { ...cur.httpDefaults, useCookies: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-blue-600"
                  />
                </label>
              </div>
            )}

            {activeTab === 'editor' && (
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-100">Editor Preferences</h3>

                <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <div>
                    <div className="font-medium text-slate-200">Word Wrap</div>
                    <div className="text-[11px] text-slate-400">
                      Wrap long lines inside JSON/XML request and response editors.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.editor.wordWrap}
                    onChange={(e) =>
                      void updateSettings((cur) => ({
                        ...cur,
                        editor: { ...cur.editor, wordWrap: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <div>
                    <div className="font-medium text-slate-200">Auto-format JSON responses</div>
                    <div className="text-[11px] text-slate-400">
                      Automatically pretty-print valid JSON bodies in the response viewer.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.editor.autoFormatResponseJson}
                    onChange={(e) =>
                      void updateSettings((cur) => ({
                        ...cur,
                        editor: { ...cur.editor, autoFormatResponseJson: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                  <div>
                    <div className="font-medium text-slate-200">Tab Size</div>
                    <div className="text-[11px] text-slate-400">
                      Number of spaces per tab in CodeMirror editors.
                    </div>
                  </div>
                  <select
                    value={settings.editor.tabSize}
                    onChange={(e) =>
                      void updateSettings((cur) => ({
                        ...cur,
                        editor: { ...cur.editor, tabSize: Number(e.target.value) },
                      }))
                    }
                    className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                  >
                    <option value={2}>2 spaces</option>
                    <option value={4}>4 spaces</option>
                    <option value={8}>8 spaces</option>
                  </select>
                </label>
              </div>
            )}

            {activeTab === 'load' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">Load Testing</h3>
                  <p className="text-[11px] text-slate-400">
                    Configure safety warning thresholds and local execution history retention.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="space-y-1 text-[11px] text-slate-400">
                    <span>VU Warning Threshold</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={settings.loadTest.vuWarningThreshold}
                      onChange={(e) =>
                        void updateSettings((cur) => ({
                          ...cur,
                          loadTest: {
                            ...cur.loadTest,
                            vuWarningThreshold: Math.max(1, Math.min(500, Number(e.target.value) || 100)),
                          },
                        }))
                      }
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] text-slate-400">
                    <span>RPS Warning Threshold</span>
                    <input
                      type="number"
                      min={1}
                      max={5000}
                      value={settings.loadTest.rpsWarningThreshold}
                      onChange={(e) =>
                        void updateSettings((cur) => ({
                          ...cur,
                          loadTest: {
                            ...cur.loadTest,
                            rpsWarningThreshold: Math.max(1, Math.min(5000, Number(e.target.value) || 1000)),
                          },
                        }))
                      }
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] text-slate-400">
                    <span>Max History Entries</span>
                    <input
                      type="number"
                      min={10}
                      max={200}
                      value={settings.loadTest.maxHistoryEntries}
                      onChange={(e) =>
                        void updateSettings((cur) => ({
                          ...cur,
                          loadTest: {
                            ...cur.loadTest,
                            maxHistoryEntries: Math.max(10, Math.min(200, Number(e.target.value) || 50)),
                          },
                        }))
                      }
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

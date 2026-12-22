import { useSettingsStore } from '../../../state/settingsStore';
import { useTranslation } from '../../../i18n';

export function EditorSettingsTab() {
  const { t } = useTranslation();
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-slate-100">{t('settings.editorPrefsTitle')}</h3>

      <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <div>
          <div className="font-medium text-slate-200">{t('settings.wordWrap')}</div>
          <div className="text-[11px] text-slate-400">{t('settings.wordWrapDesc')}</div>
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
          <div className="font-medium text-slate-200">{t('settings.autoFormatJson')}</div>
          <div className="text-[11px] text-slate-400">{t('settings.autoFormatJsonDesc')}</div>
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
          <div className="font-medium text-slate-200">{t('settings.tabSize')}</div>
          <div className="text-[11px] text-slate-400">{t('settings.tabSizeDesc')}</div>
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
          <option value={2}>{t('settings.tabSpaces', { count: 2 })}</option>
          <option value={4}>{t('settings.tabSpaces', { count: 4 })}</option>
          <option value={8}>{t('settings.tabSpaces', { count: 8 })}</option>
        </select>
      </label>
    </div>
  );
}

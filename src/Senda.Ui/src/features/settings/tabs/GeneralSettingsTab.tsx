import { Trash2 } from 'lucide-react';
import { useSettingsStore } from '../../../state/settingsStore';
import { useUiStore } from '../../../state/uiStore';
import { useWorkspaceStore } from '../../../state/workspaceStore';
import { type AppLanguage, SUPPORTED_LANGUAGES, useTranslation } from '../../../i18n';

export function GeneralSettingsTab() {
  const { t } = useTranslation();
  const addToast = useUiStore((s) => s.addToast);
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const clearRecentWorkspaces = useWorkspaceStore((s) => s.clearRecentWorkspaces);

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
      addToast('success', t('settings.toastClearedCache', { count: keysToRemove.length }));
    } catch {
      addToast('error', t('settings.toastClearCacheFailed'));
    }
  };

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-slate-100">{t('settings.generalTitle')}</h3>

      <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <div>
          <div className="font-medium text-slate-200">{t('settings.languageLabel')}</div>
          <div className="text-[11px] text-slate-400">{t('settings.languageDesc')}</div>
        </div>
        <select
          aria-label={t('settings.languageSelectAria')}
          value={settings.language}
          onChange={(e) =>
            void updateSettings((cur) => ({
              ...cur,
              language: e.target.value as AppLanguage,
            }))
          }
          className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
        >
          {SUPPORTED_LANGUAGES.map((lang) => (
            <option key={lang.id} value={lang.id}>
              {lang.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <div>
          <div className="font-medium text-slate-200">{t('settings.reopenLastLabel')}</div>
          <div className="text-[11px] text-slate-400">{t('settings.reopenLastDesc')}</div>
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
          <div className="font-medium text-slate-200">{t('settings.confirmCloseLabel')}</div>
          <div className="text-[11px] text-slate-400">{t('settings.confirmCloseDesc')}</div>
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
          {t('settings.historyCacheHeading')}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void clearRecentWorkspaces()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            <Trash2 className="h-3.5 w-3.5 text-slate-400" />
            {t('settings.clearRecentWorkspaces')}
          </button>
          <button
            type="button"
            onClick={handleClearUiCache}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            <Trash2 className="h-3.5 w-3.5 text-slate-400" />
            {t('settings.clearLocalCache')}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useSettingsStore } from '../../../state/settingsStore';
import { useTranslation } from '../../../i18n';

export function LoadSettingsTab() {
  const { t } = useTranslation();
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-100">{t('settings.loadTitle')}</h3>
        <p className="text-[11px] text-slate-400">{t('settings.loadDesc')}</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-[11px] text-slate-400">
          <span>{t('settings.vuWarningThreshold')}</span>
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
          <span>{t('settings.rpsWarningThreshold')}</span>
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
          <span>{t('settings.maxHistoryEntries')}</span>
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
  );
}

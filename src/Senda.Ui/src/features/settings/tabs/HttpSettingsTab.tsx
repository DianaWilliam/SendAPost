import { useSettingsStore } from '../../../state/settingsStore';
import { useTranslation } from '../../../i18n';

export function HttpSettingsTab() {
  const { t } = useTranslation();
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-100">{t('settings.httpTitle')}</h3>
        <p className="text-[11px] text-slate-400">{t('settings.httpDesc')}</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1 text-[11px] text-slate-400">
          <span>{t('settings.defaultTimeout')}</span>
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
          <span>{t('settings.maxRedirects')}</span>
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
          <div className="font-medium text-slate-200">{t('settings.verifySsl')}</div>
          <div className="text-[11px] text-slate-400">{t('settings.verifySslDesc')}</div>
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
          <div className="font-medium text-slate-200">{t('settings.followRedirects')}</div>
          <div className="text-[11px] text-slate-400">{t('settings.followRedirectsDesc')}</div>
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
          <div className="font-medium text-slate-200">{t('settings.useCookies')}</div>
          <div className="text-[11px] text-slate-400">{t('settings.useCookiesDesc')}</div>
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
  );
}

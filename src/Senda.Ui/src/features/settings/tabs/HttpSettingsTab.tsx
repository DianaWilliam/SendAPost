import { useSettingsStore } from '../../../state/settingsStore';

export function HttpSettingsTab() {
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  return (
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
  );
}

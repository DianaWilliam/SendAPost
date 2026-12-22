import { useSettingsStore } from '../../../state/settingsStore';

export function EditorSettingsTab() {
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  return (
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
  );
}

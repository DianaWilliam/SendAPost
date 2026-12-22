import { Trash2 } from 'lucide-react';
import { useSettingsStore } from '../../../state/settingsStore';
import { useUiStore } from '../../../state/uiStore';
import { useWorkspaceStore } from '../../../state/workspaceStore';

export function GeneralSettingsTab() {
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
      addToast('success', `Cleared ${keysToRemove.length} cached UI entries.`);
    } catch {
      addToast('error', 'Failed to clear local UI cache.');
    }
  };

  return (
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
  );
}

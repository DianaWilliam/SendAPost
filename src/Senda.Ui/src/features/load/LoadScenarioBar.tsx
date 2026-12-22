import { Plus, Save, Trash2 } from 'lucide-react';
import { useLoadTestStore } from '../../state/loadTestStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { useTranslation } from '../../i18n';

export function LoadScenarioBar() {
  const { t } = useTranslation();
  const scenarios = useWorkspaceStore((s) => s.workspace?.loadScenarios ?? []);

  const relativePath = useLoadTestStore((s) => s.relativePath);
  const name = useLoadTestStore((s) => s.name);
  const isDirty = useLoadTestStore((s) => s.isDirty);
  const isSaving = useLoadTestStore((s) => s.isSavingScenario);
  const status = useLoadTestStore((s) => s.status);

  const loadScenario = useLoadTestStore((s) => s.loadScenario);
  const newScenario = useLoadTestStore((s) => s.newScenario);
  const setName = useLoadTestStore((s) => s.setName);
  const saveScenario = useLoadTestStore((s) => s.saveScenario);
  const deleteScenario = useLoadTestStore((s) => s.deleteScenario);

  const isRunning = status === 'starting' || status === 'running';

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          {t('load.scenario')}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={isRunning}
            onClick={newScenario}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            title={t('load.newScenarioTitle')}
          >
            <Plus className="h-3 w-3" />
            {t('common.new')}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void saveScenario()}
            className="inline-flex items-center gap-1 rounded border border-blue-500/40 bg-blue-600/20 px-2 py-1 text-[11px] font-medium text-blue-200 hover:bg-blue-600/30 disabled:opacity-50"
            title={t('load.saveScenarioTitle')}
          >
            <Save className="h-3 w-3" />
            {isSaving ? t('common.saving') : isDirty ? t('load.saveDirty') : t('common.save')}
          </button>
          {relativePath && (
            <button
              type="button"
              disabled={isRunning}
              onClick={() => void deleteScenario(relativePath)}
              className="rounded border border-slate-700 bg-slate-950 p-1 text-slate-400 hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-50"
              title={t('load.deleteScenarioTitle')}
              aria-label={t('load.deleteScenarioTitle')}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {scenarios.length > 0 && (
        <select
          aria-label={t('load.savedScenariosAria')}
          value={relativePath ?? ''}
          disabled={isRunning}
          onChange={(e) => {
            const target = scenarios.find((s) => s.relativePath === e.target.value);
            if (target) {
              loadScenario(target);
            }
          }}
          className="w-full rounded border border-slate-700/80 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none disabled:opacity-50"
        >
          <option value="">{t('load.unsavedNewScenarioOption')}</option>
          {scenarios.map((item) => (
            <option key={item.relativePath} value={item.relativePath}>
              {item.scenario.name} ({item.relativePath})
            </option>
          ))}
        </select>
      )}

      <input
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={t('load.scenarioNamePlaceholder')}
        className="w-full rounded border border-slate-700/80 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
      />
      {relativePath && (
        <div className="truncate font-mono text-[10px] text-slate-500">{relativePath}</div>
      )}
    </section>
  );
}

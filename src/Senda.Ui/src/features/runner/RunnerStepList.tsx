import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useRunnerStore } from '../../state/runnerStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { getMethodBadgeClasses } from '../../utils/formatters';
import { StepRulesEditor } from './StepRulesEditor';
import { useTranslation } from '../../i18n';

export function RunnerStepList() {
  const { t } = useTranslation();
  const workspace = useWorkspaceStore((s) => s.workspace);
  const dirtyDraftsById = useRequestEditorStore((s) => s.dirtyDraftsById);

  const steps = useRunnerStore((s) => s.steps);
  const status = useRunnerStore((s) => s.status);
  const addRequestStep = useRunnerStore((s) => s.addRequestStep);
  const addRequestSteps = useRunnerStore((s) => s.addRequestSteps);
  const removeStep = useRunnerStore((s) => s.removeStep);
  const moveStep = useRunnerStore((s) => s.moveStep);
  const clearSteps = useRunnerStore((s) => s.clearSteps);
  const setStepAssertions = useRunnerStore((s) => s.setStepAssertions);
  const setStepExtractions = useRunnerStore((s) => s.setStepExtractions);

  const isRunning = status === 'running' || status === 'starting';
  const requests = workspace?.requests ?? [];
  const [selectedAddId, setSelectedAddId] = useState<string>('');
  const [expandedDraftIds, setExpandedDraftIds] = useState<Record<string, boolean>>({});

  const requestById = useMemo(() => {
    const map = new Map<string, { name: string; method: string; urlTemplate: string }>();
    for (const item of requests) {
      map.set(item.request.id, {
        name: item.request.name,
        method: item.request.method ?? 'GET',
        urlTemplate: item.request.urlTemplate,
      });
    }
    return map;
  }, [requests]);

  const effectiveAddId =
    selectedAddId && requestById.has(selectedAddId)
      ? selectedAddId
      : (requests[0]?.request.id ?? '');

  const toggleExpand = (draftId: string) => {
    setExpandedDraftIds((prev) => ({ ...prev, [draftId]: !prev[draftId] }));
  };

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          {t('runner.stepsHeader', { count: steps.length })}
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={isRunning || requests.length === 0}
            onClick={() =>
              addRequestSteps(
                requests.map((r) => r.request.id),
                false,
              )
            }
            className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            {t('runner.addAll')}
          </button>
          <button
            type="button"
            disabled={isRunning || steps.length === 0}
            onClick={clearSteps}
            className="rounded border border-slate-800 bg-slate-950 px-2 py-0.5 text-[11px] text-slate-400 hover:border-slate-700 hover:text-slate-200 disabled:opacity-50"
          >
            {t('common.clear')}
          </button>
        </div>
      </div>

      <div className="mb-2.5 flex items-center gap-1.5">
        <select
          aria-label={t('runner.selectRequestAria')}
          disabled={isRunning || requests.length === 0}
          value={effectiveAddId}
          onChange={(e) => setSelectedAddId(e.target.value)}
          className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-blue-500 focus:outline-none disabled:opacity-50"
        >
          {requests.length === 0 ? (
            <option value="">{t('runner.noRequestsInWorkspace')}</option>
          ) : (
            requests.map((item) => (
              <option key={item.request.id} value={item.request.id}>
                [{(item.request.method ?? 'GET').toUpperCase()}] {item.request.name}
              </option>
            ))
          )}
        </select>
        <button
          type="button"
          disabled={isRunning || !effectiveAddId}
          onClick={() => addRequestStep(effectiveAddId)}
          className="inline-flex shrink-0 items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          {t('common.add')}
        </button>
      </div>

      {steps.length === 0 ? (
        <div className="rounded border border-dashed border-slate-800 bg-slate-950/40 px-3 py-4 text-center text-xs text-slate-500">
          {t('runner.emptySteps')}
        </div>
      ) : (
        <div className="space-y-1.5">
          {steps.map((step, index) => {
            const info = requestById.get(step.requestId);
            const expanded = Boolean(expandedDraftIds[step.draftId]);
            const isDirty = Boolean(dirtyDraftsById[step.requestId]);

            return (
              <div
                key={step.draftId}
                className="rounded-md border border-slate-800 bg-slate-950/60 p-2"
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleExpand(step.draftId)}
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                    aria-label={
                      expanded ? t('runner.collapseRulesAria') : t('runner.expandRulesAria')
                    }
                  >
                    {expanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </button>

                  <span className="font-mono text-[10px] text-slate-500">#{index + 1}</span>

                  {info ? (
                    <>
                      <span
                        className={`rounded border px-1 py-0.5 font-mono text-[9px] font-semibold uppercase ${getMethodBadgeClasses(info.method)}`}
                      >
                        {info.method}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleExpand(step.draftId)}
                        className="min-w-0 flex-1 truncate text-left text-xs font-medium text-slate-200 hover:text-white"
                        title={info.urlTemplate}
                      >
                        {info.name}
                      </button>
                    </>
                  ) : (
                    <span className="min-w-0 flex-1 truncate text-xs text-rose-300">
                      {t('runner.missingRequest', { id: step.requestId })}
                    </span>
                  )}

                  {isDirty && (
                    <span
                      className="rounded border border-amber-500/40 bg-amber-500/10 px-1 py-0.5 text-[9px] font-medium text-amber-300"
                      title={t('runner.unsavedTooltip')}
                    >
                      {t('runner.unsavedBadge')}
                    </span>
                  )}

                  <span className="shrink-0 text-[10px] text-slate-500">
                    {step.assertions.length}A / {step.extractions.length}E
                  </span>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      disabled={isRunning || index === 0}
                      onClick={() => moveStep(step.draftId, 'up')}
                      className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-30"
                      aria-label={t('runner.moveStepUpAria')}
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={isRunning || index === steps.length - 1}
                      onClick={() => moveStep(step.draftId, 'down')}
                      className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-30"
                      aria-label={t('runner.moveStepDownAria')}
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => removeStep(step.draftId)}
                      className="rounded p-0.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-30"
                      aria-label={t('runner.removeStepAria')}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {expanded && (
                  <StepRulesEditor
                    assertions={step.assertions}
                    extractions={step.extractions}
                    disabled={isRunning}
                    onChangeAssertions={(next) => setStepAssertions(step.draftId, next)}
                    onChangeExtractions={(next) => setStepExtractions(step.draftId, next)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

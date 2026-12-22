import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  FileJson,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useLoadTestStore } from '../../state/loadTestStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { getMethodBadgeClasses } from '../../utils/formatters';
import { StepRulesEditor } from '../runner/StepRulesEditor';
import { useTranslation } from '../../i18n';

export function LoadStepList() {
  const { t } = useTranslation();
  const requests = useWorkspaceStore((s) => s.workspace?.requests ?? []);
  const steps = useLoadTestStore((s) => s.steps);
  const status = useLoadTestStore((s) => s.status);
  const dataFilePath = useLoadTestStore((s) => s.dataFilePath);
  const dataFilePreview = useLoadTestStore((s) => s.dataFilePreview);
  const previewError = useLoadTestStore((s) => s.previewError);
  const dataDistribution = useLoadTestStore((s) => s.dataDistribution);

  const addRequestStep = useLoadTestStore((s) => s.addRequestStep);
  const removeStep = useLoadTestStore((s) => s.removeStep);
  const moveStep = useLoadTestStore((s) => s.moveStep);
  const clearSteps = useLoadTestStore((s) => s.clearSteps);
  const setStepAssertions = useLoadTestStore((s) => s.setStepAssertions);
  const setStepExtractions = useLoadTestStore((s) => s.setStepExtractions);
  const setDataFilePath = useLoadTestStore((s) => s.setDataFilePath);
  const pickDataFile = useLoadTestStore((s) => s.pickDataFile);
  const previewDataFile = useLoadTestStore((s) => s.previewDataFile);
  const clearDataFile = useLoadTestStore((s) => s.clearDataFile);
  const setDataDistribution = useLoadTestStore((s) => s.setDataDistribution);

  const [selectedRequestId, setSelectedRequestId] = useState('');
  const [expandedDraftId, setExpandedDraftId] = useState<string | null>(null);

  const disabled = status === 'starting' || status === 'running';

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          {t('load.scenarioStepsTitle', { count: steps.length })}
        </span>
        {steps.length > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={clearSteps}
            className="text-[11px] text-slate-400 hover:text-rose-300 disabled:opacity-50"
          >
            {t('common.clear')}
          </button>
        )}
      </div>

      <div className="flex gap-1.5">
        <select
          aria-label={t('runner.selectRequestAria')}
          value={selectedRequestId}
          disabled={disabled || requests.length === 0}
          onChange={(e) => setSelectedRequestId(e.target.value)}
          className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
        >
          <option value="">{t('load.selectRequestOption')}</option>
          {requests.map((item) => (
            <option key={item.request.id} value={item.request.id}>
              [{(item.request.method ?? 'GET').toUpperCase()}] {item.request.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={disabled || !selectedRequestId}
          onClick={() => {
            if (selectedRequestId) {
              addRequestStep(selectedRequestId);
            }
          }}
          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          {t('common.add')}
        </button>
      </div>

      {steps.length === 0 ? (
        <div className="rounded border border-dashed border-slate-800 px-3 py-4 text-center text-[11px] text-slate-500">
          {t('load.emptySteps')}
        </div>
      ) : (
        <div className="space-y-2">
          {steps.map((step, idx) => {
            const req = requests.find((r) => r.request.id === step.requestId)?.request;
            const method = (req?.method ?? 'GET').toUpperCase();
            const isExpanded = expandedDraftId === step.draftId;
            const needsBody =
              step.extractions.length > 0 ||
              step.assertions.some((a) =>
                ['bodyContains', 'jsonPathExists', 'jsonPathEquals', 'jsonPathContains'].includes(
                  a.kind,
                ),
              );

            return (
              <div
                key={step.draftId}
                className="rounded-md border border-slate-800 bg-slate-950/70 p-2"
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setExpandedDraftId(isExpanded ? null : step.draftId)}
                    className="rounded p-0.5 text-slate-500 hover:text-slate-200"
                    aria-label={t('load.toggleStepRulesAria')}
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <span className="font-mono text-[10px] text-slate-500">#{idx + 1}</span>
                  <span
                    className={`rounded border px-1 py-0.2 font-mono text-[9px] font-semibold uppercase ${getMethodBadgeClasses(method)}`}
                  >
                    {method.slice(0, 6)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs text-slate-200">
                    {req?.name ?? t('load.missingRequest')}
                  </span>
                  {!needsBody && (
                    <span
                      className="rounded border border-emerald-500/20 bg-emerald-500/10 px-1 py-0.2 font-mono text-[9px] text-emerald-300"
                      title={t('load.drainTooltip')}
                    >
                      {t('load.drainBadge')}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={disabled || idx === 0}
                    onClick={() => moveStep(step.draftId, 'up')}
                    className="rounded p-0.5 text-slate-500 hover:text-slate-200 disabled:opacity-30"
                    aria-label={t('runner.moveStepUpAria')}
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={disabled || idx === steps.length - 1}
                    onClick={() => moveStep(step.draftId, 'down')}
                    className="rounded p-0.5 text-slate-500 hover:text-slate-200 disabled:opacity-30"
                    aria-label={t('runner.moveStepDownAria')}
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => removeStep(step.draftId)}
                    className="rounded p-0.5 text-slate-500 hover:text-rose-300 disabled:opacity-30"
                    aria-label={t('runner.removeStepAria')}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>

                {isExpanded && (
                  <StepRulesEditor
                    assertions={step.assertions}
                    extractions={step.extractions}
                    disabled={disabled}
                    onChangeAssertions={(next) => setStepAssertions(step.draftId, next)}
                    onChangeExtractions={(next) => setStepExtractions(step.draftId, next)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Optional Data File */}
      <div className="space-y-2 border-t border-slate-800 pt-2.5">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400">
            <FileJson className="h-3.5 w-3.5" />
            {t('load.dataFileOptional')}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={disabled}
              onClick={() => void pickDataFile()}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              {t('common.browseEllipsis')}
            </button>
            {dataFilePath && (
              <button
                type="button"
                disabled={disabled}
                onClick={clearDataFile}
                className="rounded p-0.5 text-slate-500 hover:text-rose-300"
                aria-label={t('runner.clearDataFileAria')}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {dataFilePath && (
          <>
            <div className="flex gap-1.5">
              <input
                type="text"
                disabled={disabled}
                value={dataFilePath}
                onChange={(e) => setDataFilePath(e.target.value)}
                onBlur={() => void previewDataFile()}
                className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[10px] text-slate-200 focus:border-blue-500 focus:outline-none"
              />
              <select
                aria-label={t('load.dataDistAria')}
                disabled={disabled}
                value={dataDistribution}
                onChange={(e) => setDataDistribution(e.target.value as 'roundRobin' | 'random')}
                className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-[10px] text-slate-200 focus:outline-none"
              >
                <option value="roundRobin">{t('load.distRoundRobin')}</option>
                <option value="random">{t('load.distRandom')}</option>
              </select>
            </div>
            {dataFilePreview && (
              <div className="text-[10px] text-emerald-300">
                {t('load.dataPreviewSummary', {
                  rows: dataFilePreview.totalRows,
                  columns: dataFilePreview.columns.join(', '),
                })}
              </div>
            )}
            {previewError && <div className="text-[10px] text-rose-300">{previewError}</div>}
          </>
        )}
      </div>
    </section>
  );
}

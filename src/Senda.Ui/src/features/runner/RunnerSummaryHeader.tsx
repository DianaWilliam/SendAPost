import { Download, Loader2, Play, Square } from 'lucide-react';
import { useRunnerStore } from '../../state/runnerStore';
import { formatDurationMs } from '../../utils/formatters';
import { getRunStatusBadgeClasses } from '../../utils/runnerHelpers';
import { type TranslationKey, useTranslation } from '../../i18n';

const RUN_STATUS_KEYS: Record<string, TranslationKey> = {
  idle: 'runner.statusIdle',
  starting: 'runner.statusStarting',
  running: 'runner.statusRunning',
  completed: 'runner.statusCompleted',
  canceled: 'runner.statusCanceled',
  failed: 'runner.statusFailed',
};

export function RunnerSummaryHeader() {
  const { t } = useTranslation();
  const runId = useRunnerStore((s) => s.runId);
  const status = useRunnerStore((s) => s.status);
  const progress = useRunnerStore((s) => s.progress);
  const summary = useRunnerStore((s) => s.summary);
  const runError = useRunnerStore((s) => s.runError);
  const isExporting = useRunnerStore((s) => s.isExporting);

  const startRun = useRunnerStore((s) => s.startRun);
  const cancelRun = useRunnerStore((s) => s.cancelRun);
  const exportReport = useRunnerStore((s) => s.exportReport);

  const isRunning = status === 'running' || status === 'starting';
  const canExport = Boolean(runId) && !isRunning && status !== 'idle' && !isExporting;

  const totalSteps = progress?.totalSteps ?? summary?.totalSteps ?? 0;
  const completedSteps = progress?.completedSteps ?? summary?.completedSteps ?? 0;
  const pct = totalSteps > 0 ? Math.min(100, Math.round((completedSteps / totalSteps) * 100)) : 0;

  const passedSteps = progress?.passedSteps ?? summary?.passedSteps ?? 0;
  const failedSteps = progress?.failedSteps ?? summary?.failedSteps ?? 0;
  const skippedSteps = progress?.skippedSteps ?? summary?.skippedSteps ?? 0;
  const elapsedMs = summary?.totalDurationMs ?? progress?.elapsedMs ?? 0;

  return (
    <div className="shrink-0 space-y-2.5 border-b border-slate-800 bg-slate-900/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isRunning ? (
            <button
              type="button"
              onClick={() => void cancelRun()}
              className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              {t('runner.cancelRun')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startRun()}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              {t('runner.runCollection')}
            </button>
          )}

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${getRunStatusBadgeClasses(status)}`}
          >
            {isRunning && <Loader2 className="h-3 w-3 animate-spin" />}
            {RUN_STATUS_KEYS[status] ? t(RUN_STATUS_KEYS[status]) : status}
          </span>

          {runId && (
            <span className="font-mono text-[10px] text-slate-500" title={runId}>
              {runId.slice(0, 8)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!canExport}
            onClick={() => void exportReport('json')}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            {t('runner.exportJson')}
          </button>
          <button
            type="button"
            disabled={!canExport}
            onClick={() => void exportReport('csv')}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            {t('runner.exportCsv')}
          </button>
        </div>
      </div>

      {runError && (
        <div className="rounded border border-rose-500/40 bg-rose-950/30 px-2.5 py-1.5 text-xs text-rose-200">
          {runError}
        </div>
      )}

      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>
            {t('runner.stepsProgress', {
              completed: completedSteps,
              total: totalSteps,
              pct,
            })}
            {progress && progress.totalIterations > 0
              ? ` · ${t('runner.iterProgress', {
                  completed: progress.completedIterations,
                  total: progress.totalIterations,
                })}`
              : ''}
          </span>
          <span className="font-mono">{formatDurationMs(elapsedMs)}</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className={`h-full transition-all duration-150 ${
              failedSteps > 0 ? 'bg-rose-500' : 'bg-emerald-500'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <KpiCard
          label={t('runner.kpiPassed')}
          value={String(passedSteps)}
          tone="text-emerald-300"
        />
        <KpiCard label={t('runner.kpiFailed')} value={String(failedSteps)} tone="text-rose-300" />
        <KpiCard
          label={t('runner.kpiSkipped')}
          value={String(skippedSteps)}
          tone="text-amber-300"
        />
        <KpiCard
          label={t('runner.kpiAssertions')}
          value={summary ? `${summary.passedAssertions}/${summary.totalAssertions}` : '-'}
          tone="text-slate-100"
        />
        <KpiCard
          label={t('runner.kpiTiming')}
          value={
            summary
              ? `${formatDurationMs(summary.avgStepDurationMs)} / ${formatDurationMs(summary.p95StepDurationMs)} / ${formatDurationMs(summary.maxStepDurationMs)}`
              : '-'
          }
          tone="text-blue-200"
          compact
        />
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  tone,
  compact = false,
}: {
  label: string;
  value: string;
  tone: string;
  compact?: boolean;
}) {
  return (
    <div className="rounded border border-slate-800 bg-slate-950/70 px-2.5 py-1.5">
      <div className="text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
      <div
        className={`mt-0.5 font-mono font-semibold ${compact ? 'text-[11px]' : 'text-sm'} ${tone}`}
      >
        {value}
      </div>
    </div>
  );
}

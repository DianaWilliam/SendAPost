import { CheckCircle2, Lock, X, XCircle } from 'lucide-react';
import type { RunnerStepOutcomeDto } from '../../ipc/types';
import {
  formatBytes,
  formatDurationMs,
  getMethodBadgeClasses,
  getStatusBadgeClasses,
  tryPrettyFormatJson,
} from '../../utils/formatters';
import { getStepStatusBadgeClasses } from '../../utils/runnerHelpers';
import { type TranslationKey, useTranslation } from '../../i18n';

const STEP_STATUS_KEYS: Record<string, TranslationKey> = {
  passed: 'runner.filterPassed',
  failed: 'runner.filterFailed',
  skipped: 'runner.filterSkipped',
  canceled: 'runner.filterCanceled',
};

interface OutcomeDetailPanelProps {
  outcome: RunnerStepOutcomeDto;
  onClose: () => void;
}

export function OutcomeDetailPanel({ outcome, onClose }: OutcomeDetailPanelProps) {
  const { t } = useTranslation();
  const formattedSnippet = outcome.responseSnippet
    ? tryPrettyFormatJson(outcome.responseSnippet).formatted
    : null;

  return (
    <div className="max-h-72 shrink-0 overflow-y-auto border-t border-slate-800 bg-slate-900/90 p-3 text-xs">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[11px] text-slate-400">
              #{outcome.iterationIndex + 1}.{outcome.stepIndex + 1}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${getStepStatusBadgeClasses(outcome.status)}`}
            >
              {STEP_STATUS_KEYS[outcome.status]
                ? t(STEP_STATUS_KEYS[outcome.status])
                : outcome.status}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${getMethodBadgeClasses(outcome.method)}`}
            >
              {outcome.method}
            </span>
            <span className="font-semibold text-slate-100">{outcome.requestName}</span>
            {outcome.statusCode !== null && outcome.statusCode !== undefined && (
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getStatusBadgeClasses(outcome.statusCode)}`}
              >
                {outcome.statusCode} {outcome.reasonPhrase ?? ''}
              </span>
            )}
          </div>
          {outcome.resolvedUrl && (
            <div className="break-all font-mono text-[11px] text-slate-400">
              {outcome.resolvedUrl}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          aria-label={t('runner.closeDetailAria')}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mb-2.5 flex flex-wrap gap-3 font-mono text-[11px] text-slate-400">
        <span>
          {t('response.ttfb')} {formatDurationMs(outcome.timeToFirstByteMs)}
        </span>
        <span>
          {t('response.total')} {formatDurationMs(outcome.totalDurationMs)}
        </span>
        <span>
          {t('response.size')} {formatBytes(outcome.bodySizeBytes)}
        </span>
      </div>

      {outcome.errorMessage && (
        <div className="mb-2.5 rounded border border-rose-500/40 bg-rose-950/30 px-2.5 py-1.5 text-[11px] text-rose-200">
          {outcome.failureKind && (
            <span className="mr-1.5 font-semibold text-rose-300">[{outcome.failureKind}]</span>
          )}
          {outcome.errorMessage}
        </div>
      )}

      {outcome.unresolvedVariables.length > 0 && (
        <div className="mb-2.5 flex flex-wrap items-center gap-1 text-[11px]">
          <span className="text-amber-300">{t('runner.unresolvedLabel')}</span>
          {outcome.unresolvedVariables.map((v) => (
            <span
              key={v}
              className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-200"
            >
              {`{{${v}}}`}
            </span>
          ))}
        </div>
      )}

      {outcome.assertions.length > 0 && (
        <div className="mb-2.5">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {t('runner.assertionsHeader', {
              passed: outcome.assertions.filter((a) => a.passed).length,
              total: outcome.assertions.length,
            })}
          </div>
          <div className="space-y-1">
            {outcome.assertions.map((a, idx) => (
              <div
                key={idx}
                className="flex items-start gap-1.5 rounded border border-slate-800 bg-slate-950/70 px-2 py-1 text-[11px]"
              >
                {a.passed ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-slate-200">{a.label}</div>
                  {!a.passed && a.errorMessage && (
                    <div className="text-rose-300">{a.errorMessage}</div>
                  )}
                  {a.expected !== null && a.expected !== undefined && (
                    <div className="font-mono text-[10px] text-slate-500">
                      {t('runner.expectedActual', {
                        expected: a.expected,
                        actual: a.actual ?? 'null',
                      })}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {outcome.extractions.length > 0 && (
        <div className="mb-2.5">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {t('runner.extractionsHeader')}
          </div>
          <div className="space-y-1">
            {outcome.extractions.map((ex, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/70 px-2 py-1 font-mono text-[11px]"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  {ex.isSecret && <Lock className="h-3 w-3 shrink-0 text-amber-400" />}
                  <span className="text-blue-300">{ex.variableKey}</span>
                  <span className="truncate text-slate-500">({ex.jsonPath})</span>
                </div>
                {ex.succeeded ? (
                  <span className="truncate text-emerald-300">
                    {ex.isSecret ? '***' : (ex.valuePreview ?? '')}
                  </span>
                ) : (
                  <span className="truncate text-rose-300">
                    {ex.errorMessage ?? t('runner.extractionFailed')}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {formattedSnippet && (
        <div>
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {t('runner.responseSnippet')}
          </div>
          <pre className="max-h-36 overflow-auto rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px] text-slate-300">
            {formattedSnippet}
          </pre>
        </div>
      )}
    </div>
  );
}

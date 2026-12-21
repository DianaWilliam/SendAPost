import { Plus, Trash2 } from 'lucide-react';
import type { LoadThresholdMetric, LoadThresholdOperator } from '../../ipc/types';
import { useLoadTestStore } from '../../state/loadTestStore';
import {
  THRESHOLD_METRIC_OPTIONS,
  THRESHOLD_OPERATOR_OPTIONS,
} from '../../utils/loadProfileHelpers';

export function LoadThresholdsEditor() {
  const thresholds = useLoadTestStore((s) => s.thresholds);
  const stepsCount = useLoadTestStore((s) => s.steps.length);
  const status = useLoadTestStore((s) => s.status);
  const setThresholds = useLoadTestStore((s) => s.setThresholds);

  const disabled = status === 'starting' || status === 'running';

  const addThreshold = () => {
    setThresholds([
      ...thresholds,
      {
        id: `thr-${crypto.randomUUID()}`,
        metric: 'latencyP95Ms',
        operator: 'lessThan',
        threshold: 500,
        stepIndex: null,
      },
    ]);
  };

  const update = (index: number, patch: Partial<(typeof thresholds)[number]>) => {
    setThresholds(thresholds.map((t, i) => (i === index ? { ...t, ...patch } : t)));
  };

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Thresholds / SLOs ({thresholds.length})
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={addThreshold}
          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800 disabled:opacity-50"
        >
          <Plus className="h-3 w-3" />
          Add rule
        </button>
      </div>

      {thresholds.length === 0 ? (
        <div className="text-[11px] text-slate-500">
          Optional pass/fail criteria (e.g. p95 &lt; 500ms, error rate &lt; 1%).
        </div>
      ) : (
        <div className="space-y-1.5">
          {thresholds.map((rule, idx) => {
            const metricMeta =
              THRESHOLD_METRIC_OPTIONS.find((m) => m.value === rule.metric) ??
              THRESHOLD_METRIC_OPTIONS[0];
            return (
              <div
                key={rule.id}
                className="grid grid-cols-[1fr_54px_66px_auto] items-center gap-1 rounded border border-slate-800 bg-slate-950/60 p-1.5"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <select
                    aria-label={`Threshold ${idx + 1} metric`}
                    disabled={disabled}
                    value={rule.metric}
                    onChange={(e) => {
                      const nextMetric = e.target.value as LoadThresholdMetric;
                      const meta = THRESHOLD_METRIC_OPTIONS.find((m) => m.value === nextMetric);
                      update(idx, {
                        metric: nextMetric,
                        operator: meta?.defaultOperator ?? rule.operator,
                        threshold: meta?.defaultValue ?? rule.threshold,
                      });
                    }}
                    className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[11px] text-slate-200 focus:outline-none"
                  >
                    {THRESHOLD_METRIC_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label} ({m.unit})
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={`Threshold ${idx + 1} scope`}
                    disabled={disabled}
                    value={rule.stepIndex === null || rule.stepIndex === undefined ? '' : String(rule.stepIndex)}
                    onChange={(e) =>
                      update(idx, {
                        stepIndex: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                    className="rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-400 focus:outline-none"
                  >
                    <option value="">Global (all steps)</option>
                    {Array.from({ length: stepsCount }, (_, sIdx) => (
                      <option key={sIdx} value={String(sIdx)}>
                        Step #{sIdx + 1}
                      </option>
                    ))}
                  </select>
                </div>

                <select
                  aria-label={`Threshold ${idx + 1} operator`}
                  disabled={disabled}
                  value={rule.operator}
                  onChange={(e) => update(idx, { operator: e.target.value as LoadThresholdOperator })}
                  className="rounded border border-slate-700 bg-slate-950 px-1 py-1 font-mono text-[11px] text-slate-200 focus:outline-none"
                >
                  {THRESHOLD_OPERATOR_OPTIONS.map((op) => (
                    <option key={op.value} value={op.value}>
                      {op.symbol}
                    </option>
                  ))}
                </select>

                <input
                  type="number"
                  step="any"
                  disabled={disabled}
                  value={rule.threshold}
                  aria-label={`Threshold ${idx + 1} value`}
                  onChange={(e) => update(idx, { threshold: Number(e.target.value) })}
                  className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-[11px] text-slate-100 focus:border-blue-500 focus:outline-none"
                  title={metricMeta.unit}
                />

                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setThresholds(thresholds.filter((t) => t.id !== rule.id))}
                  className="rounded p-1 text-slate-500 hover:bg-rose-500/20 hover:text-rose-300"
                  aria-label={`Remove threshold ${idx + 1}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

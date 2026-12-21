import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Play,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useLoadTestStore } from '../../state/loadTestStore';
import {
  computeBaselineDelta,
  formatBytesPerSec,
  formatDurationCompact,
} from '../../utils/loadProfileHelpers';
import { getMethodBadgeClasses } from '../../utils/formatters';
import { LoadCharts } from './LoadCharts';

type DashboardTab = 'steps' | 'statusCodes' | 'thresholds' | 'errors' | 'history';

export function LoadSummaryDashboard() {
  const status = useLoadTestStore((s) => s.status);
  const elapsedSeconds = useLoadTestStore((s) => s.elapsedSeconds);
  const totalDurationSeconds = useLoadTestStore((s) => s.totalDurationSeconds);
  const activeVus = useLoadTestStore((s) => s.activeVus);
  const timeSeries = useLoadTestStore((s) => s.timeSeries);
  const liveSnapshot = useLoadTestStore((s) => s.liveSnapshot);
  const summary = useLoadTestStore((s) => s.summary);
  const runError = useLoadTestStore((s) => s.runError);
  const isExporting = useLoadTestStore((s) => s.isExporting);
  const history = useLoadTestStore((s) => s.history);
  const baselineHistoryId = useLoadTestStore((s) => s.baselineHistoryId);

  const startTest = useLoadTestStore((s) => s.startTest);
  const cancelTest = useLoadTestStore((s) => s.cancelTest);
  const exportReport = useLoadTestStore((s) => s.exportReport);
  const setBaselineHistoryId = useLoadTestStore((s) => s.setBaselineHistoryId);
  const deleteHistoryEntry = useLoadTestStore((s) => s.deleteHistoryEntry);
  const clearHistory = useLoadTestStore((s) => s.clearHistory);

  const [tab, setTab] = useState<DashboardTab>('steps');

  const isRunning = status === 'starting' || status === 'running';
  const metrics = summary ?? liveSnapshot;
  const baseline = useMemo(
    () => history.find((h) => h.id === baselineHistoryId) ?? null,
    [history, baselineHistoryId],
  );

  const currentRps =
    timeSeries.length > 0 ? timeSeries[timeSeries.length - 1].requestsPerSec : 0;
  const progressPct =
    totalDurationSeconds > 0
      ? Math.min(100, Math.round((elapsedSeconds / totalDurationSeconds) * 100))
      : 0;

  const statusCodeEntries = useMemo(() => {
    const raw = metrics?.statusCodes ?? {};
    return Object.entries(raw)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([code, count]) => ({ code, count }));
  }, [metrics?.statusCodes]);

  const totalStatusCount = statusCodeEntries.reduce((acc, item) => acc + item.count, 0);

  const allThresholdsPassed = summary?.allThresholdsPassed ?? (
    metrics && metrics.thresholds.length > 0
      ? metrics.thresholds.every((t) => t.passed)
      : null
  );

  const p95Delta =
    metrics && baseline
      ? computeBaselineDelta(metrics.p95Ms, baseline.p95Ms, true, 'ms')
      : null;
  const rpsDelta =
    metrics && baseline
      ? computeBaselineDelta(metrics.avgRps, baseline.avgRps, false, 'req/s')
      : null;
  const errorDelta =
    metrics && baseline
      ? computeBaselineDelta(metrics.errorRatePct, baseline.errorRatePct, true, '%')
      : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Control Header */}
      <div className="shrink-0 space-y-2 border-b border-slate-800 bg-slate-900/50 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {isRunning ? (
              <button
                type="button"
                onClick={() => void cancelTest()}
                className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop Test
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startTest()}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Start Load Test
              </button>
            )}

            <span className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[10px] uppercase text-slate-300">
              {status}
            </span>

            {allThresholdsPassed !== null && (
              <span
                className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-semibold uppercase ${
                  allThresholdsPassed
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                }`}
              >
                {allThresholdsPassed ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <XCircle className="h-3 w-3" />
                )}
                Thresholds {allThresholdsPassed ? 'Passed' : 'Failed'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {history.length > 0 && (
              <select
                aria-label="Compare with baseline"
                value={baselineHistoryId ?? ''}
                onChange={(e) => setBaselineHistoryId(e.target.value || null)}
                className="max-w-[200px] rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200 focus:outline-none"
              >
                <option value="">No Baseline Comparison</option>
                {history.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    vs {entry.scenarioName} ({entry.avgRps.toFixed(1)} rps)
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              disabled={!summary || isExporting}
              onClick={() => void exportReport('json')}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 disabled:opacity-40"
            >
              <Download className="h-3 w-3" />
              JSON
            </button>
            <button
              type="button"
              disabled={!summary || isExporting}
              onClick={() => void exportReport('csv')}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 disabled:opacity-40"
            >
              <Download className="h-3 w-3" />
              CSV
            </button>
          </div>
        </div>

        {(isRunning || totalDurationSeconds > 0) && (
          <div className="flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all ${
                  isRunning ? 'bg-blue-500' : status === 'completed' ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
                style={{ width: `${isRunning ? progressPct : summary ? 100 : 0}%` }}
              />
            </div>
            <span className="font-mono text-[10px] text-slate-400">
              {formatDurationCompact(elapsedSeconds)} / {formatDurationCompact(totalDurationSeconds)}
            </span>
          </div>
        )}

        {runError && (
          <div className="rounded border border-rose-500/30 bg-rose-950/30 px-2.5 py-1.5 text-xs text-rose-200">
            {runError}
          </div>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
        {/* KPI Cards */}
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
          <KpiCard
            label="Total Requests"
            value={metrics ? metrics.totalRequests.toLocaleString() : '0'}
            sub={
              metrics && metrics.droppedIterations > 0
                ? `${metrics.droppedIterations} dropped`
                : metrics
                  ? `${metrics.totalIterations} iterations`
                  : undefined
            }
          />
          <KpiCard
            label="RPS (Avg)"
            value={metrics ? metrics.avgRps.toFixed(1) : '0.0'}
            sub={`now ${currentRps.toFixed(1)} · peak ${metrics ? metrics.peakRps.toFixed(1) : '0.0'}`}
            delta={rpsDelta}
          />
          <KpiCard
            label="Latency p95"
            value={metrics ? `${metrics.p95Ms.toFixed(1)} ms` : '0 ms'}
            sub={metrics ? `p50 ${metrics.p50Ms.toFixed(0)} · p99 ${metrics.p99Ms.toFixed(0)}` : undefined}
            delta={p95Delta}
          />
          <KpiCard
            label="Error Rate"
            value={metrics ? `${metrics.errorRatePct.toFixed(2)}%` : '0.00%'}
            sub={metrics ? `${metrics.failedRequests} failed` : undefined}
            delta={errorDelta}
            tone={metrics && metrics.errorRatePct > 0 ? 'danger' : 'neutral'}
          />
          <KpiCard
            label="Active / Peak VUs"
            value={`${activeVus} / ${metrics?.peakVus ?? 0}`}
            sub={metrics ? `TTFB avg ${metrics.avgTtfbMs.toFixed(1)} ms` : undefined}
          />
          <KpiCard
            label="Throughput"
            value={metrics ? formatBytesPerSec(metrics.throughputBytesPerSec) : '0 B/s'}
            sub={metrics ? `${(metrics.totalBytesReceived / 1024).toFixed(1)} KB total` : undefined}
          />
        </div>

        {/* SVG Charts */}
        <LoadCharts points={timeSeries} />

        {/* Detail Tabs */}
        <div className="rounded-lg border border-slate-800 bg-slate-900/50">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-2">
            <div className="flex items-center gap-1 text-xs">
              {(
                [
                  ['steps', `Steps (${metrics?.steps.length ?? 0})`],
                  ['statusCodes', `Status Codes (${statusCodeEntries.length})`],
                  ['thresholds', `Thresholds (${metrics?.thresholds.length ?? 0})`],
                  ['errors', `Recent Errors (${metrics?.recentErrors.length ?? 0})`],
                  ['history', `History (${history.length})`],
                ] as Array<[DashboardTab, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`rounded px-2 py-1 font-medium transition-colors ${
                    tab === key
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === 'history' && history.length > 0 && (
              <button
                type="button"
                onClick={() => void clearHistory()}
                className="text-[11px] text-slate-400 hover:text-rose-300"
              >
                Clear history
              </button>
            )}
          </div>

          <div className="p-3">
            {tab === 'steps' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="pb-2 pr-3">Step</th>
                      <th className="pb-2 pr-3">Reqs</th>
                      <th className="pb-2 pr-3">Err %</th>
                      <th className="pb-2 pr-3">Avg</th>
                      <th className="pb-2 pr-3">p50</th>
                      <th className="pb-2 pr-3">p95</th>
                      <th className="pb-2">p99</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 font-mono text-[11px]">
                    {(metrics?.steps ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-4 text-center font-sans text-slate-500">
                          No step metrics recorded yet.
                        </td>
                      </tr>
                    ) : (
                      (metrics?.steps ?? []).map((step) => {
                        const baseStep = baseline?.steps.find((s) => s.stepIndex === step.stepIndex);
                        const stepDelta = baseStep
                          ? computeBaselineDelta(step.p95Ms, baseStep.p95Ms, true, 'ms')
                          : null;
                        return (
                          <tr key={step.stepIndex} className="text-slate-200">
                            <td className="py-1.5 pr-3 font-sans">
                              <span
                                className={`mr-1.5 rounded border px-1 py-0.2 font-mono text-[9px] font-semibold uppercase ${getMethodBadgeClasses(step.method)}`}
                              >
                                {step.method}
                              </span>
                              {step.requestName}
                            </td>
                            <td className="py-1.5 pr-3">{step.totalRequests}</td>
                            <td
                              className={`py-1.5 pr-3 ${step.errorRatePct > 0 ? 'text-rose-300' : 'text-emerald-300'}`}
                            >
                              {step.errorRatePct.toFixed(1)}%
                            </td>
                            <td className="py-1.5 pr-3">{step.avgMs.toFixed(1)} ms</td>
                            <td className="py-1.5 pr-3">{step.p50Ms.toFixed(1)} ms</td>
                            <td className="py-1.5 pr-3">
                              {step.p95Ms.toFixed(1)} ms
                              {stepDelta && (
                                <span
                                  className={`ml-1.5 text-[10px] ${
                                    stepDelta.sentiment === 'better'
                                      ? 'text-emerald-400'
                                      : stepDelta.sentiment === 'worse'
                                        ? 'text-rose-400'
                                        : 'text-slate-500'
                                  }`}
                                >
                                  {stepDelta.diff > 0 ? '+' : ''}
                                  {stepDelta.diff.toFixed(1)}
                                </span>
                              )}
                            </td>
                            <td className="py-1.5">{step.p99Ms.toFixed(1)} ms</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'statusCodes' && (
              <div className="space-y-2">
                {statusCodeEntries.length === 0 ? (
                  <div className="py-4 text-center text-xs text-slate-500">
                    No HTTP status codes recorded yet.
                  </div>
                ) : (
                  statusCodeEntries.map(({ code, count }) => {
                    const pct = totalStatusCount > 0 ? (count / totalStatusCount) * 100 : 0;
                    const num = Number(code);
                    const barColor =
                      num >= 500
                        ? 'bg-rose-500'
                        : num >= 400
                          ? 'bg-amber-500'
                          : num >= 300
                            ? 'bg-blue-500'
                            : 'bg-emerald-500';
                    return (
                      <div key={code} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between font-mono text-[11px]">
                          <span className="font-semibold text-slate-200">HTTP {code}</span>
                          <span className="text-slate-400">
                            {count} ({pct.toFixed(1)}%)
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded bg-slate-800">
                          <div className={`h-full ${barColor}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {tab === 'thresholds' && (
              <div className="space-y-1.5">
                {(metrics?.thresholds ?? []).length === 0 ? (
                  <div className="py-4 text-center text-xs text-slate-500">
                    No thresholds configured for this scenario.
                  </div>
                ) : (
                  (metrics?.thresholds ?? []).map((thr) => (
                    <div
                      key={thr.thresholdId}
                      className={`flex items-center justify-between rounded border px-3 py-2 text-xs ${
                        thr.passed
                          ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200'
                          : 'border-rose-500/30 bg-rose-950/20 text-rose-200'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {thr.passed ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        ) : (
                          <XCircle className="h-4 w-4 text-rose-400" />
                        )}
                        <span className="font-medium">{thr.label}</span>
                      </div>
                      <span className="font-mono text-[11px]">
                        actual: {thr.actualValue.toFixed(2)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === 'errors' && (
              <div className="max-h-56 space-y-1.5 overflow-y-auto">
                {(metrics?.recentErrors ?? []).length === 0 ? (
                  <div className="py-4 text-center text-xs text-slate-500">
                    No errors recorded.
                  </div>
                ) : (
                  (metrics?.recentErrors ?? []).map((err, idx) => (
                    <div
                      key={`${err.timestampUtc}-${idx}`}
                      className="rounded border border-rose-500/20 bg-rose-950/20 px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-rose-300">
                        <span>
                          [{err.failureKind}] {err.requestName}
                        </span>
                        <span className="text-slate-500">
                          {new Date(err.timestampUtc).toLocaleTimeString()}
                        </span>
                      </div>
                      <div className="mt-0.5 text-slate-200">{err.message}</div>
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === 'history' && (
              <div className="space-y-1.5">
                {history.length === 0 ? (
                  <div className="py-4 text-center text-xs text-slate-500">
                    Completed load tests are stored locally in <code>.senda.local/load-history.json</code>.
                  </div>
                ) : (
                  history.map((entry) => {
                    const isBaseline = baselineHistoryId === entry.id;
                    return (
                      <div
                        key={entry.id}
                        className={`flex flex-wrap items-center justify-between gap-2 rounded border px-3 py-2 text-xs ${
                          isBaseline
                            ? 'border-blue-500/40 bg-blue-950/20'
                            : 'border-slate-800 bg-slate-950/50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-slate-100">{entry.scenarioName}</span>
                            <span className="rounded border border-slate-700 px-1 py-0.2 font-mono text-[9px] text-slate-400">
                              {entry.profileSummary}
                            </span>
                            {isBaseline && (
                              <span className="rounded bg-blue-600/30 px-1.5 py-0.2 text-[9px] font-semibold text-blue-200">
                                Baseline
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                            {new Date(entry.startedAtUtc).toLocaleString()} · {entry.avgRps.toFixed(1)} rps · p95 {entry.p95Ms.toFixed(1)}ms · err {entry.errorRatePct.toFixed(2)}%
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setBaselineHistoryId(isBaseline ? null : entry.id)}
                            className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-800"
                          >
                            {isBaseline ? 'Clear baseline' : 'Set baseline'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteHistoryEntry(entry.id)}
                            className="rounded p-1 text-slate-500 hover:bg-rose-500/20 hover:text-rose-300"
                            aria-label="Delete history entry"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  delta,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  sub?: string;
  delta?: { formatted: string; sentiment: 'better' | 'worse' | 'neutral' } | null;
  tone?: 'neutral' | 'danger';
}) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2">
      <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
        {label}
      </div>
      <div
        className={`mt-0.5 font-mono text-base font-semibold ${
          tone === 'danger' ? 'text-rose-300' : 'text-slate-100'
        }`}
      >
        {value}
      </div>
      {delta && (
        <div
          className={`mt-0.5 font-mono text-[10px] ${
            delta.sentiment === 'better'
              ? 'text-emerald-400'
              : delta.sentiment === 'worse'
                ? 'text-rose-400'
                : 'text-slate-400'
          }`}
        >
          {delta.formatted}
        </div>
      )}
      {!delta && sub && <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">{sub}</div>}
    </div>
  );
}

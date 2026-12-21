import { useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  MinusCircle,
  Search,
  XCircle,
} from 'lucide-react';
import { useRunnerStore } from '../../state/runnerStore';
import {
  formatDurationMs,
  getMethodBadgeClasses,
  getStatusBadgeClasses,
} from '../../utils/formatters';
import {
  filterRunnerOutcomes,
  getOutcomeKey,
  type RunnerOutcomeStatusFilter,
} from '../../utils/runnerHelpers';
import { OutcomeDetailPanel } from './OutcomeDetailPanel';

const ROW_HEIGHT = 36;

export function RunnerOutcomesList() {
  const outcomes = useRunnerStore((s) => s.outcomes);
  const outcomesTruncated = useRunnerStore((s) => s.outcomesTruncated);
  const selectedOutcomeKey = useRunnerStore((s) => s.selectedOutcomeKey);
  const statusFilter = useRunnerStore((s) => s.statusFilter);
  const searchText = useRunnerStore((s) => s.searchText);

  const selectOutcome = useRunnerStore((s) => s.selectOutcome);
  const setStatusFilter = useRunnerStore((s) => s.setStatusFilter);
  const setSearchText = useRunnerStore((s) => s.setSearchText);

  const scrollParentRef = useRef<HTMLDivElement | null>(null);

  const counts = useMemo(() => {
    const res = { all: outcomes.length, passed: 0, failed: 0, skipped: 0, canceled: 0 };
    for (const o of outcomes) {
      if (o.status === 'passed') {
        res.passed++;
      } else if (o.status === 'failed') {
        res.failed++;
      } else if (o.status === 'skipped') {
        res.skipped++;
      } else if (o.status === 'canceled') {
        res.canceled++;
      }
    }
    return res;
  }, [outcomes]);

  const filteredOutcomes = useMemo(
    () => filterRunnerOutcomes(outcomes, statusFilter, searchText),
    [outcomes, statusFilter, searchText],
  );

  const selectedOutcome = useMemo(() => {
    if (!selectedOutcomeKey) {
      return null;
    }
    return outcomes.find((o) => getOutcomeKey(o) === selectedOutcomeKey) ?? null;
  }, [outcomes, selectedOutcomeKey]);

  const rowVirtualizer = useVirtualizer({
    count: filteredOutcomes.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  const filters: Array<{ id: RunnerOutcomeStatusFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'passed', label: 'Passed', count: counts.passed },
    { id: 'failed', label: 'Failed', count: counts.failed },
    { id: 'skipped', label: 'Skipped', count: counts.skipped },
    { id: 'canceled', label: 'Canceled', count: counts.canceled },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/60 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                statusFilter === f.id
                  ? 'border-blue-500/40 bg-blue-500/15 text-blue-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              {f.label} ({f.count})
            </button>
          ))}
        </div>

        <div className="relative min-w-[200px] flex-1 max-w-xs">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            aria-label="Filter outcomes"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filter request, URL, error, #iter..."
            className="w-full rounded border border-slate-800 bg-slate-900 py-1 pl-7 pr-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>
      </div>

      {outcomesTruncated && (
        <div className="flex shrink-0 items-center gap-1.5 border-b border-amber-500/30 bg-amber-950/30 px-3 py-1.5 text-[11px] text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          Result list reached the 10,000-step UI limit; summary counters remain exact.
        </div>
      )}

      <div ref={scrollParentRef} className="min-h-0 flex-1 overflow-auto bg-slate-950">
        {filteredOutcomes.length === 0 ? (
          <div className="flex h-full items-center justify-center px-4 text-center text-xs text-slate-500">
            {outcomes.length === 0
              ? 'Run a collection to stream step outcomes in real time.'
              : 'No outcomes match the current filters.'}
          </div>
        ) : (
          <div
            className="relative w-full"
            style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const outcome = filteredOutcomes[virtualRow.index];
              const key = getOutcomeKey(outcome);
              const isSelected = key === selectedOutcomeKey;
              const passedAsserts = outcome.assertions.filter((a) => a.passed).length;

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => selectOutcome(isSelected ? null : key)}
                  style={{
                    height: `${ROW_HEIGHT}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  className={`absolute left-0 right-0 flex items-center gap-2 border-b border-slate-800/70 px-3 text-left text-xs transition-colors ${
                    isSelected
                      ? 'bg-blue-500/15 text-slate-100'
                      : 'hover:bg-slate-900/80 text-slate-300'
                  }`}
                >
                  <span className="w-14 shrink-0 font-mono text-[10px] text-slate-500">
                    #{outcome.iterationIndex + 1}.{outcome.stepIndex + 1}
                  </span>

                  {renderStatusIcon(outcome.status)}

                  <span
                    className={`w-12 shrink-0 rounded border px-1 py-0.5 text-center font-mono text-[9px] font-semibold uppercase ${getMethodBadgeClasses(outcome.method)}`}
                  >
                    {outcome.method}
                  </span>

                  <span className="w-36 shrink-0 truncate font-medium text-slate-200">
                    {outcome.requestName}
                  </span>

                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-500">
                    {outcome.errorMessage ?? outcome.resolvedUrl ?? ''}
                  </span>

                  {outcome.statusCode !== null && outcome.statusCode !== undefined && (
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getStatusBadgeClasses(outcome.statusCode)}`}
                    >
                      {outcome.statusCode}
                    </span>
                  )}

                  {outcome.assertions.length > 0 && (
                    <span
                      className={`w-10 shrink-0 text-right font-mono text-[10px] ${
                        passedAsserts === outcome.assertions.length
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {passedAsserts}/{outcome.assertions.length}
                    </span>
                  )}

                  <span className="w-16 shrink-0 text-right font-mono text-[10px] text-slate-400">
                    {formatDurationMs(outcome.totalDurationMs)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {selectedOutcome && (
        <OutcomeDetailPanel
          outcome={selectedOutcome}
          onClose={() => selectOutcome(null)}
        />
      )}
    </div>
  );
}

function renderStatusIcon(status: string) {
  switch (status) {
    case 'passed':
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
    case 'failed':
      return <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />;
    case 'skipped':
      return <MinusCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />;
    case 'canceled':
      return <Ban className="h-3.5 w-3.5 shrink-0 text-slate-400" />;
    default:
      return <MinusCircle className="h-3.5 w-3.5 shrink-0 text-slate-500" />;
  }
}

import { DataFilePanel } from './DataFilePanel';
import { RunnerOptionsBar } from './RunnerOptionsBar';
import { RunnerOutcomesList } from './RunnerOutcomesList';
import { RunnerStepList } from './RunnerStepList';
import { RunnerSummaryHeader } from './RunnerSummaryHeader';

export function RunnerView() {
  return (
    <div className="grid min-h-0 min-w-0 flex-1 grid-rows-2 overflow-hidden lg:grid-cols-[minmax(360px,430px)_1fr] lg:grid-rows-1">
      <div className="min-h-0 overflow-y-auto border-b border-slate-800 bg-slate-950 p-3 space-y-3 lg:border-b-0 lg:border-r">
        <RunnerStepList />
        <DataFilePanel />
        <RunnerOptionsBar />
      </div>

      <div className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-slate-950">
        <RunnerSummaryHeader />
        <RunnerOutcomesList />
      </div>
    </div>
  );
}

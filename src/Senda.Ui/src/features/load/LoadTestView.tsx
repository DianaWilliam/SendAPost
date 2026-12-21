import { LoadProfileEditor } from './LoadProfileEditor';
import { LoadScenarioBar } from './LoadScenarioBar';
import { LoadStepList } from './LoadStepList';
import { LoadSummaryDashboard } from './LoadSummaryDashboard';
import { LoadThresholdsEditor } from './LoadThresholdsEditor';

export function LoadTestView() {
  return (
    <div className="grid min-h-0 min-w-0 flex-1 grid-rows-2 overflow-hidden lg:grid-cols-[minmax(360px,430px)_1fr] lg:grid-rows-1">
      <div className="min-h-0 space-y-3 overflow-y-auto border-b border-slate-800 bg-slate-950 p-3 lg:border-b-0 lg:border-r">
        <LoadScenarioBar />
        <LoadProfileEditor />
        <LoadStepList />
        <LoadThresholdsEditor />
      </div>

      <div className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-slate-950">
        <LoadSummaryDashboard />
      </div>
    </div>
  );
}

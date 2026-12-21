import { useEffect } from 'react';
import { Loader2, X } from 'lucide-react';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { RequestPane } from '../request/RequestPane';
import { ResponsePane } from '../response/ResponsePane';
import { RunnerView } from '../runner/RunnerView';
import { CollectionTree } from '../sidebar/CollectionTree';
import { EnvironmentsModal } from '../variables/EnvironmentsModal';
import { VariablesDrawer } from '../variables/VariablesDrawer';
import { EmptyWorkspaceView } from './EmptyWorkspaceView';
import { ToastContainer } from './ToastContainer';
import { TopBar } from './TopBar';

export function AppShell() {
  const isBootstrapping = useWorkspaceStore((s) => s.isBootstrapping);
  const workspace = useWorkspaceStore((s) => s.workspace);
  const bootstrap = useWorkspaceStore((s) => s.bootstrap);

  const showDiagnostics = useUiStore((s) => s.showDiagnostics);
  const setShowDiagnostics = useUiStore((s) => s.setShowDiagnostics);
  const activeView = useUiStore((s) => s.activeView);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const diagnostics = workspace?.diagnostics ?? [];

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <TopBar />

      {showDiagnostics && diagnostics.length > 0 && (
        <div className="border-b border-amber-500/30 bg-amber-950/30 px-4 py-2.5 text-xs">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-semibold text-amber-200">
              Workspace Diagnostics ({diagnostics.length})
            </span>
            <button
              type="button"
              onClick={() => setShowDiagnostics(false)}
              className="rounded p-0.5 text-amber-300 hover:bg-amber-500/20"
              aria-label="Close diagnostics"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="max-h-28 space-y-1 overflow-auto font-mono text-[11px] text-amber-100/90">
            {diagnostics.map((diag, index) => (
              <div key={`${diag.relativePath}-${index}`}>
                <span className="text-amber-300">[{diag.kind}]</span> {diag.relativePath}:{' '}
                {diag.message}
              </div>
            ))}
          </div>
        </div>
      )}

      {isBootstrapping ? (
        <main className="flex flex-1 items-center justify-center gap-2 text-sm text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin text-blue-400" />
          Loading Senda...
        </main>
      ) : workspace ? (
        <main className="flex min-h-0 flex-1 overflow-hidden">
          <CollectionTree />
          {activeView === 'runner' ? (
            <RunnerView />
          ) : (
            <div className="grid min-h-0 min-w-0 flex-1 grid-rows-2 lg:grid-cols-2 lg:grid-rows-1">
              <RequestPane />
              <ResponsePane />
            </div>
          )}
        </main>
      ) : (
        <EmptyWorkspaceView />
      )}

      <EnvironmentsModal />
      <VariablesDrawer />
      <ToastContainer />
    </div>
  );
}

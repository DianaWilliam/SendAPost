import { useEffect, useRef } from 'react';
import { Loader2, X } from 'lucide-react';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { LoadTestView } from '../load/LoadTestView';
import { ExportCurlModal } from '../request/ExportCurlModal';
import { ImportCurlModal } from '../request/ImportCurlModal';
import { RequestPane } from '../request/RequestPane';
import { SaveRequestModal } from '../request/SaveRequestModal';
import { ResponsePane } from '../response/ResponsePane';
import { RunnerView } from '../runner/RunnerView';
import { CollectionTree } from '../sidebar/CollectionTree';
import { MoveRequestModal } from '../sidebar/MoveRequestModal';
import { TerminalPanel } from '../terminal/TerminalPanel';
import { EnvironmentsModal } from '../variables/EnvironmentsModal';
import { VariablesDrawer } from '../variables/VariablesDrawer';
import { CommandPaletteModal } from './CommandPaletteModal';
import { ConfirmWorkspaceActionModal } from './ConfirmWorkspaceActionModal';
import { CreateWorkspaceModal } from './CreateWorkspaceModal';
import { EmptyWorkspaceView } from './EmptyWorkspaceView';
import { RequestTabBar } from './RequestTabBar';
import { ShortcutsModal } from './ShortcutsModal';
import { SplitResizer } from './SplitResizer';
import { ToastContainer } from './ToastContainer';
import { TopBar } from './TopBar';
import { useGlobalShortcuts } from './useGlobalShortcuts';

export function AppShell() {
  useGlobalShortcuts();

  const isBootstrapping = useWorkspaceStore((s) => s.isBootstrapping);
  const workspace = useWorkspaceStore((s) => s.workspace);
  const bootstrap = useWorkspaceStore((s) => s.bootstrap);

  const showDiagnostics = useUiStore((s) => s.showDiagnostics);
  const setShowDiagnostics = useUiStore((s) => s.setShowDiagnostics);
  const activeView = useUiStore((s) => s.activeView);
  const sidebarWidth = useUiStore((s) => s.sidebarWidth);
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const splitRatio = useUiStore((s) => s.splitRatio);
  const splitOrientation = useUiStore((s) => s.splitOrientation);
  const terminalOpen = useUiStore((s) => s.terminalOpen);
  const terminalHeight = useUiStore((s) => s.terminalHeight);
  const setSidebarWidth = useUiStore((s) => s.setSidebarWidth);
  const setSplitRatio = useUiStore((s) => s.setSplitRatio);
  const resetSplitRatio = useUiStore((s) => s.resetSplitRatio);
  const setTerminalHeight = useUiStore((s) => s.setTerminalHeight);

  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const mainColumnRef = useRef<HTMLDivElement | null>(null);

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
          Loading SendAPost...
        </main>
      ) : workspace ? (
        <main className="flex min-h-0 flex-1 overflow-hidden">
          {!sidebarCollapsed && (
            <>
              <div style={{ width: `${sidebarWidth}px` }} className="h-full shrink-0 overflow-hidden">
                <CollectionTree />
              </div>
              <SplitResizer
                orientation="vertical-bar"
                ariaLabel="Resize collections sidebar"
                onDrag={(clientX) => setSidebarWidth(clientX)}
                onStep={(delta) => setSidebarWidth(sidebarWidth + delta * 16)}
              />
            </>
          )}
          <div ref={mainColumnRef} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
              {activeView === 'runner' ? (
                <RunnerView />
              ) : activeView === 'load' ? (
                <LoadTestView />
              ) : (
                <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                  <RequestTabBar />
                  <div
                    ref={splitContainerRef}
                    className={`flex min-h-0 min-w-0 flex-1 overflow-hidden ${
                      splitOrientation === 'vertical' ? 'flex-col' : 'flex-row'
                    }`}
                  >
                    <div
                      style={{ flexBasis: `${splitRatio * 100}%` }}
                      className="min-h-0 min-w-0 shrink-0 overflow-hidden"
                    >
                      <RequestPane />
                    </div>
                    <SplitResizer
                      orientation={splitOrientation === 'vertical' ? 'horizontal-bar' : 'vertical-bar'}
                      ariaLabel="Resize request and response panes"
                      onDrag={(clientX, clientY) => {
                        const rect = splitContainerRef.current?.getBoundingClientRect();
                        if (!rect) {
                          return;
                        }
                        const nextRatio =
                          splitOrientation === 'vertical'
                            ? (clientY - rect.top) / rect.height
                            : (clientX - rect.left) / rect.width;
                        setSplitRatio(nextRatio);
                      }}
                      onDoubleClick={resetSplitRatio}
                      onStep={(delta) => setSplitRatio(splitRatio + delta * 0.05)}
                    />
                    <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
                      <ResponsePane />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {terminalOpen && (
              <>
                <SplitResizer
                  orientation="horizontal-bar"
                  ariaLabel="Resize terminal panel"
                  onDrag={(_clientX, clientY) => {
                    const rect = mainColumnRef.current?.getBoundingClientRect();
                    if (!rect) {
                      return;
                    }
                    setTerminalHeight(rect.bottom - clientY);
                  }}
                  onStep={(delta) => setTerminalHeight(terminalHeight - delta * 24)}
                />
                <div
                  style={{ height: `${terminalHeight}px` }}
                  className="shrink-0 overflow-hidden"
                >
                  <TerminalPanel />
                </div>
              </>
            )}
          </div>
        </main>
      ) : (
        <EmptyWorkspaceView />
      )}

      <CommandPaletteModal />
      <ShortcutsModal />
      <CreateWorkspaceModal />
      <MoveRequestModal />
      <SaveRequestModal />
      <ImportCurlModal />
      <ExportCurlModal />
      <ConfirmWorkspaceActionModal />
      <EnvironmentsModal />
      <VariablesDrawer />
      <ToastContainer />
    </div>
  );
}

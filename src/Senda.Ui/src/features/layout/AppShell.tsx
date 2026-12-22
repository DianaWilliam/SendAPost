import { lazy, Suspense, useEffect, useRef } from 'react';
import { Loader2, X } from 'lucide-react';
import { VariableHoverPopover } from '../../editor/VariableHoverPopover';
import { useTranslation } from '../../i18n';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { RequestPane } from '../request/RequestPane';
import { ResponsePane } from '../response/ResponsePane';
import { CollectionTree } from '../sidebar/CollectionTree';
import { CommandPaletteModal } from './CommandPaletteModal';
import { ConfirmWorkspaceActionModal } from './ConfirmWorkspaceActionModal';
import { EmptyWorkspaceView } from './EmptyWorkspaceView';
import { ErrorBoundary } from './ErrorBoundary';
import { RequestTabBar } from './RequestTabBar';
import { SplitResizer } from './SplitResizer';
import { StatusBar } from './StatusBar';
import { ToastContainer } from './ToastContainer';
import { TopBar } from './TopBar';
import { useGlobalShortcuts } from './useGlobalShortcuts';

const RunnerView = lazy(() =>
  import('../runner/RunnerView').then((m) => ({ default: m.RunnerView })),
);
const LoadTestView = lazy(() =>
  import('../load/LoadTestView').then((m) => ({ default: m.LoadTestView })),
);
const TerminalPanel = lazy(() =>
  import('../terminal/TerminalPanel').then((m) => ({ default: m.TerminalPanel })),
);
const SettingsModal = lazy(() =>
  import('../settings/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const EnvironmentsModal = lazy(() =>
  import('../variables/EnvironmentsModal').then((m) => ({ default: m.EnvironmentsModal })),
);
const VariablesDrawer = lazy(() =>
  import('../variables/VariablesDrawer').then((m) => ({ default: m.VariablesDrawer })),
);
const ImportCurlModal = lazy(() =>
  import('../request/ImportCurlModal').then((m) => ({ default: m.ImportCurlModal })),
);
const ImportCollectionModal = lazy(() =>
  import('../request/ImportCollectionModal').then((m) => ({ default: m.ImportCollectionModal })),
);
const ExportCurlModal = lazy(() =>
  import('../request/ExportCurlModal').then((m) => ({ default: m.ExportCurlModal })),
);
const HistoryPanel = lazy(() =>
  import('../history/HistoryPanel').then((m) => ({ default: m.HistoryPanel })),
);
const SaveRequestModal = lazy(() =>
  import('../request/SaveRequestModal').then((m) => ({ default: m.SaveRequestModal })),
);
const MoveRequestModal = lazy(() =>
  import('../sidebar/MoveRequestModal').then((m) => ({ default: m.MoveRequestModal })),
);
const CreateWorkspaceModal = lazy(() =>
  import('./CreateWorkspaceModal').then((m) => ({ default: m.CreateWorkspaceModal })),
);
const ShortcutsModal = lazy(() =>
  import('./ShortcutsModal').then((m) => ({ default: m.ShortcutsModal })),
);

function ViewFallback() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-1 items-center justify-center gap-2 text-xs text-slate-400">
      <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
      {t('common.loadingView')}
    </div>
  );
}

export function AppShell() {
  useGlobalShortcuts();
  const { t } = useTranslation();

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
  const showSettingsModal = useUiStore((s) => s.showSettingsModal);
  const showShortcutsModal = useUiStore((s) => s.showShortcutsModal);
  const showCreateWorkspaceModal = useUiStore((s) => s.showCreateWorkspaceModal);
  const showImportCurlModal = useUiStore((s) => s.showImportCurlModal);
  const showImportCollectionModal = useUiStore((s) => s.showImportCollectionModal);
  const setShowImportCollectionModal = useUiStore((s) => s.setShowImportCollectionModal);
  const showExportCurlModal = useUiStore((s) => s.showExportCurlModal);
  const showHistoryPanel = useUiStore((s) => s.showHistoryPanel);
  const setShowHistoryPanel = useUiStore((s) => s.setShowHistoryPanel);
  const saveRequestModalTarget = useUiStore((s) => s.saveRequestModalTarget);
  const moveRequestModalPath = useUiStore((s) => s.moveRequestModalPath);
  const environmentsModalTab = useUiStore((s) => s.environmentsModalTab);
  const showVariablesDrawer = useUiStore((s) => s.showVariablesDrawer);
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
              {t('nav.diagnosticsTitle', { count: diagnostics.length })}
            </span>
            <button
              type="button"
              onClick={() => setShowDiagnostics(false)}
              className="rounded p-0.5 text-amber-300 hover:bg-amber-500/20"
              aria-label={t('nav.closeDiagnosticsAria')}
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
          {t('common.loadingApp')}
        </main>
      ) : workspace ? (
        <main className="flex min-h-0 flex-1 overflow-hidden">
          {!sidebarCollapsed && (
            <>
              <div
                style={{ width: `${sidebarWidth}px` }}
                className="h-full shrink-0 overflow-hidden"
              >
                <CollectionTree />
              </div>
              <SplitResizer
                orientation="vertical-bar"
                ariaLabel={t('nav.resizeSidebarAria')}
                onDrag={(clientX) => setSidebarWidth(clientX)}
                onStep={(delta) => setSidebarWidth(sidebarWidth + delta * 16)}
              />
            </>
          )}
          <div ref={mainColumnRef} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
              {activeView === 'runner' ? (
                <ErrorBoundary scope={t('modals.errorScopeRunner')}>
                  <Suspense fallback={<ViewFallback />}>
                    <RunnerView />
                  </Suspense>
                </ErrorBoundary>
              ) : activeView === 'load' ? (
                <ErrorBoundary scope={t('modals.errorScopeLoadTest')}>
                  <Suspense fallback={<ViewFallback />}>
                    <LoadTestView />
                  </Suspense>
                </ErrorBoundary>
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
                      <ErrorBoundary scope={t('modals.errorScopeRequestEditor')}>
                        <RequestPane />
                      </ErrorBoundary>
                    </div>
                    <SplitResizer
                      orientation={
                        splitOrientation === 'vertical' ? 'horizontal-bar' : 'vertical-bar'
                      }
                      ariaLabel={t('nav.resizePanesAria')}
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
                      <ErrorBoundary scope={t('modals.errorScopeResponseViewer')}>
                        <ResponsePane />
                      </ErrorBoundary>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {terminalOpen && (
              <>
                <SplitResizer
                  orientation="horizontal-bar"
                  ariaLabel={t('nav.resizeTerminalAria')}
                  onDrag={(_clientX, clientY) => {
                    const rect = mainColumnRef.current?.getBoundingClientRect();
                    if (!rect) {
                      return;
                    }
                    setTerminalHeight(rect.bottom - clientY);
                  }}
                  onStep={(delta) => setTerminalHeight(terminalHeight - delta * 24)}
                />
                <div style={{ height: `${terminalHeight}px` }} className="shrink-0 overflow-hidden">
                  <ErrorBoundary scope={t('modals.errorScopeTerminal')}>
                    <Suspense fallback={<ViewFallback />}>
                      <TerminalPanel />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              </>
            )}
          </div>
        </main>
      ) : (
        <EmptyWorkspaceView />
      )}

      {workspace && <StatusBar />}

      <CommandPaletteModal />
      <ConfirmWorkspaceActionModal />
      <Suspense fallback={null}>
        {showSettingsModal && <SettingsModal />}
        {showShortcutsModal && <ShortcutsModal />}
        {showCreateWorkspaceModal && <CreateWorkspaceModal />}
        {moveRequestModalPath !== null && <MoveRequestModal />}
        {saveRequestModalTarget !== null && <SaveRequestModal />}
        {showImportCurlModal && <ImportCurlModal />}
        {showImportCollectionModal && (
          <ImportCollectionModal
            open={showImportCollectionModal}
            onClose={() => setShowImportCollectionModal(false)}
          />
        )}
        {showExportCurlModal && <ExportCurlModal />}
        {showHistoryPanel && (
          <HistoryPanel open={showHistoryPanel} onClose={() => setShowHistoryPanel(false)} />
        )}
        {environmentsModalTab !== null && <EnvironmentsModal />}
        {showVariablesDrawer && <VariablesDrawer />}
      </Suspense>
      <VariableHoverPopover />
      <ToastContainer />
    </div>
  );
}

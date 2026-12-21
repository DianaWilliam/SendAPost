import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Columns2,
  FolderOpen,
  Keyboard,
  Layers,
  PanelLeft,
  Play,
  Rows2,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useRunnerStore } from '../../state/runnerStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';

export function TopBar() {
  const bridgeMode = useWorkspaceStore((s) => s.bridgeMode);
  const workspace = useWorkspaceStore((s) => s.workspace);
  const inspectedVariables = useWorkspaceStore((s) => s.inspectedVariables);
  const pickDirectory = useWorkspaceStore((s) => s.pickDirectory);
  const openWorkspace = useWorkspaceStore((s) => s.openWorkspace);
  const closeWorkspace = useWorkspaceStore((s) => s.closeWorkspace);
  const setActiveEnvironment = useWorkspaceStore((s) => s.setActiveEnvironment);

  const showDiagnostics = useUiStore((s) => s.showDiagnostics);
  const setShowDiagnostics = useUiStore((s) => s.setShowDiagnostics);
  const showVariablesDrawer = useUiStore((s) => s.showVariablesDrawer);
  const setShowVariablesDrawer = useUiStore((s) => s.setShowVariablesDrawer);
  const openEnvironmentsModal = useUiStore((s) => s.openEnvironmentsModal);
  const activeView = useUiStore((s) => s.activeView);
  const setActiveView = useUiStore((s) => s.setActiveView);
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebarCollapsed = useUiStore((s) => s.toggleSidebarCollapsed);
  const splitOrientation = useUiStore((s) => s.splitOrientation);
  const toggleSplitOrientation = useUiStore((s) => s.toggleSplitOrientation);
  const openCommandPalette = useUiStore((s) => s.openCommandPalette);
  const setShowShortcutsModal = useUiStore((s) => s.setShowShortcutsModal);
  const isRunnerActive = useRunnerStore(
    (s) => s.status === 'running' || s.status === 'starting',
  );
  const dirtyDraftsById = useRequestEditorStore((s) => s.dirtyDraftsById);
  const dirtyCount = Object.keys(dirtyDraftsById).length;
  const [confirmingClose, setConfirmingClose] = useState(false);

  useEffect(() => {
    if (dirtyCount === 0 || !workspace) {
      setConfirmingClose(false);
    }
  }, [dirtyCount, workspace]);

  const handleOpenFolder = async () => {
    const picked = await pickDirectory('Open Senda Workspace', workspace?.rootPath);
    if (picked) {
      await openWorkspace(picked);
    }
  };

  const diagnosticsCount = workspace?.diagnostics.length ?? 0;
  const variableCount = inspectedVariables?.variables.length ?? 0;

  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900/80 px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        {workspace && (
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            className={`rounded-md border p-1.5 transition-colors ${
              sidebarCollapsed
                ? 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700 hover:text-slate-100'
                : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
            }`}
            title="Toggle Sidebar (Ctrl+B)"
            aria-label="Toggle Sidebar"
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>
        )}
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-blue-600 text-xs font-bold text-white">
            S
          </div>
          <span className="text-sm font-semibold tracking-tight text-slate-100">Senda</span>
        </div>

        {workspace && (
          <>
            <span className="text-slate-700">/</span>
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-medium text-slate-200">
                {workspace.config.name}
              </span>
              <span
                className="hidden max-w-xs truncate rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-400 md:inline-block"
                title={workspace.rootPath}
              >
                {workspace.rootPath}
              </span>
            </div>
          </>
        )}
      </div>

      <div className="flex items-center gap-2">
        {workspace && (
          <>
            <button
              type="button"
              onClick={() => openCommandPalette('')}
              className="hidden items-center gap-1.5 rounded-md border border-slate-700/80 bg-slate-950 px-2 py-1 text-[11px] text-slate-400 hover:border-slate-600 hover:text-slate-200 sm:inline-flex"
              title="Open Command Palette (Ctrl+K)"
            >
              <Search className="h-3 w-3" />
              <span className="hidden xl:inline">Search...</span>
              <kbd className="rounded border border-slate-700 bg-slate-900 px-1 py-0.2 font-mono text-[9px] text-slate-400">
                Ctrl K
              </kbd>
            </button>

            <div className="flex items-center rounded-md border border-slate-700/80 bg-slate-950 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setActiveView('editor')}
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  activeView === 'editor'
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Editor
              </button>
              <button
                type="button"
                onClick={() => setActiveView('runner')}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors ${
                  activeView === 'runner'
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Open Collection Runner"
              >
                <Play className="h-3 w-3" />
                Runner
                {isRunnerActive && (
                  <span
                    className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400"
                    aria-label="Run in progress"
                  />
                )}
              </button>
            </div>

            <div className="flex items-center gap-1.5 rounded-md border border-slate-700/80 bg-slate-950 px-2 py-1">
              <Layers className="h-3.5 w-3.5 text-slate-400" />
              <select
                aria-label="Active Environment"
                value={workspace.activeEnvironmentId ?? ''}
                onChange={(e) => void setActiveEnvironment(e.target.value || null)}
                className="bg-transparent text-xs text-slate-200 focus:outline-none"
              >
                <option value="" className="bg-slate-900 text-slate-300">
                  No Environment
                </option>
                {workspace.environments.map((item) => (
                  <option
                    key={item.environment.id}
                    value={item.environment.id}
                    className="bg-slate-900 text-slate-100"
                  >
                    {item.environment.name}
                  </option>
                ))}
              </select>
            </div>

            {activeView === 'editor' && (
              <button
                type="button"
                onClick={toggleSplitOrientation}
                className="rounded-md border border-slate-800 bg-slate-950/70 p-1.5 text-slate-400 hover:border-slate-700 hover:text-slate-100"
                title={
                  splitOrientation === 'horizontal'
                    ? 'Switch to Stacked Layout (Ctrl+\\)'
                    : 'Switch to Side-by-Side Layout (Ctrl+\\)'
                }
                aria-label="Toggle Split Layout"
              >
                {splitOrientation === 'horizontal' ? (
                  <Rows2 className="h-3.5 w-3.5" />
                ) : (
                  <Columns2 className="h-3.5 w-3.5" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowVariablesDrawer(!showVariablesDrawer)}
              className={`hidden rounded-md border px-2 py-1 text-[11px] transition-colors sm:inline-flex ${
                showVariablesDrawer
                  ? 'border-blue-500/50 bg-blue-500/15 text-blue-200'
                  : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700 hover:text-slate-100'
              }`}
              title="Inspect active and runtime variables"
            >
              {variableCount} vars
            </button>

            {diagnosticsCount > 0 && (
              <button
                type="button"
                onClick={() => setShowDiagnostics(!showDiagnostics)}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                {diagnosticsCount} {diagnosticsCount === 1 ? 'diagnostic' : 'diagnostics'}
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleOpenFolder()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Open
            </button>

            {confirmingClose ? (
              <div className="flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px]">
                <span className="text-amber-200">{dirtyCount} unsaved</span>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingClose(false);
                    void closeWorkspace();
                  }}
                  className="rounded bg-rose-600 px-1.5 py-0.5 font-medium text-white hover:bg-rose-500"
                >
                  Discard &amp; Close
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingClose(false)}
                  className="rounded px-1.5 py-0.5 text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (dirtyCount > 0) {
                    setConfirmingClose(true);
                  } else {
                    void closeWorkspace();
                  }
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-slate-400 hover:border-slate-700 hover:text-slate-200"
                title="Close Workspace"
              >
                <X className="h-3.5 w-3.5" />
                Close
              </button>
            )}
          </>
        )}

        <button
          type="button"
          onClick={() => openEnvironmentsModal(workspace ? 'environments' : 'global')}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
          title="Manage environments, workspace, and global variables"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Variables
        </button>

        <button
          type="button"
          onClick={() => setShowShortcutsModal(true)}
          className="rounded-md border border-slate-800 bg-slate-950/70 p-1.5 text-slate-400 hover:border-slate-700 hover:text-slate-100"
          title="Keyboard Shortcuts (Ctrl+/)"
          aria-label="Keyboard Shortcuts"
        >
          <Keyboard className="h-3.5 w-3.5" />
        </button>

        <span
          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${
            bridgeMode === 'photino'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
          }`}
          title={bridgeMode === 'photino' ? 'Connected to native Photino IPC' : 'Running with in-memory browser mock'}
        >
          {bridgeMode === 'photino' ? 'Native' : 'Mock'}
        </span>
      </div>
    </header>
  );
}

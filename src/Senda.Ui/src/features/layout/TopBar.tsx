import {
  Activity,
  AlertTriangle,
  Columns2,
  Keyboard,
  Layers,
  PanelLeft,
  Play,
  Rows2,
  Search,
  Settings,
  SlidersHorizontal,
  Terminal,
} from 'lucide-react';
import { useLoadTestStore } from '../../state/loadTestStore';
import { useRunnerStore } from '../../state/runnerStore';
import { useTerminalStore } from '../../state/terminalStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';

export function TopBar() {
  const bridgeMode = useWorkspaceStore((s) => s.bridgeMode);
  const workspace = useWorkspaceStore((s) => s.workspace);
  const inspectedVariables = useWorkspaceStore((s) => s.inspectedVariables);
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
  const terminalOpen = useUiStore((s) => s.terminalOpen);
  const toggleTerminalOpen = useUiStore((s) => s.toggleTerminalOpen);
  const openCommandPalette = useUiStore((s) => s.openCommandPalette);
  const setShowShortcutsModal = useUiStore((s) => s.setShowShortcutsModal);
  const setShowSettingsModal = useUiStore((s) => s.setShowSettingsModal);
  const isRunnerActive = useRunnerStore(
    (s) => s.status === 'running' || s.status === 'starting',
  );
  const isLoadTestActive = useLoadTestStore(
    (s) => s.status === 'running' || s.status === 'starting',
  );
  const isTerminalRunning = useTerminalStore((s) => s.isRunning);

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
          <img
            src="/app-icon.svg"
            alt=""
            className="h-6 w-6 rounded-md"
          />
          <span className="text-sm font-semibold tracking-tight text-slate-100">SendAPost</span>
        </div>

        {workspace && (
          <>
            <span className="text-slate-700">/</span>
            <WorkspaceSwitcher />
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
              <button
                type="button"
                onClick={() => setActiveView('load')}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors ${
                  activeView === 'load'
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Open Load Test & Performance"
              >
                <Activity className="h-3 w-3" />
                Load Test
                {isLoadTestActive && (
                  <span
                    className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400"
                    aria-label="Load test in progress"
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
              onClick={toggleTerminalOpen}
              className={`relative rounded-md border p-1.5 transition-colors ${
                terminalOpen
                  ? 'border-blue-500/50 bg-blue-500/15 text-blue-200'
                  : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-100'
              }`}
              title="Toggle Terminal (Ctrl+`)"
              aria-label="Toggle Terminal"
            >
              <Terminal className="h-3.5 w-3.5" />
              {isTerminalRunning && (
                <span
                  className="absolute right-1 top-1 h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400"
                  aria-label="Command running"
                />
              )}
            </button>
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
          onClick={() => setShowSettingsModal(true)}
          className="rounded-md border border-slate-800 bg-slate-950/70 p-1.5 text-slate-400 hover:border-slate-700 hover:text-slate-100"
          title="Settings (Ctrl+,)"
          aria-label="Settings"
        >
          <Settings className="h-3.5 w-3.5" />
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

import {
  Activity,
  AlertTriangle,
  History,
  Keyboard,
  Layers,
  PanelLeft,
  Play,
  Search,
  Settings,
  SlidersHorizontal,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { useLoadTestStore } from '../../state/loadTestStore';
import { useRunnerStore } from '../../state/runnerStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';

export function TopBar() {
  const { t } = useTranslation();
  const workspace = useWorkspaceStore((s) => s.workspace);
  const setActiveEnvironment = useWorkspaceStore((s) => s.setActiveEnvironment);

  const showDiagnostics = useUiStore((s) => s.showDiagnostics);
  const setShowDiagnostics = useUiStore((s) => s.setShowDiagnostics);
  const openEnvironmentsModal = useUiStore((s) => s.openEnvironmentsModal);
  const activeView = useUiStore((s) => s.activeView);
  const setActiveView = useUiStore((s) => s.setActiveView);
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebarCollapsed = useUiStore((s) => s.toggleSidebarCollapsed);
  const openCommandPalette = useUiStore((s) => s.openCommandPalette);
  const setShowShortcutsModal = useUiStore((s) => s.setShowShortcutsModal);
  const setShowSettingsModal = useUiStore((s) => s.setShowSettingsModal);
  const setShowHistoryPanel = useUiStore((s) => s.setShowHistoryPanel);
  const isRunnerActive = useRunnerStore((s) => s.status === 'running' || s.status === 'starting');
  const isLoadTestActive = useLoadTestStore(
    (s) => s.status === 'running' || s.status === 'starting',
  );

  const diagnosticsCount = workspace?.diagnostics.length ?? 0;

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
            title={t('nav.toggleSidebarTitle')}
            aria-label={t('nav.toggleSidebar')}
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>
        )}
        <div className="flex items-center gap-2">
          <img src="/app-icon.svg" alt="" className="h-6 w-6 rounded-md" />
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
              title={t('nav.openCommandPaletteTitle')}
            >
              <Search className="h-3 w-3" />
              <span className="hidden xl:inline">{t('nav.searchPlaceholder')}</span>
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
                {t('nav.editor')}
              </button>
              <button
                type="button"
                onClick={() => setActiveView('runner')}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors ${
                  activeView === 'runner'
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title={t('nav.openRunnerTitle')}
              >
                <Play className="h-3 w-3" />
                {t('nav.runner')}
                {isRunnerActive && (
                  <span
                    className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400"
                    aria-label={t('nav.runInProgressAria')}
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
                title={t('nav.openLoadTestTitle')}
              >
                <Activity className="h-3 w-3" />
                {t('nav.loadTest')}
                {isLoadTestActive && (
                  <span
                    className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400"
                    aria-label={t('nav.loadTestInProgressAria')}
                  />
                )}
              </button>
            </div>

            <div className="flex items-center gap-1 rounded-md border border-slate-700/80 bg-slate-950 pl-2 pr-1 py-1">
              <Layers className="h-3.5 w-3.5 text-slate-400" />
              <select
                aria-label={t('nav.activeEnvironmentAria')}
                value={workspace.activeEnvironmentId ?? ''}
                onChange={(e) => void setActiveEnvironment(e.target.value || null)}
                className="bg-transparent text-xs text-slate-200 focus:outline-none"
              >
                <option value="" className="bg-slate-900 text-slate-300">
                  {t('nav.noEnvironment')}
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
              <button
                type="button"
                onClick={() => openEnvironmentsModal('environments')}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                title={t('nav.manageEnvsTitle')}
                aria-label={t('nav.manageEnvsAria')}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowHistoryPanel(true)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950/70 px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-700 hover:text-slate-100"
              title={t('nav.openHistoryTitle')}
              aria-label={t('nav.openHistoryAria')}
            >
              <History className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">{t('nav.history')}</span>
            </button>

            {diagnosticsCount > 0 && (
              <button
                type="button"
                onClick={() => setShowDiagnostics(!showDiagnostics)}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                {t(diagnosticsCount === 1 ? 'nav.diagnosticSingular' : 'nav.diagnosticPlural', {
                  count: diagnosticsCount,
                })}
              </button>
            )}
          </>
        )}

        <button
          type="button"
          onClick={() => setShowSettingsModal(true)}
          className="rounded-md border border-slate-800 bg-slate-950/70 p-1.5 text-slate-400 hover:border-slate-700 hover:text-slate-100"
          title={t('nav.settingsTitle')}
          aria-label={t('nav.settings')}
        >
          <Settings className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setShowShortcutsModal(true)}
          className="rounded-md border border-slate-800 bg-slate-950/70 p-1.5 text-slate-400 hover:border-slate-700 hover:text-slate-100"
          title={t('nav.shortcutsTitle')}
          aria-label={t('nav.shortcuts')}
        >
          <Keyboard className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}

import { Columns2, Rows2, Terminal } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { useTerminalStore } from '../../state/terminalStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';

export function StatusBar() {
  const { t } = useTranslation();
  const bridgeMode = useWorkspaceStore((s) => s.bridgeMode);
  const activeView = useUiStore((s) => s.activeView);
  const splitOrientation = useUiStore((s) => s.splitOrientation);
  const toggleSplitOrientation = useUiStore((s) => s.toggleSplitOrientation);
  const terminalOpen = useUiStore((s) => s.terminalOpen);
  const toggleTerminalOpen = useUiStore((s) => s.toggleTerminalOpen);
  const isTerminalRunning = useTerminalStore((s) => s.isRunning);

  return (
    <footer className="flex h-7 shrink-0 items-center justify-between border-t border-slate-800 bg-slate-900/80 px-2.5 text-[11px] text-slate-400">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={toggleTerminalOpen}
          className={`relative inline-flex h-5 items-center gap-1.5 rounded px-2 text-[11px] font-medium transition-colors ${
            terminalOpen
              ? 'bg-blue-500/15 text-blue-300'
              : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
          }`}
          title={t('nav.toggleTerminalTitle')}
          aria-label={t('nav.toggleTerminalAria')}
        >
          <Terminal className="h-3 w-3" />
          <span>{t('nav.terminal')}</span>
          {isTerminalRunning && (
            <span
              className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400"
              aria-label={t('nav.commandRunningAria')}
            />
          )}
        </button>
      </div>

      <div className="flex items-center gap-2">
        {bridgeMode !== 'photino' && (
          <span
            className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.2 text-[10px] font-medium uppercase tracking-wider text-amber-300"
            title={t('common.mockBadgeTitle')}
          >
            {t('common.mockBadge')}
          </span>
        )}

        {activeView === 'editor' && (
          <button
            type="button"
            onClick={toggleSplitOrientation}
            className="inline-flex h-5 items-center gap-1.5 rounded px-2 text-[11px] font-medium text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
            title={
              splitOrientation === 'horizontal'
                ? t('nav.switchToStackedTitle')
                : t('nav.switchToHorizontalTitle')
            }
            aria-label={t('nav.toggleSplitAria')}
          >
            {splitOrientation === 'horizontal' ? (
              <Rows2 className="h-3 w-3" />
            ) : (
              <Columns2 className="h-3 w-3" />
            )}
            <span>
              {splitOrientation === 'horizontal' ? t('nav.splitHorizontal') : t('nav.splitStacked')}
            </span>
          </button>
        )}
      </div>
    </footer>
  );
}

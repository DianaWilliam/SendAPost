import { useEffect, useRef, useState } from 'react';
import {
  CornerDownLeft,
  GitBranch,
  RefreshCw,
  Square,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import { useTerminalStore } from '../../state/terminalStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { useTranslation } from '../../i18n';

const GIT_QUICK_ACTIONS: Array<{ label: string; command: string }> = [
  { label: 'status', command: 'git status' },
  { label: 'diff', command: 'git diff' },
  { label: 'pull', command: 'git pull' },
  { label: 'push', command: 'git push' },
  { label: 'log', command: 'git log -n 10 --oneline' },
];

export function TerminalPanel() {
  const { t } = useTranslation();
  const workspace = useWorkspaceStore((s) => s.workspace);
  const setTerminalOpen = useUiStore((s) => s.setTerminalOpen);

  const lines = useTerminalStore((s) => s.lines);
  const isRunning = useTerminalStore((s) => s.isRunning);
  const activeShell = useTerminalStore((s) => s.activeShell);
  const commandHistory = useTerminalStore((s) => s.commandHistory);
  const gitStatus = useTerminalStore((s) => s.gitStatus);
  const isRefreshingGit = useTerminalStore((s) => s.isRefreshingGit);
  const executeCommand = useTerminalStore((s) => s.executeCommand);
  const cancelCommand = useTerminalStore((s) => s.cancelCommand);
  const clearOutput = useTerminalStore((s) => s.clearOutput);
  const refreshGitStatus = useTerminalStore((s) => s.refreshGitStatus);

  const [inputValue, setInputValue] = useState('');
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [autoScroll, setAutoScroll] = useState(true);
  const outputRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (autoScroll && outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [lines, autoScroll]);

  const handleScroll = () => {
    const el = outputRef.current;
    if (!el) {
      return;
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setAutoScroll(distanceFromBottom < 32);
  };

  const runInput = () => {
    const cmd = inputValue.trim();
    if (!cmd || isRunning) {
      return;
    }
    setInputValue('');
    setHistoryIndex(-1);
    setAutoScroll(true);
    void executeCommand(cmd);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      runInput();
      return;
    }

    if (event.key === 'ArrowUp') {
      if (commandHistory.length === 0) {
        return;
      }
      event.preventDefault();
      const nextIndex = Math.min(commandHistory.length - 1, historyIndex + 1);
      setHistoryIndex(nextIndex);
      setInputValue(commandHistory[nextIndex] ?? '');
      return;
    }

    if (event.key === 'ArrowDown') {
      if (historyIndex <= -1) {
        return;
      }
      event.preventDefault();
      const nextIndex = historyIndex - 1;
      setHistoryIndex(nextIndex);
      setInputValue(nextIndex === -1 ? '' : (commandHistory[nextIndex] ?? ''));
      return;
    }

    if (
      (event.ctrlKey || event.metaKey) &&
      event.key.toLowerCase() === 'c' &&
      !inputValue &&
      isRunning
    ) {
      event.preventDefault();
      void cancelCommand();
    }
  };

  if (!workspace) {
    return null;
  }

  return (
    <section
      aria-label={t('terminal.aria')}
      className="flex h-full min-h-0 w-full flex-col border-t border-slate-800 bg-slate-950"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-3 py-1.5 text-[11px]">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-slate-200">
            <TerminalIcon className="h-3.5 w-3.5 text-blue-400" />
            <span>{t('terminal.title')}</span>
            {activeShell && (
              <span className="rounded bg-slate-800 px-1.5 py-0.2 font-mono text-[10px] font-normal text-slate-400">
                {activeShell}
              </span>
            )}
          </div>

          <span
            className="hidden max-w-[220px] truncate rounded bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 md:inline-block"
            title={workspace.rootPath}
          >
            {workspace.rootPath}
          </span>

          {gitStatus?.isGitRepository && (
            <>
              <div
                className="inline-flex items-center gap-1.5 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300"
                title={
                  gitStatus.isDetached
                    ? t('terminal.detachedHead')
                    : t('terminal.branchTitle', { branch: gitStatus.branch ?? '' })
                }
              >
                <GitBranch className="h-3 w-3" />
                <span>{gitStatus.branch ?? 'HEAD'}</span>
                {(gitStatus.ahead > 0 || gitStatus.behind > 0) && (
                  <span className="text-slate-300">
                    {gitStatus.ahead > 0 ? `↑${gitStatus.ahead}` : ''}
                    {gitStatus.ahead > 0 && gitStatus.behind > 0 ? ' ' : ''}
                    {gitStatus.behind > 0 ? `↓${gitStatus.behind}` : ''}
                  </span>
                )}
                {gitStatus.stagedCount > 0 && (
                  <span className="text-emerald-200" title={t('terminal.stagedFiles')}>
                    +{gitStatus.stagedCount}
                  </span>
                )}
                {gitStatus.unstagedCount > 0 && (
                  <span className="text-amber-300" title={t('terminal.modifiedFiles')}>
                    ~{gitStatus.unstagedCount}
                  </span>
                )}
                {gitStatus.untrackedCount > 0 && (
                  <span className="text-sky-300" title={t('terminal.untrackedFiles')}>
                    ?{gitStatus.untrackedCount}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1">
                {GIT_QUICK_ACTIONS.map((action) => (
                  <button
                    key={action.command}
                    type="button"
                    disabled={isRunning}
                    onClick={() => {
                      setAutoScroll(true);
                      void executeCommand(action.command);
                    }}
                    className="rounded border border-slate-700/80 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-slate-700 hover:text-slate-100 disabled:opacity-40"
                    title={t('terminal.runActionTitle', { command: action.command })}
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="flex items-center gap-1">
          {gitStatus?.isGitRepository && (
            <button
              type="button"
              onClick={() => void refreshGitStatus()}
              disabled={isRefreshingGit}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40"
              title={t('terminal.refreshGitTitle')}
              aria-label={t('terminal.refreshGitTitle')}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshingGit ? 'animate-spin' : ''}`} />
            </button>
          )}
          {isRunning && (
            <button
              type="button"
              onClick={() => void cancelCommand()}
              className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-medium text-rose-300 hover:bg-rose-500/25"
              title={t('terminal.stopCommandTitle')}
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              {t('common.stop')}
            </button>
          )}
          <button
            type="button"
            onClick={clearOutput}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            title={t('terminal.clearOutputTitle')}
            aria-label={t('terminal.clearOutputAria')}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setTerminalOpen(false)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            title={t('terminal.closeTerminalTitle')}
            aria-label={t('terminal.closeTerminalAria')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        ref={outputRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 overflow-y-auto px-3 py-2 font-mono text-xs leading-relaxed"
      >
        {lines.length === 0 ? (
          <div className="text-slate-500">
            {t('terminal.emptyPrefix')} <span className="text-slate-400">{workspace.rootPath}</span>
            . {t('terminal.emptySuffixPrefix')} <span className="text-slate-300">clear</span>{' '}
            {t('terminal.emptySuffixEnd')}
          </div>
        ) : (
          lines.map((line) => {
            if (line.kind === 'command') {
              return (
                <div
                  key={line.id}
                  className="mt-1.5 flex items-start gap-1.5 text-blue-300 first:mt-0"
                >
                  <span className="select-none text-blue-500">$</span>
                  <span className="whitespace-pre-wrap break-all font-medium">{line.text}</span>
                </div>
              );
            }
            if (line.kind === 'stderr') {
              return (
                <div key={line.id} className="whitespace-pre-wrap break-words text-rose-300">
                  {line.text}
                </div>
              );
            }
            if (line.kind === 'meta') {
              const isOk = line.isSuccess ?? line.text.startsWith('Exited with code 0');
              return (
                <div
                  key={line.id}
                  className={`mb-1 text-[10px] ${
                    isOk ? 'text-emerald-400/90' : 'text-amber-300/90'
                  }`}
                >
                  {line.text}
                </div>
              );
            }
            return (
              <div key={line.id} className="whitespace-pre-wrap break-words text-slate-200">
                {line.text || ' '}
              </div>
            );
          })
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t border-slate-800 bg-slate-900/60 px-3 py-1.5">
        <span className="select-none font-mono text-xs text-blue-400">$</span>
        <input
          ref={inputRef}
          type="text"
          value={inputValue}
          onChange={(e) => {
            setInputValue(e.target.value);
            if (historyIndex !== -1) {
              setHistoryIndex(-1);
            }
          }}
          onKeyDown={handleKeyDown}
          disabled={isRunning}
          placeholder={isRunning ? t('terminal.placeholderRunning') : t('terminal.placeholderIdle')}
          aria-label={t('terminal.inputAria')}
          className="min-w-0 flex-1 bg-transparent font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none disabled:opacity-60"
        />
        <button
          type="button"
          onClick={isRunning ? () => void cancelCommand() : runInput}
          disabled={!isRunning && !inputValue.trim()}
          className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
            isRunning
              ? 'bg-rose-600 text-white hover:bg-rose-500'
              : 'bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40'
          }`}
        >
          {isRunning ? (
            <>
              <Square className="h-3 w-3 fill-current" />
              {t('common.stop')}
            </>
          ) : (
            <>
              <CornerDownLeft className="h-3 w-3" />
              {t('common.run')}
            </>
          )}
        </button>
      </div>
    </section>
  );
}

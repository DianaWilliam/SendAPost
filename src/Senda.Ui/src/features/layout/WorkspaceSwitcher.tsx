import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Clock, ExternalLink, FolderOpen, FolderPlus, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { normalizeWorkspaceKey } from '../../utils/storage';

export function WorkspaceSwitcher() {
  const { t } = useTranslation();
  const workspace = useWorkspaceStore((s) => s.workspace);
  const globalConfig = useWorkspaceStore((s) => s.globalConfig);
  const isLoadingWorkspace = useWorkspaceStore((s) => s.isLoadingWorkspace);
  const pickDirectory = useWorkspaceStore((s) => s.pickDirectory);
  const openWorkspace = useWorkspaceStore((s) => s.openWorkspace);
  const closeWorkspace = useWorkspaceStore((s) => s.closeWorkspace);
  const removeRecentWorkspace = useWorkspaceStore((s) => s.removeRecentWorkspace);
  const openWorkspaceInExplorer = useWorkspaceStore((s) => s.openWorkspaceInExplorer);
  const saveAllDirtyRequests = useWorkspaceStore((s) => s.saveAllDirtyRequests);

  const setShowCreateWorkspaceModal = useUiStore((s) => s.setShowCreateWorkspaceModal);
  const dirtyDraftsById = useRequestEditorStore((s) => s.dirtyDraftsById);
  const dirtyCount = Object.keys(dirtyDraftsById).length;

  const [isOpen, setIsOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    { kind: 'open'; rootPath: string; name: string } | { kind: 'close' } | null
  >(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setPendingAction(null);
      return;
    }

    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsOpen(false);
      }
    };

    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  if (!workspace) {
    return null;
  }

  const currentKey = normalizeWorkspaceKey(workspace.rootPath);
  const recentWorkspaces = globalConfig?.recentWorkspaces ?? [];

  const executePending = async (
    mode: 'save' | 'discard',
    action: NonNullable<typeof pendingAction>,
  ) => {
    if (mode === 'save' && dirtyCount > 0) {
      const ok = await saveAllDirtyRequests();
      if (!ok) {
        return;
      }
    }

    setPendingAction(null);
    setIsOpen(false);
    if (action.kind === 'close') {
      await closeWorkspace();
    } else {
      await openWorkspace(action.rootPath);
    }
  };

  const requestOpen = async (rootPath: string, name: string) => {
    if (normalizeWorkspaceKey(rootPath) === currentKey) {
      setIsOpen(false);
      return;
    }

    if (dirtyCount > 0) {
      setPendingAction({ kind: 'open', rootPath, name });
      return;
    }

    setIsOpen(false);
    await openWorkspace(rootPath);
  };

  const requestClose = async () => {
    if (dirtyCount > 0) {
      setPendingAction({ kind: 'close' });
      return;
    }

    setIsOpen(false);
    await closeWorkspace();
  };

  const handleOpenFolder = async () => {
    const picked = await pickDirectory(t('workspace.pickOpenTitle'), workspace.rootPath);
    if (!picked) {
      return;
    }
    const segments = picked.replace(/\\/g, '/').split('/').filter(Boolean);
    const label = segments[segments.length - 1] ?? picked;
    await requestOpen(picked, label);
  };

  return (
    <div ref={containerRef} className="relative flex min-w-0 items-center gap-2">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        disabled={isLoadingWorkspace}
        className="flex min-w-0 items-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-left transition-colors hover:border-slate-700 hover:bg-slate-800/80 focus:border-blue-500/60 focus:outline-none"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        title={t('workspace.switchTooltip', {
          name: workspace.config.name,
          path: workspace.rootPath,
        })}
      >
        <span className="truncate text-sm font-medium text-slate-100">{workspace.config.name}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      <button
        type="button"
        onClick={() => void openWorkspaceInExplorer(workspace.rootPath)}
        className="hidden max-w-[220px] items-center gap-1 rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 transition-colors hover:bg-slate-700 hover:text-slate-100 lg:inline-flex"
        title={t('workspace.openInExplorerTitle', { path: workspace.rootPath })}
        aria-label={t('workspace.openInExplorerAria')}
      >
        <span className="truncate">{workspace.rootPath}</span>
        <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-70" />
      </button>

      {isOpen && (
        <div
          role="menu"
          className="absolute left-0 top-full z-40 mt-1.5 w-80 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
        >
          {pendingAction ? (
            <div className="space-y-3 p-3.5 text-xs">
              <div className="font-medium text-amber-200">
                {t(
                  dirtyCount === 1
                    ? 'workspace.unsavedCountSingular'
                    : 'workspace.unsavedCountPlural',
                  { count: dirtyCount },
                )}
              </div>
              <p className="text-slate-300">
                {pendingAction.kind === 'close'
                  ? t('workspace.confirmCloseShort')
                  : t('workspace.confirmSwitchShort', { name: pendingAction.name })}
              </p>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingAction(null)}
                  className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => void executePending('discard', pendingAction)}
                  className="rounded bg-rose-600/90 px-2.5 py-1 font-medium text-white hover:bg-rose-500"
                >
                  {pendingAction.kind === 'close'
                    ? t('workspace.discardAndClose')
                    : t('workspace.discardAndSwitch')}
                </button>
                <button
                  type="button"
                  onClick={() => void executePending('save', pendingAction)}
                  className="rounded bg-blue-600 px-2.5 py-1 font-medium text-white hover:bg-blue-500"
                >
                  {pendingAction.kind === 'close'
                    ? t('workspace.saveAllAndClose')
                    : t('workspace.saveAllAndSwitch')}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="border-b border-slate-800 px-3 py-2">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <Clock className="h-3 w-3" />
                  {t('workspace.recentWorkspaces')}
                </div>
              </div>

              <div className="max-h-60 overflow-y-auto p-1.5">
                {recentWorkspaces.length === 0 ? (
                  <div className="px-2.5 py-3 text-center text-xs text-slate-500">
                    {t('workspace.noRecentWorkspaces')}
                  </div>
                ) : (
                  recentWorkspaces.map((entry) => {
                    const isActive = normalizeWorkspaceKey(entry.rootPath) === currentKey;
                    return (
                      <div
                        key={entry.rootPath}
                        className={`group flex w-full items-center justify-between gap-1 rounded-md px-1.5 py-1 transition-colors ${
                          isActive
                            ? 'bg-blue-600/20 text-slate-100'
                            : 'text-slate-300 hover:bg-slate-800/80'
                        }`}
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void requestOpen(entry.rootPath, entry.name)}
                          className="flex min-w-0 flex-1 items-center justify-between gap-2 px-1 py-0.5 text-left text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-medium">{entry.name}</span>
                              {isActive && (
                                <span className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.2 text-[9px] font-medium text-emerald-300">
                                  {t('common.active')}
                                </span>
                              )}
                            </div>
                            <div className="truncate font-mono text-[10px] text-slate-500">
                              {entry.rootPath}
                            </div>
                          </div>
                          {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                        </button>
                        {!isActive && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void removeRecentWorkspace(entry.rootPath);
                            }}
                            className="rounded p-1 text-slate-500 opacity-0 transition-opacity hover:bg-slate-700 hover:text-rose-300 group-hover:opacity-100"
                            title={t('workspace.removeRecentTitle')}
                            aria-label={t('workspace.removeRecentAria', { name: entry.name })}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              <div className="border-t border-slate-800 p-1.5 text-xs">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsOpen(false);
                    void openWorkspaceInExplorer(workspace.rootPath);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-slate-200 hover:bg-slate-800"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                  {t('workspace.openInExplorer')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleOpenFolder()}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-slate-200 hover:bg-slate-800"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-slate-400" />
                  {t('workspace.openFolderEllipsis')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsOpen(false);
                    setShowCreateWorkspaceModal(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-slate-200 hover:bg-slate-800"
                >
                  <FolderPlus className="h-3.5 w-3.5 text-slate-400" />
                  {t('workspace.createNewEllipsis')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void requestClose()}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-rose-300 hover:bg-rose-500/15"
                >
                  <X className="h-3.5 w-3.5" />
                  {t('workspace.closeWorkspace')}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

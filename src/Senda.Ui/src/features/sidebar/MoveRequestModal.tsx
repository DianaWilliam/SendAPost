import { useEffect, useMemo } from 'react';
import { Folder, FolderInput, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import {
  buildCollectionTree,
  collectAllFolderPaths,
  getParentFolderRelativePath,
} from '../../utils/treeBuilder';

export function MoveRequestModal() {
  const { t } = useTranslation();
  const targetRelativePath = useUiStore((s) => s.moveRequestModalPath);
  const setTargetRelativePath = useUiStore((s) => s.setMoveRequestModalPath);
  const workspace = useWorkspaceStore((s) => s.workspace);
  const moveRequest = useWorkspaceStore((s) => s.moveRequest);
  const isSaving = useWorkspaceStore((s) => s.isSaving);

  useEffect(() => {
    if (!targetRelativePath) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setTargetRelativePath(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [targetRelativePath, setTargetRelativePath]);

  const requestEntry = useMemo(() => {
    if (!workspace || !targetRelativePath) {
      return null;
    }
    return workspace.requests.find((r) => r.relativePath === targetRelativePath) ?? null;
  }, [workspace, targetRelativePath]);

  const folderPaths = useMemo(() => {
    if (!workspace) {
      return [];
    }
    const tree = buildCollectionTree(workspace.folders, workspace.requests);
    return collectAllFolderPaths(tree).sort((a, b) => a.localeCompare(b));
  }, [workspace]);

  if (!targetRelativePath || !workspace || !requestEntry) {
    return null;
  }

  const currentFolder = getParentFolderRelativePath(requestEntry.relativePath);

  const handleSelectFolder = async (folderPath: string | null) => {
    setTargetRelativePath(null);
    await moveRequest(requestEntry.relativePath, folderPath);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setTargetRelativePath(null);
        }
      }}
    >
      <div
        role="dialog"
        aria-label={t('sidebar.moveModalAria')}
        className="w-full max-w-sm overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-100">
            <FolderInput className="h-4 w-4 shrink-0 text-blue-400" />
            <span className="truncate">
              {t('sidebar.moveModalTitle', { name: requestEntry.request.name })}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTargetRelativePath(null)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label={t('sidebar.moveModalCloseAria')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-72 space-y-1 overflow-y-auto p-2 text-xs">
          <button
            type="button"
            disabled={isSaving || currentFolder === ''}
            onClick={() => void handleSelectFolder(null)}
            className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left transition-colors ${
              currentFolder === ''
                ? 'cursor-not-allowed text-slate-500'
                : 'text-slate-200 hover:bg-slate-800'
            }`}
          >
            <span className="flex items-center gap-2">
              <Folder className="h-3.5 w-3.5 text-slate-400" />
              {t('sidebar.rootCollections')}
            </span>
            {currentFolder === '' && (
              <span className="text-[10px] text-slate-500">{t('common.current')}</span>
            )}
          </button>

          {folderPaths.length === 0 ? (
            <div className="px-2.5 py-3 text-center text-slate-500">
              {t('sidebar.noFoldersYet')}
            </div>
          ) : (
            folderPaths.map((folderPath) => {
              const isCurrent = currentFolder === folderPath;
              const depth = folderPath.split('/').length - 1;
              return (
                <button
                  key={folderPath}
                  type="button"
                  disabled={isSaving || isCurrent}
                  onClick={() => void handleSelectFolder(folderPath)}
                  style={{ paddingLeft: 10 + depth * 12 }}
                  className={`flex w-full items-center justify-between gap-2 rounded-md py-2 pr-2.5 text-left transition-colors ${
                    isCurrent
                      ? 'cursor-not-allowed text-slate-500'
                      : 'text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
                    <span className="truncate font-mono text-[11px]">{folderPath}</span>
                  </span>
                  {isCurrent && (
                    <span className="shrink-0 text-[10px] text-slate-500">
                      {t('common.current')}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

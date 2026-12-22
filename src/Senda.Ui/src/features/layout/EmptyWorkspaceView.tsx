import { useState } from 'react';
import { Clock, FolderOpen, FolderPlus, ArrowRight, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { useWorkspaceStore } from '../../state/workspaceStore';

export function EmptyWorkspaceView() {
  const { t } = useTranslation();
  const globalConfig = useWorkspaceStore((s) => s.globalConfig);
  const isLoadingWorkspace = useWorkspaceStore((s) => s.isLoadingWorkspace);
  const pickDirectory = useWorkspaceStore((s) => s.pickDirectory);
  const openWorkspace = useWorkspaceStore((s) => s.openWorkspace);
  const removeRecentWorkspace = useWorkspaceStore((s) => s.removeRecentWorkspace);
  const initializeWorkspace = useWorkspaceStore((s) => s.initializeWorkspace);

  const [openPath, setOpenPath] = useState('');
  const [newPath, setNewPath] = useState('');
  const [newName, setNewName] = useState('');

  const handlePickAndOpen = async () => {
    const picked = await pickDirectory(t('workspace.pickOpenTitle'));
    if (picked) {
      setOpenPath(picked);
      await openWorkspace(picked);
    }
  };

  const handlePickNewFolder = async () => {
    const picked = await pickDirectory(t('workspace.pickNewTitle'));
    if (picked) {
      setNewPath(picked);
      if (!newName.trim()) {
        const segments = picked.replace(/\\/g, '/').split('/').filter(Boolean);
        if (segments.length > 0) {
          setNewName(segments[segments.length - 1]);
        }
      }
    }
  };

  const recentWorkspaces = globalConfig?.recentWorkspaces ?? [];

  return (
    <div className="flex flex-1 items-center justify-center overflow-auto p-6">
      <div className="grid w-full max-w-4xl gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-5 rounded-xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
          <div>
            <h1 className="text-lg font-semibold text-slate-100">{t('workspace.openTitle')}</h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              {t('workspace.openDesc', { file: 'workspace.senda.json' })}
            </p>
          </div>

          <button
            type="button"
            disabled={isLoadingWorkspace}
            onClick={() => void handlePickAndOpen()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
          >
            <FolderOpen className="h-4 w-4" />
            {t('workspace.chooseFolder')}
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void openWorkspace(openPath);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={openPath}
              onChange={(e) => setOpenPath(e.target.value)}
              placeholder={t('workspace.pasteFolderPlaceholder')}
              className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isLoadingWorkspace || !openPath.trim()}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              {t('workspace.open')}
            </button>
          </form>

          {recentWorkspaces.length > 0 && (
            <div className="border-t border-slate-800 pt-4">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-400">
                <Clock className="h-3.5 w-3.5" />
                {t('workspace.recentWorkspaces')}
              </div>
              <div className="flex max-h-44 flex-col gap-1.5 overflow-auto">
                {recentWorkspaces.map((recent) => (
                  <div
                    key={recent.rootPath}
                    className="group flex items-center justify-between gap-1 rounded-lg border border-slate-800/90 bg-slate-950/60 px-2 py-1.5 hover:border-slate-700 hover:bg-slate-800/70"
                  >
                    <button
                      type="button"
                      disabled={isLoadingWorkspace}
                      onClick={() => void openWorkspace(recent.rootPath)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2 px-1 py-0.5 text-left"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-slate-200">
                          {recent.name}
                        </div>
                        <div className="truncate font-mono text-[11px] text-slate-500">
                          {recent.rootPath}
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-600 group-hover:text-slate-300" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void removeRecentWorkspace(recent.rootPath);
                      }}
                      className="rounded p-1 text-slate-500 opacity-0 transition-opacity hover:bg-slate-700 hover:text-rose-300 group-hover:opacity-100"
                      title={t('workspace.removeRecentTitle')}
                      aria-label={t('workspace.removeRecentAria', { name: recent.name })}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between gap-5 rounded-xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
          <div className="flex flex-col gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-100">
                {t('workspace.createNewTitle')}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                {t('workspace.createNewDesc', {
                  collections: 'collections/',
                  environments: 'environments/',
                  gitignore: '.gitignore',
                })}
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void initializeWorkspace(newPath, newName);
              }}
              className="flex flex-col gap-3"
            >
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-slate-300">
                  {t('workspace.nameLabel')}
                </span>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t('workspace.namePlaceholder')}
                  className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-slate-300">
                  {t('workspace.targetFolderLabel')}
                </span>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newPath}
                    onChange={(e) => setNewPath(e.target.value)}
                    placeholder={t('workspace.targetFolderPlaceholder')}
                    className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePickNewFolder()}
                    className="rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    {t('common.browse')}
                  </button>
                </div>
              </label>

              <button
                type="submit"
                disabled={isLoadingWorkspace || !newPath.trim() || !newName.trim()}
                className="mt-2 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-50"
              >
                <FolderPlus className="h-4 w-4" />
                {t('workspace.initialize')}
              </button>
            </form>
          </div>

          <div className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-3 text-[11px] leading-relaxed text-slate-400">
            {t('workspace.secretsNote', { path: '.senda.local/secrets.json' })}
          </div>
        </div>
      </div>
    </div>
  );
}

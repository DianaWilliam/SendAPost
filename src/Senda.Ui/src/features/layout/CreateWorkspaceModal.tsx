import { useEffect, useState } from 'react';
import { FolderPlus, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';

export function CreateWorkspaceModal() {
  const { t } = useTranslation();
  const isOpen = useUiStore((s) => s.showCreateWorkspaceModal);
  const setIsOpen = useUiStore((s) => s.setShowCreateWorkspaceModal);
  const isLoadingWorkspace = useWorkspaceStore((s) => s.isLoadingWorkspace);
  const pickDirectory = useWorkspaceStore((s) => s.pickDirectory);
  const initializeWorkspace = useWorkspaceStore((s) => s.initializeWorkspace);

  const [name, setName] = useState('');
  const [rootPath, setRootPath] = useState('');

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, setIsOpen]);

  if (!isOpen) {
    return null;
  }

  const handleBrowse = async () => {
    const picked = await pickDirectory(t('workspace.pickNewTitle'));
    if (picked) {
      setRootPath(picked);
      if (!name.trim()) {
        const segments = picked.replace(/\\/g, '/').split('/').filter(Boolean);
        if (segments.length > 0) {
          setName(segments[segments.length - 1]);
        }
      }
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !rootPath.trim()) {
      return;
    }
    await initializeWorkspace(rootPath, name);
    setName('');
    setRootPath('');
    setIsOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setIsOpen(false);
        }
      }}
    >
      <div
        role="dialog"
        aria-label={t('modals.createWorkspaceAria')}
        className="w-full max-w-md overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <FolderPlus className="h-4 w-4 text-blue-400" />
            {t('modals.createWorkspaceTitle')}
          </div>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label={t('modals.closeDialogAria')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-4 text-xs">
          <label className="flex flex-col gap-1.5">
            <span className="font-medium text-slate-300">{t('workspace.nameLabel')}</span>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('workspace.namePlaceholder')}
              className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-medium text-slate-300">{t('workspace.targetFolderLabel')}</span>
            <div className="flex gap-2">
              <input
                type="text"
                value={rootPath}
                onChange={(e) => setRootPath(e.target.value)}
                placeholder={t('workspace.targetFolderPlaceholder')}
                className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleBrowse()}
                className="rounded-md border border-slate-700 bg-slate-800 px-3 py-2 font-medium text-slate-200 hover:bg-slate-700"
              >
                {t('common.browse')}
              </button>
            </div>
          </label>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-300 hover:bg-slate-700"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={isLoadingWorkspace || !name.trim() || !rootPath.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500 disabled:opacity-50"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              {t('workspace.createButton')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { Folder, Save, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useTabsStore } from '../../state/tabsStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { buildCollectionTree, collectAllFolderPaths } from '../../utils/treeBuilder';

export function SaveRequestModal() {
  const { t } = useTranslation();
  const target = useUiStore((s) => s.saveRequestModalTarget);
  const setTarget = useUiStore((s) => s.setSaveRequestModalTarget);

  const workspace = useWorkspaceStore((s) => s.workspace);
  const isSaving = useWorkspaceStore((s) => s.isSaving);
  const saveRequestById = useWorkspaceStore((s) => s.saveRequestById);
  const selectRequestById = useWorkspaceStore((s) => s.selectRequestById);

  const dirtyDraftsById = useRequestEditorStore((s) => s.dirtyDraftsById);
  const activeDraft = useRequestEditorStore((s) => s.draft);

  const targetDraft = useMemo(() => {
    if (!target) {
      return null;
    }
    if (activeDraft?.id === target.requestId) {
      return activeDraft;
    }
    return dirtyDraftsById[target.requestId]?.draft ?? null;
  }, [target, activeDraft, dirtyDraftsById]);

  const folderPaths = useMemo(() => {
    if (!workspace) {
      return [];
    }
    const tree = buildCollectionTree(workspace.folders, workspace.requests);
    return collectAllFolderPaths(tree).sort((a, b) => a.localeCompare(b));
  }, [workspace]);

  const [name, setName] = useState('');
  const [selectedFolder, setSelectedFolder] = useState<string>('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (target && targetDraft) {
      setName(targetDraft.name || t('request.defaultName'));
      setSelectedFolder(dirtyDraftsById[target.requestId]?.defaultFolderRelativePath ?? '');
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [target?.requestId]);

  useEffect(() => {
    if (!target) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setTarget(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, setTarget]);

  if (!target || !workspace || !targetDraft) {
    return null;
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      return;
    }

    const ok = await saveRequestById(target.requestId, {
      folderRelativePath: selectedFolder || null,
      nameOverride: trimmedName,
      skipFolderPrompt: true,
    });

    if (!ok) {
      return;
    }

    const closeAfter = target.closeTabAfterSave;
    const savedId = target.requestId;
    setTarget(null);

    if (closeAfter) {
      const nextActiveId = useTabsStore.getState().closeTabImmediate(savedId);
      if (nextActiveId) {
        selectRequestById(nextActiveId);
      } else {
        useRequestEditorStore.getState().clearEditor();
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setTarget(null);
        }
      }}
    >
      <div
        role="dialog"
        aria-label={t('modals.saveRequestAria')}
        className="w-full max-w-md overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Save className="h-4 w-4 text-blue-400" />
            {t('modals.saveRequestTitle')}
          </div>
          <button
            type="button"
            onClick={() => setTarget(null)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label={t('modals.saveRequestCloseAria')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-4 text-xs">
          <div className="space-y-1.5">
            <label htmlFor="save-request-name" className="block font-medium text-slate-300">
              {t('modals.saveRequestNameLabel')}
            </label>
            <input
              ref={inputRef}
              id="save-request-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('modals.saveRequestNamePlaceholder')}
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block font-medium text-slate-300">
              {t('modals.saveRequestDestFolder')}
            </span>
            <div className="max-h-56 space-y-0.5 overflow-y-auto rounded-md border border-slate-800 bg-slate-950/70 p-1.5">
              <button
                type="button"
                onClick={() => setSelectedFolder('')}
                className={`flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left transition-colors ${
                  selectedFolder === ''
                    ? 'bg-blue-600/25 text-blue-200'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Folder className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                {t('sidebar.rootCollections')}
              </button>

              {folderPaths.map((folderPath) => {
                const depth = folderPath.split('/').length - 1;
                const isSelected = selectedFolder === folderPath;
                return (
                  <button
                    key={folderPath}
                    type="button"
                    onClick={() => setSelectedFolder(folderPath)}
                    style={{ paddingLeft: 10 + depth * 12 }}
                    className={`flex w-full items-center gap-2 rounded py-1.5 pr-2.5 text-left transition-colors ${
                      isSelected
                        ? 'bg-blue-600/25 text-blue-200'
                        : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
                    <span className="truncate font-mono text-[11px]">{folderPath}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setTarget(null)}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-300 hover:bg-slate-700"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={isSaving || !name.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500 disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              {target.closeTabAfterSave ? t('tabs.saveAndClose') : t('common.save')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

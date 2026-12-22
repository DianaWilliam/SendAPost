import { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';

export function ConfirmWorkspaceActionModal() {
  const { t } = useTranslation();
  const pendingAction = useUiStore((s) => s.pendingWorkspaceAction);
  const setPendingAction = useUiStore((s) => s.setPendingWorkspaceAction);

  const openWorkspace = useWorkspaceStore((s) => s.openWorkspace);
  const closeWorkspace = useWorkspaceStore((s) => s.closeWorkspace);
  const saveAllDirtyRequests = useWorkspaceStore((s) => s.saveAllDirtyRequests);
  const dirtyCount = useRequestEditorStore((s) => Object.keys(s.dirtyDraftsById).length);

  useEffect(() => {
    if (!pendingAction) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setPendingAction(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingAction, setPendingAction]);

  if (!pendingAction) {
    return null;
  }

  const runAction = async (mode: 'save' | 'discard') => {
    if (mode === 'save' && dirtyCount > 0) {
      const ok = await saveAllDirtyRequests();
      if (!ok) {
        return;
      }
    }

    const action = pendingAction;
    setPendingAction(null);
    if (action.kind === 'close') {
      await closeWorkspace();
    } else {
      await openWorkspace(action.rootPath);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setPendingAction(null);
        }
      }}
    >
      <div
        role="dialog"
        aria-label={t('workspace.unsavedChangesAria')}
        className="w-full max-w-md overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-200">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            {t('workspace.unsavedChangesTitle', { count: dirtyCount })}
          </div>
          <button
            type="button"
            onClick={() => setPendingAction(null)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label={t('common.cancel')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4 text-xs text-slate-300">
          <p>
            {pendingAction.kind === 'close'
              ? t('workspace.confirmCloseLong')
              : t('workspace.confirmSwitchLong', { name: pendingAction.name })}
          </p>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingAction(null)}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-300 hover:bg-slate-700"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={() => void runAction('discard')}
              className="rounded-md bg-rose-600 px-3 py-1.5 font-medium text-white hover:bg-rose-500"
            >
              {pendingAction.kind === 'close'
                ? t('workspace.discardAndClose')
                : t('workspace.discardAndSwitch')}
            </button>
            <button
              type="button"
              onClick={() => void runAction('save')}
              className="rounded-md bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500"
            >
              {pendingAction.kind === 'close'
                ? t('workspace.saveAllAndClose')
                : t('workspace.saveAllAndSwitch')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

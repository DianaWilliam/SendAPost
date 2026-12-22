import { useEffect, useMemo, useRef, useState } from 'react';
import { MoreHorizontal, Plus, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useTabsStore } from '../../state/tabsStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { getMethodBadgeClasses } from '../../utils/formatters';

export function RequestTabBar() {
  const { t } = useTranslation();
  const workspace = useWorkspaceStore((s) => s.workspace);
  const isSaving = useWorkspaceStore((s) => s.isSaving);
  const selectRequestById = useWorkspaceStore((s) => s.selectRequestById);
  const createRequest = useWorkspaceStore((s) => s.createRequest);
  const closeTabAndSync = useWorkspaceStore((s) => s.closeTabAndSync);
  const closeBatchTabsAndSync = useWorkspaceStore((s) => s.closeBatchTabsAndSync);

  const openTabIds = useTabsStore((s) => s.openTabIds);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  const pendingCloseTabId = useTabsStore((s) => s.pendingCloseTabId);
  const cancelPendingClose = useTabsStore((s) => s.cancelPendingClose);

  const dirtyDraftsById = useRequestEditorStore((s) => s.dirtyDraftsById);
  const setShowImportCurlModal = useUiStore((s) => s.setShowImportCurlModal);

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const requestsById = useMemo(() => {
    const map = new Map<string, { name: string; method: string; relativePath: string }>();
    for (const item of workspace?.requests ?? []) {
      map.set(item.request.id, {
        name: item.request.name,
        method: (item.request.method ?? 'GET').toUpperCase(),
        relativePath: item.relativePath,
      });
    }
    return map;
  }, [workspace?.requests]);

  if (!workspace) {
    return null;
  }

  const getTabMeta = (id: string) => {
    const dirty = dirtyDraftsById[id];
    const persisted = requestsById.get(id);
    const name = dirty?.draft.name ?? persisted?.name ?? t('common.untitled');
    const method = (dirty?.draft.method ?? persisted?.method ?? 'GET').toUpperCase();
    const isEphemeral = Boolean(dirty?.isEphemeral);
    return {
      name,
      method,
      isDirty: Boolean(dirty),
      isEphemeral,
      missing: !persisted && !isEphemeral,
    };
  };

  const pendingMeta = pendingCloseTabId ? getTabMeta(pendingCloseTabId) : null;

  return (
    <div className="shrink-0 border-b border-slate-800 bg-slate-900/70">
      <div className="flex h-9 items-center">
        <div
          role="tablist"
          aria-label={t('tabs.openRequestsAria')}
          className="flex h-full min-w-0 flex-1 items-center overflow-x-auto overflow-y-hidden"
        >
          {openTabIds.map((tabId) => {
            const meta = getTabMeta(tabId);
            const isActive = tabId === activeTabId;

            return (
              <div
                key={tabId}
                role="tab"
                aria-selected={isActive}
                onClick={() => selectRequestById(tabId)}
                onMouseDown={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    void closeTabAndSync(tabId, 'request');
                  }
                }}
                title={
                  meta.isEphemeral
                    ? t('tabs.unsavedDraftTooltip', { name: meta.name })
                    : meta.missing
                      ? t('tabs.deletedOnDiskTooltip', { name: meta.name })
                      : meta.name
                }
                className={`group flex h-full max-w-[200px] min-w-[110px] shrink-0 cursor-pointer items-center gap-1.5 border-r border-slate-800 px-2.5 text-xs transition-colors ${
                  isActive
                    ? 'border-t-2 border-t-blue-500 bg-slate-950 text-slate-100'
                    : 'border-t-2 border-t-transparent bg-slate-900/40 text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                }`}
              >
                <span
                  className={`shrink-0 rounded border px-1 py-0.5 font-mono text-[9px] font-semibold leading-none ${getMethodBadgeClasses(meta.method)}`}
                >
                  {meta.method.slice(0, 4)}
                </span>

                <span
                  className={`min-w-0 flex-1 truncate ${meta.missing ? 'line-through text-amber-300/80' : ''}`}
                >
                  {meta.name || t('common.untitled')}
                </span>

                {meta.isDirty && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                    aria-label={t('sidebar.unsavedChanges')}
                  />
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void closeTabAndSync(tabId, 'request');
                  }}
                  aria-label={t('tabs.closeTabAria', { name: meta.name })}
                  className={`rounded p-0.5 text-slate-500 transition-opacity hover:bg-slate-700 hover:text-slate-100 ${
                    isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            disabled={isSaving}
            onClick={() => void createRequest(null)}
            className="flex h-full shrink-0 items-center px-2.5 text-slate-400 hover:bg-slate-800/60 hover:text-slate-100 disabled:opacity-40"
            title={t('sidebar.newRequestTitle')}
            aria-label={t('tabs.newRequestAria')}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {openTabIds.length > 0 && (
          <div
            ref={menuRef}
            className="relative flex h-full shrink-0 items-center border-l border-slate-800 px-1"
          >
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              aria-label={t('tabs.tabActions')}
              title={t('tabs.tabActions')}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {menuOpen && (
              <div className="absolute right-1 top-full z-30 mt-1 w-44 rounded-md border border-slate-700 bg-slate-900 py-1 text-xs shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setShowImportCurlModal(true);
                  }}
                  className="block w-full border-b border-slate-800 px-3 py-1.5 text-left text-blue-300 hover:bg-slate-800"
                >
                  {t('tabs.importCurl')}
                </button>
                <button
                  type="button"
                  disabled={!activeTabId}
                  onClick={() => {
                    setMenuOpen(false);
                    if (activeTabId) {
                      closeBatchTabsAndSync('others', activeTabId);
                    }
                  }}
                  className="block w-full px-3 py-1.5 text-left text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                >
                  {t('tabs.closeOthers')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    closeBatchTabsAndSync('saved');
                  }}
                  className="block w-full px-3 py-1.5 text-left text-slate-200 hover:bg-slate-800"
                >
                  {t('tabs.closeSaved')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    closeBatchTabsAndSync('all');
                  }}
                  className="block w-full px-3 py-1.5 text-left text-rose-300 hover:bg-slate-800"
                >
                  {t('tabs.closeAll')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {pendingCloseTabId && pendingMeta && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-500/30 bg-amber-950/30 px-3 py-1.5 text-xs text-amber-200">
          <span className="truncate">
            {t('tabs.saveChangesPromptPrefix')}{' '}
            <strong className="font-semibold text-amber-100">{pendingMeta.name}</strong>{' '}
            {t('tabs.saveChangesPromptSuffix')}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void closeTabAndSync(pendingCloseTabId, 'save')}
              className="rounded bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-blue-500 disabled:opacity-40"
            >
              {t('tabs.saveAndClose')}
            </button>
            <button
              type="button"
              onClick={() => void closeTabAndSync(pendingCloseTabId, 'discard')}
              className="rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-200 hover:bg-rose-500/25"
            >
              {t('tabs.discardAndClose')}
            </button>
            <button
              type="button"
              onClick={cancelPendingClose}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800"
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

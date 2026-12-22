import { useEffect, useMemo, useRef, useState } from 'react';
import { Command, FolderOpen, Layers, Search, Send } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { useLoadTestStore } from '../../state/loadTestStore';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import {
  filterAndRankPaletteItems,
  type CommandPaletteCategory,
  type CommandPaletteItem,
} from '../../utils/commandPalette';
import { getMethodBadgeClasses } from '../../utils/formatters';
import { normalizeWorkspaceKey } from '../../utils/storage';

export function CommandPaletteModal() {
  const { t } = useTranslation();
  const isOpen = useUiStore((s) => s.showCommandPalette);
  const initialQuery = useUiStore((s) => s.commandPaletteInitialQuery);
  const closePalette = useUiStore((s) => s.closeCommandPalette);
  const setActiveView = useUiStore((s) => s.setActiveView);
  const toggleSidebarCollapsed = useUiStore((s) => s.toggleSidebarCollapsed);
  const toggleSplitOrientation = useUiStore((s) => s.toggleSplitOrientation);
  const toggleTerminalOpen = useUiStore((s) => s.toggleTerminalOpen);
  const setShowVariablesDrawer = useUiStore((s) => s.setShowVariablesDrawer);
  const openEnvironmentsModal = useUiStore((s) => s.openEnvironmentsModal);
  const setShowShortcutsModal = useUiStore((s) => s.setShowShortcutsModal);
  const setShowSettingsModal = useUiStore((s) => s.setShowSettingsModal);
  const setShowCreateWorkspaceModal = useUiStore((s) => s.setShowCreateWorkspaceModal);
  const setShowImportCurlModal = useUiStore((s) => s.setShowImportCurlModal);
  const setShowImportCollectionModal = useUiStore((s) => s.setShowImportCollectionModal);
  const setShowExportCurlModal = useUiStore((s) => s.setShowExportCurlModal);
  const setShowHistoryPanel = useUiStore((s) => s.setShowHistoryPanel);
  const setMoveRequestModalPath = useUiStore((s) => s.setMoveRequestModalPath);
  const setPendingWorkspaceAction = useUiStore((s) => s.setPendingWorkspaceAction);

  const globalConfig = useWorkspaceStore((s) => s.globalConfig);
  const workspace = useWorkspaceStore((s) => s.workspace);
  const pickDirectory = useWorkspaceStore((s) => s.pickDirectory);
  const openWorkspace = useWorkspaceStore((s) => s.openWorkspace);
  const closeWorkspace = useWorkspaceStore((s) => s.closeWorkspace);
  const openWorkspaceInExplorer = useWorkspaceStore((s) => s.openWorkspaceInExplorer);
  const selectRequestById = useWorkspaceStore((s) => s.selectRequestById);
  const setActiveEnvironment = useWorkspaceStore((s) => s.setActiveEnvironment);
  const createRequest = useWorkspaceStore((s) => s.createRequest);
  const duplicateRequest = useWorkspaceStore((s) => s.duplicateRequest);
  const saveActiveRequest = useWorkspaceStore((s) => s.saveActiveRequest);

  const draft = useRequestEditorStore((s) => s.draft);
  const sourceRelativePath = useRequestEditorStore((s) => s.sourceRelativePath);
  const dirtyDraftsById = useRequestEditorStore((s) => s.dirtyDraftsById);
  const executeActiveRequest = useRequestEditorStore((s) => s.executeActiveRequest);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeItemRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery(initialQuery);
      setSelectedIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen, initialQuery]);

  const allItems = useMemo<CommandPaletteItem[]>(() => {
    const items: CommandPaletteItem[] = [];

    if (workspace) {
      const persistedIds = new Set<string>();
      for (const entry of workspace.requests) {
        persistedIds.add(entry.request.id);
        const method = (entry.request.method ?? 'GET').toUpperCase();
        items.push({
          id: `req:${entry.request.id}`,
          category: 'request',
          title: entry.request.name,
          subtitle: entry.request.urlTemplate || entry.relativePath,
          badge: method,
          dirty: Boolean(dirtyDraftsById[entry.request.id]),
          keywords: [entry.relativePath, method],
          run: () => {
            selectRequestById(entry.request.id);
            setActiveView('editor');
          },
        });
      }

      for (const [id, entry] of Object.entries(dirtyDraftsById)) {
        if (!entry.isEphemeral || persistedIds.has(id)) {
          continue;
        }
        const method = (entry.draft.method ?? 'GET').toUpperCase();
        items.push({
          id: `req:${id}`,
          category: 'request',
          title: entry.draft.name || t('common.untitled'),
          subtitle: entry.draft.urlTemplate || t('request.unsavedDraftMemory'),
          badge: method,
          dirty: true,
          keywords: ['draft', 'unsaved', 'memory', method],
          run: () => {
            selectRequestById(id);
            setActiveView('editor');
          },
        });
      }

      items.push({
        id: 'env:none',
        category: 'environment',
        title: t('nav.noEnvironment'),
        subtitle: t('modals.paletteNoEnvSubtitle'),
        active: !workspace.activeEnvironmentId,
        keywords: ['environment', 'clear', 'none'],
        run: () => void setActiveEnvironment(null),
      });

      for (const env of workspace.environments) {
        items.push({
          id: `env:${env.environment.id}`,
          category: 'environment',
          title: env.environment.name,
          subtitle: t('modals.paletteEnvVars', { count: env.environment.variables.length }),
          active: workspace.activeEnvironmentId === env.environment.id,
          keywords: ['environment', env.relativePath],
          run: () => void setActiveEnvironment(env.environment.id),
        });
      }
    }

    const recentWorkspaces = globalConfig?.recentWorkspaces ?? [];
    const currentWorkspaceKey = workspace ? normalizeWorkspaceKey(workspace.rootPath) : null;
    const dirtyCount = Object.keys(dirtyDraftsById).length;

    for (const entry of recentWorkspaces) {
      const isCurrent =
        currentWorkspaceKey !== null &&
        normalizeWorkspaceKey(entry.rootPath) === currentWorkspaceKey;
      items.push({
        id: `ws:${entry.rootPath}`,
        category: 'workspace',
        title: entry.name,
        subtitle: entry.rootPath,
        active: isCurrent,
        keywords: ['workspace', 'switch', 'recent', entry.rootPath],
        run: () => {
          if (isCurrent) {
            return;
          }
          if (dirtyCount > 0) {
            setPendingWorkspaceAction({ kind: 'open', rootPath: entry.rootPath, name: entry.name });
          } else {
            void openWorkspace(entry.rootPath);
          }
        },
      });
    }

    if (workspace) {
      items.push(
        {
          id: 'cmd:new-request',
          category: 'command',
          title: t('modals.paletteNewRequest'),
          subtitle: t('modals.paletteNewRequestSub'),
          shortcut: 'Ctrl+N',
          keywords: ['create', 'add', 'draft'],
          run: () => {
            setActiveView('editor');
            void createRequest(null);
          },
        },
        {
          id: 'cmd:import-curl',
          category: 'command',
          title: t('modals.paletteImportCurl'),
          subtitle: t('modals.paletteImportCurlSub'),
          keywords: ['curl', 'paste', 'import'],
          run: () => setShowImportCurlModal(true),
        },
        {
          id: 'cmd:import-collection',
          category: 'command',
          title: t('modals.paletteImportCollection'),
          subtitle: t('modals.paletteImportCollectionSub'),
          keywords: ['import', 'collection', 'postman', 'openapi', 'swagger'],
          run: () => setShowImportCollectionModal(true),
        },
        {
          id: 'cmd:open-history',
          category: 'command',
          title: t('modals.paletteOpenHistory'),
          subtitle: t('modals.paletteOpenHistorySub'),
          keywords: ['history', 'http', 'log', 'recent'],
          run: () => setShowHistoryPanel(true),
        },
      );

      if (sourceRelativePath) {
        items.push(
          {
            id: 'cmd:move-request',
            category: 'command',
            title: t('modals.paletteMoveRequest'),
            subtitle: draft?.name,
            keywords: ['folder', 'relocate', 'organize'],
            run: () => setMoveRequestModalPath(sourceRelativePath),
          },
          {
            id: 'cmd:duplicate-request',
            category: 'command',
            title: t('modals.paletteDuplicateRequest'),
            subtitle: draft?.name,
            keywords: ['clone', 'copy'],
            run: () => void duplicateRequest(sourceRelativePath),
          },
        );
      }

      if (draft) {
        items.push(
          {
            id: 'cmd:send-request',
            category: 'command',
            title: t('modals.paletteSendRequest'),
            subtitle: `${(draft.method ?? 'GET').toUpperCase()} ${draft.urlTemplate}`,
            shortcut: 'Ctrl+Enter',
            keywords: ['execute', 'run', 'http'],
            run: () => {
              setActiveView('editor');
              void executeActiveRequest(workspace.activeEnvironmentId ?? null);
            },
          },
          {
            id: 'cmd:save-request',
            category: 'command',
            title: t('modals.paletteSaveRequest'),
            shortcut: 'Ctrl+S',
            keywords: ['persist', 'write'],
            run: () => void saveActiveRequest(),
          },
          {
            id: 'cmd:export-curl',
            category: 'command',
            title: t('modals.paletteExportCurl'),
            subtitle: draft.name,
            keywords: ['curl', 'export', 'copy', 'shell'],
            run: () => setShowExportCurlModal(true),
          },
        );
      }

      items.push(
        {
          id: 'cmd:view-editor',
          category: 'command',
          title: t('modals.paletteViewEditor'),
          keywords: ['editor', 'view'],
          run: () => setActiveView('editor'),
        },
        {
          id: 'cmd:view-runner',
          category: 'command',
          title: t('modals.paletteViewRunner'),
          keywords: ['runner', 'batch', 'data-driven'],
          run: () => setActiveView('runner'),
        },
        {
          id: 'cmd:view-load',
          category: 'command',
          title: t('modals.paletteViewLoad'),
          keywords: ['load', 'stress', 'performance', 'benchmark', 'rps', 'vu'],
          run: () => setActiveView('load'),
        },
        ...(draft
          ? [
              {
                id: 'cmd:load-active-request',
                category: 'command' as const,
                title: t('modals.paletteLoadActive'),
                subtitle: draft.name,
                keywords: ['load', 'stress', 'performance', 'benchmark'],
                run: () => {
                  useLoadTestStore.getState().addRequestSteps([draft.id], true);
                  setActiveView('load');
                },
              },
            ]
          : []),
        {
          id: 'cmd:toggle-sidebar',
          category: 'command',
          title: t('modals.paletteToggleSidebar'),
          shortcut: 'Ctrl+B',
          keywords: ['collapse', 'expand', 'collections'],
          run: () => toggleSidebarCollapsed(),
        },
        {
          id: 'cmd:toggle-split',
          category: 'command',
          title: t('modals.paletteToggleSplit'),
          shortcut: 'Ctrl+\\',
          keywords: ['horizontal', 'vertical', 'orientation'],
          run: () => toggleSplitOrientation(),
        },
        {
          id: 'cmd:toggle-terminal',
          category: 'command',
          title: t('modals.paletteToggleTerminal'),
          shortcut: 'Ctrl+`',
          keywords: ['shell', 'git', 'console', 'cli'],
          run: () => toggleTerminalOpen(),
        },
        {
          id: 'cmd:inspect-vars',
          category: 'command',
          title: t('modals.paletteInspectVars'),
          keywords: ['variables', 'drawer', 'runtime'],
          run: () => setShowVariablesDrawer(true),
        },
        {
          id: 'cmd:open-explorer',
          category: 'command',
          title: t('modals.paletteOpenExplorer'),
          subtitle: workspace.rootPath,
          keywords: ['explorer', 'finder', 'folder', 'directory', 'open', 'path'],
          run: () => void openWorkspaceInExplorer(workspace.rootPath),
        },
        {
          id: 'cmd:close-workspace',
          category: 'command',
          title: t('modals.paletteCloseWorkspace'),
          keywords: ['workspace', 'exit'],
          run: () => {
            if (dirtyCount > 0) {
              setPendingWorkspaceAction({ kind: 'close' });
            } else {
              void closeWorkspace();
            }
          },
        },
      );
    }

    items.push(
      {
        id: 'cmd:open-workspace-folder',
        category: 'command',
        title: t('modals.paletteOpenFolder'),
        keywords: ['workspace', 'open', 'switch'],
        run: async () => {
          const picked = await pickDirectory(t('workspace.pickOpenTitle'), workspace?.rootPath);
          if (!picked) {
            return;
          }
          const segments = picked.replace(/\\/g, '/').split('/').filter(Boolean);
          const label = segments[segments.length - 1] ?? picked;
          if (dirtyCount > 0) {
            setPendingWorkspaceAction({ kind: 'open', rootPath: picked, name: label });
          } else {
            await openWorkspace(picked);
          }
        },
      },
      {
        id: 'cmd:create-workspace',
        category: 'command',
        title: t('modals.paletteCreateWorkspace'),
        keywords: ['workspace', 'init', 'new'],
        run: () => setShowCreateWorkspaceModal(true),
      },
      {
        id: 'cmd:open-settings',
        category: 'command',
        title: t('modals.paletteOpenSettings'),
        shortcut: 'Ctrl+,',
        keywords: ['settings', 'options', 'preferences', 'theme', 'appearance'],
        run: () => setShowSettingsModal(true),
      },
      {
        id: 'cmd:manage-envs',
        category: 'command',
        title: t('modals.paletteManageEnvs'),
        keywords: ['global', 'workspace', 'secrets'],
        run: () => openEnvironmentsModal(workspace ? 'environments' : 'global'),
      },
      {
        id: 'cmd:shortcuts',
        category: 'command',
        title: t('modals.paletteShortcuts'),
        shortcut: 'Ctrl+/',
        keywords: ['help', 'keys', 'cheatsheet'],
        run: () => setShowShortcutsModal(true),
      },
    );

    return items;
  }, [
    t,
    globalConfig,
    workspace,
    dirtyDraftsById,
    sourceRelativePath,
    draft,
    pickDirectory,
    openWorkspace,
    closeWorkspace,
    openWorkspaceInExplorer,
    selectRequestById,
    setActiveView,
    setActiveEnvironment,
    createRequest,
    duplicateRequest,
    executeActiveRequest,
    saveActiveRequest,
    toggleSidebarCollapsed,
    toggleSplitOrientation,
    toggleTerminalOpen,
    setShowVariablesDrawer,
    openEnvironmentsModal,
    setShowShortcutsModal,
    setShowSettingsModal,
    setShowCreateWorkspaceModal,
    setShowImportCurlModal,
    setShowImportCollectionModal,
    setShowExportCurlModal,
    setShowHistoryPanel,
    setMoveRequestModalPath,
    setPendingWorkspaceAction,
  ]);

  const filteredItems = useMemo(
    () => filterAndRankPaletteItems(allItems, query),
    [allItems, query],
  );

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    activeItemRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  if (!isOpen) {
    return null;
  }

  const executeItem = (item: CommandPaletteItem | undefined) => {
    if (!item) {
      return;
    }
    closePalette();
    void item.run();
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePalette();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedIndex((prev) =>
        filteredItems.length === 0 ? 0 : (prev + 1) % filteredItems.length,
      );
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedIndex((prev) =>
        filteredItems.length === 0 ? 0 : (prev - 1 + filteredItems.length) % filteredItems.length,
      );
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      executeItem(filteredItems[selectedIndex]);
    }
  };

  const categoryLabels: Record<CommandPaletteCategory, string> = {
    request: t('modals.paletteCatRequest'),
    environment: t('modals.paletteCatEnvironment'),
    workspace: t('modals.paletteCatWorkspace'),
    command: t('modals.paletteCatCommand'),
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/70 px-4 pt-20"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          closePalette();
        }
      }}
    >
      <div
        role="dialog"
        aria-label={t('modals.paletteAria')}
        onKeyDown={handleKeyDown}
        className="flex max-h-[68vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-slate-800 px-3.5 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('modals.palettePlaceholder')}
            className="min-w-0 flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <kbd className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
            Esc
          </kbd>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {filteredItems.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              {t('modals.paletteEmpty')}
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const showHeader = idx === 0 || filteredItems[idx - 1].category !== item.category;
              const isSelected = idx === selectedIndex;

              return (
                <div key={item.id}>
                  {showHeader && (
                    <div className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      {categoryLabels[item.category]}
                    </div>
                  )}
                  <button
                    ref={isSelected ? activeItemRef : undefined}
                    type="button"
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => executeItem(item)}
                    className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-blue-600/25 text-slate-100'
                        : 'text-slate-300 hover:bg-slate-800/70'
                    }`}
                  >
                    {item.category === 'request' && item.badge ? (
                      <span
                        className={`w-11 shrink-0 rounded border px-1 py-0.5 text-center font-mono text-[9px] font-semibold uppercase ${getMethodBadgeClasses(item.badge)}`}
                      >
                        {item.badge.slice(0, 6)}
                      </span>
                    ) : item.category === 'environment' ? (
                      <Layers className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : item.category === 'workspace' ? (
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    ) : item.id === 'cmd:send-request' ? (
                      <Send className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                    ) : (
                      <Command className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-medium">{item.title}</span>
                        {item.dirty && (
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                            title={t('sidebar.unsavedChanges')}
                          />
                        )}
                        {item.active && (
                          <span className="rounded border border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.2 text-[9px] font-medium text-emerald-300">
                            {t('common.active')}
                          </span>
                        )}
                      </div>
                      {item.subtitle && (
                        <div className="truncate font-mono text-[10px] text-slate-500">
                          {item.subtitle}
                        </div>
                      )}
                    </div>

                    {item.shortcut && (
                      <kbd className="shrink-0 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                        {item.shortcut}
                      </kbd>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

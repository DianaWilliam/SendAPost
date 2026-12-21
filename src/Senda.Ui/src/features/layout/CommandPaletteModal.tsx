import { useEffect, useMemo, useRef, useState } from 'react';
import { Command, Layers, Search, Send } from 'lucide-react';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import {
  filterAndRankPaletteItems,
  type CommandPaletteCategory,
  type CommandPaletteItem,
} from '../../utils/commandPalette';
import { getMethodBadgeClasses } from '../../utils/formatters';

const CATEGORY_LABELS: Record<CommandPaletteCategory, string> = {
  request: 'Requests',
  environment: 'Environments',
  command: 'Commands',
};

export function CommandPaletteModal() {
  const isOpen = useUiStore((s) => s.showCommandPalette);
  const initialQuery = useUiStore((s) => s.commandPaletteInitialQuery);
  const closePalette = useUiStore((s) => s.closeCommandPalette);
  const setActiveView = useUiStore((s) => s.setActiveView);
  const toggleSidebarCollapsed = useUiStore((s) => s.toggleSidebarCollapsed);
  const toggleSplitOrientation = useUiStore((s) => s.toggleSplitOrientation);
  const setShowVariablesDrawer = useUiStore((s) => s.setShowVariablesDrawer);
  const openEnvironmentsModal = useUiStore((s) => s.openEnvironmentsModal);
  const setShowShortcutsModal = useUiStore((s) => s.setShowShortcutsModal);

  const workspace = useWorkspaceStore((s) => s.workspace);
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
      for (const entry of workspace.requests) {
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

      items.push({
        id: 'env:none',
        category: 'environment',
        title: 'No Environment',
        subtitle: 'Disable active environment variables',
        active: !workspace.activeEnvironmentId,
        keywords: ['environment', 'clear', 'none'],
        run: () => void setActiveEnvironment(null),
      });

      for (const env of workspace.environments) {
        items.push({
          id: `env:${env.environment.id}`,
          category: 'environment',
          title: env.environment.name,
          subtitle: `${env.environment.variables.length} variables`,
          active: workspace.activeEnvironmentId === env.environment.id,
          keywords: ['environment', env.relativePath],
          run: () => void setActiveEnvironment(env.environment.id),
        });
      }
    }

    if (workspace) {
      items.push({
        id: 'cmd:new-request',
        category: 'command',
        title: 'New Request',
        subtitle: 'Create a new HTTP request in root collection',
        shortcut: 'Ctrl+N',
        keywords: ['create', 'add'],
        run: () => {
          setActiveView('editor');
          void createRequest(null);
        },
      });

      if (sourceRelativePath) {
        items.push({
          id: 'cmd:duplicate-request',
          category: 'command',
          title: 'Duplicate Active Request',
          subtitle: draft?.name,
          keywords: ['clone', 'copy'],
          run: () => void duplicateRequest(sourceRelativePath),
        });
      }

      if (draft) {
        items.push(
          {
            id: 'cmd:send-request',
            category: 'command',
            title: 'Send Active Request',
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
            title: 'Save Active Request',
            shortcut: 'Ctrl+S',
            keywords: ['persist', 'write'],
            run: () => void saveActiveRequest(),
          },
        );
      }

      items.push(
        {
          id: 'cmd:view-editor',
          category: 'command',
          title: 'Switch to Request Editor',
          keywords: ['editor', 'view'],
          run: () => setActiveView('editor'),
        },
        {
          id: 'cmd:view-runner',
          category: 'command',
          title: 'Open Collection Runner',
          keywords: ['runner', 'batch', 'data-driven'],
          run: () => setActiveView('runner'),
        },
        {
          id: 'cmd:toggle-sidebar',
          category: 'command',
          title: 'Toggle Sidebar',
          shortcut: 'Ctrl+B',
          keywords: ['collapse', 'expand', 'collections'],
          run: () => toggleSidebarCollapsed(),
        },
        {
          id: 'cmd:toggle-split',
          category: 'command',
          title: 'Toggle Split Layout (Side-by-Side / Stacked)',
          shortcut: 'Ctrl+\\',
          keywords: ['horizontal', 'vertical', 'orientation'],
          run: () => toggleSplitOrientation(),
        },
        {
          id: 'cmd:inspect-vars',
          category: 'command',
          title: 'Inspect Active & Runtime Variables',
          keywords: ['variables', 'drawer', 'runtime'],
          run: () => setShowVariablesDrawer(true),
        },
      );
    }

    items.push(
      {
        id: 'cmd:manage-envs',
        category: 'command',
        title: 'Manage Environments & Variables',
        keywords: ['global', 'workspace', 'secrets'],
        run: () => openEnvironmentsModal(workspace ? 'environments' : 'global'),
      },
      {
        id: 'cmd:shortcuts',
        category: 'command',
        title: 'Keyboard Shortcuts',
        shortcut: 'Ctrl+/',
        keywords: ['help', 'keys', 'cheatsheet'],
        run: () => setShowShortcutsModal(true),
      },
    );

    return items;
  }, [
    workspace,
    dirtyDraftsById,
    sourceRelativePath,
    draft,
    selectRequestById,
    setActiveView,
    setActiveEnvironment,
    createRequest,
    duplicateRequest,
    executeActiveRequest,
    saveActiveRequest,
    toggleSidebarCollapsed,
    toggleSplitOrientation,
    setShowVariablesDrawer,
    openEnvironmentsModal,
    setShowShortcutsModal,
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
        filteredItems.length === 0
          ? 0
          : (prev - 1 + filteredItems.length) % filteredItems.length,
      );
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      executeItem(filteredItems[selectedIndex]);
    }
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
        aria-label="Command Palette"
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
            placeholder="Search requests, environments, or type > for commands..."
            className="min-w-0 flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <kbd className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
            Esc
          </kbd>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {filteredItems.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              No matching requests, environments, or commands.
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const showHeader =
                idx === 0 || filteredItems[idx - 1].category !== item.category;
              const isSelected = idx === selectedIndex;

              return (
                <div key={item.id}>
                  {showHeader && (
                    <div className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      {CATEGORY_LABELS[item.category]}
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
                            title="Unsaved changes"
                          />
                        )}
                        {item.active && (
                          <span className="rounded border border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.2 text-[9px] font-medium text-emerald-300">
                            Active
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

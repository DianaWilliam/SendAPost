import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Play,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useRunnerStore } from '../../state/runnerStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { getMethodBadgeClasses } from '../../utils/formatters';
import {
  buildCollectionTree,
  collectAllFolderPaths,
  filterCollectionTree,
  type CollectionFolderNode,
  type CollectionRequestNode,
  type CollectionTreeNode,
} from '../../utils/treeBuilder';

export function CollectionTree() {
  const workspace = useWorkspaceStore((s) => s.workspace);
  const selectedRequestPath = useWorkspaceStore((s) => s.selectedRequestPath);
  const isSaving = useWorkspaceStore((s) => s.isSaving);
  const selectRequest = useWorkspaceStore((s) => s.selectRequest);
  const createRequest = useWorkspaceStore((s) => s.createRequest);
  const duplicateRequest = useWorkspaceStore((s) => s.duplicateRequest);
  const createFolder = useWorkspaceStore((s) => s.createFolder);
  const deleteRequest = useWorkspaceStore((s) => s.deleteRequest);
  const renameRequest = useWorkspaceStore((s) => s.renameRequest);

  const dirtyDraftsById = useRequestEditorStore((s) => s.dirtyDraftsById);

  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [filterQuery, setFilterQuery] = useState('');
  const [creatingFolderParent, setCreatingFolderParent] = useState<string | null | undefined>(undefined);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);

  const treeNodes = useMemo(() => {
    if (!workspace) {
      return [];
    }
    return buildCollectionTree(workspace.folders, workspace.requests);
  }, [workspace]);

  const allFolderPaths = useMemo(() => collectAllFolderPaths(treeNodes), [treeNodes]);
  const isFiltering = Boolean(filterQuery.trim());

  const filteredTree = useMemo(
    () => filterCollectionTree(treeNodes, filterQuery),
    [treeNodes, filterQuery],
  );

  const autoExpandedSet = useMemo(
    () => new Set(filteredTree.matchedFolderPaths),
    [filteredTree.matchedFolderPaths],
  );

  const allFoldersExpanded = useMemo(
    () => allFolderPaths.length > 0 && allFolderPaths.every((p) => expandedFolders[p] ?? true),
    [allFolderPaths, expandedFolders],
  );

  if (!workspace) {
    return null;
  }

  const isExpanded = (folderRelativePath: string): boolean => {
    if (isFiltering && autoExpandedSet.has(folderRelativePath)) {
      return true;
    }
    return expandedFolders[folderRelativePath] ?? true;
  };

  const toggleExpandAll = () => {
    const nextState: Record<string, boolean> = {};
    const target = !allFoldersExpanded;
    for (const path of allFolderPaths) {
      nextState[path] = target;
    }
    setExpandedFolders(nextState);
  };

  const toggleFolder = (folderRelativePath: string) => {
    setExpandedFolders((prev) => ({
      ...prev,
      [folderRelativePath]: !(prev[folderRelativePath] ?? true),
    }));
  };

  const startCreateFolder = (parentPath: string | null) => {
    setCreatingFolderParent(parentPath);
    setNewFolderName('');
  };

  const submitCreateFolder = async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed || creatingFolderParent === undefined) {
      return;
    }

    const parent = creatingFolderParent;
    setCreatingFolderParent(undefined);
    setNewFolderName('');
    await createFolder(parent, trimmed);
  };

  const startRename = (node: CollectionRequestNode) => {
    setConfirmDeletePath(null);
    setRenamingPath(node.relativePath);
    setRenameValue(node.name);
  };

  const submitRename = async (relativePath: string) => {
    const trimmed = renameValue.trim();
    if (!trimmed) {
      return;
    }
    setRenamingPath(null);
    await renameRequest(relativePath, trimmed);
  };

  const renderFolder = (folder: CollectionFolderNode, depth: number) => {
    const expanded = isExpanded(folder.folderRelativePath);
    const paddingLeft = 8 + depth * 14;

    const handleRunFolder = () => {
      const ids: string[] = [];
      const collect = (node: CollectionFolderNode) => {
        for (const child of node.children) {
          if (child.kind === 'request') {
            ids.push(child.request.id);
          } else {
            collect(child);
          }
        }
      };
      collect(folder);
      if (ids.length > 0) {
        useRunnerStore.getState().addRequestSteps(ids, true);
        useUiStore.getState().setActiveView('runner');
      }
    };

    return (
      <div key={folder.folderRelativePath}>
        <div
          style={{ paddingLeft }}
          className="group flex items-center justify-between rounded-md py-1 pr-1.5 text-xs text-slate-300 hover:bg-slate-800/60"
        >
          <button
            type="button"
            onClick={() => toggleFolder(folder.folderRelativePath)}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            )}
            {expanded ? (
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
            ) : (
              <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
            )}
            <span className="truncate font-medium">{folder.name}</span>
          </button>

          <div className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100">
            <button
              type="button"
              onClick={handleRunFolder}
              className="rounded p-1 text-slate-400 hover:bg-emerald-500/20 hover:text-emerald-300"
              title="Run folder in Runner"
            >
              <Play className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void createRequest(folder.folderRelativePath)}
              className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
              title="New request in folder"
            >
              <FilePlus2 className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => startCreateFolder(folder.folderRelativePath)}
              className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
              title="New subfolder"
            >
              <FolderPlus className="h-3 w-3" />
            </button>
          </div>
        </div>

        {creatingFolderParent === folder.folderRelativePath && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitCreateFolder();
            }}
            style={{ paddingLeft: paddingLeft + 18 }}
            className="my-1 flex items-center gap-1 pr-2"
          >
            <input
              type="text"
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Folder name..."
              className="min-w-0 flex-1 rounded border border-blue-500/60 bg-slate-950 px-2 py-0.5 text-xs text-slate-100 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded p-1 text-emerald-400 hover:bg-slate-800"
              aria-label="Confirm folder"
            >
              <Check className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setCreatingFolderParent(undefined)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800"
              aria-label="Cancel folder"
            >
              <X className="h-3 w-3" />
            </button>
          </form>
        )}

        {expanded && folder.children.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  const renderRequest = (node: CollectionRequestNode, depth: number) => {
    const isSelected = selectedRequestPath === node.relativePath;
    const isNodeDirty = Boolean(dirtyDraftsById[node.id]);
    const isRenaming = renamingPath === node.relativePath;
    const isConfirmingDelete = confirmDeletePath === node.relativePath;
    const paddingLeft = 10 + depth * 14;

    if (isRenaming) {
      return (
        <form
          key={node.relativePath}
          onSubmit={(e) => {
            e.preventDefault();
            void submitRename(node.relativePath);
          }}
          style={{ paddingLeft }}
          className="my-0.5 flex items-center gap-1 pr-2"
        >
          <input
            type="text"
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            className="min-w-0 flex-1 rounded border border-blue-500/60 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded p-1 text-emerald-400 hover:bg-slate-800"
            aria-label="Confirm rename"
          >
            <Check className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRenamingPath(null)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800"
            aria-label="Cancel rename"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </form>
      );
    }

    return (
      <div
        key={node.relativePath}
        style={{ paddingLeft }}
        className={`group flex items-center justify-between rounded-md py-1.5 pr-1.5 text-xs transition-colors ${
          isSelected
            ? 'bg-blue-600/20 text-slate-100 ring-1 ring-blue-500/30'
            : 'text-slate-300 hover:bg-slate-800/60'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            selectRequest(node.relativePath);
            if (useUiStore.getState().activeView === 'runner') {
              useUiStore.getState().setActiveView('editor');
            }
          }}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span
            className={`w-11 shrink-0 rounded border px-1 py-0.5 text-center font-mono text-[10px] font-semibold leading-none ${getMethodBadgeClasses(
              node.method,
            )}`}
          >
            {node.method.slice(0, 6)}
          </span>
          <span className="truncate">{node.name}</span>
          {isNodeDirty && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
              title="Unsaved changes"
            />
          )}
        </button>

        {isConfirmingDelete ? (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => {
                setConfirmDeletePath(null);
                void deleteRequest(node.relativePath);
              }}
              className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-rose-500"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeletePath(null)}
              className="rounded px-1 py-0.5 text-[10px] text-slate-400 hover:bg-slate-700"
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void duplicateRequest(node.relativePath)}
              className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
              title="Duplicate request"
            >
              <Copy className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => startRename(node)}
              className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
              title="Rename request"
            >
              <Pencil className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setConfirmDeletePath(node.relativePath)}
              className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
              title="Delete request"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderNode = (node: CollectionTreeNode, depth: number) => {
    if (node.kind === 'folder') {
      return renderFolder(node, depth);
    }
    return renderRequest(node, depth);
  };

  return (
    <aside className="flex h-full w-full flex-col bg-slate-900/50">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2.5">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Collections
        </span>
        <div className="flex items-center gap-1">
          {allFolderPaths.length > 0 && (
            <button
              type="button"
              onClick={toggleExpandAll}
              className="rounded border border-slate-800 bg-slate-950/70 p-1 text-slate-400 hover:border-slate-700 hover:text-slate-100"
              title={allFoldersExpanded ? 'Collapse all folders' : 'Expand all folders'}
              aria-label={allFoldersExpanded ? 'Collapse all folders' : 'Expand all folders'}
            >
              {allFoldersExpanded ? (
                <ChevronsDownUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronsUpDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void createRequest(null)}
            className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
            title="New Request (Ctrl+N)"
          >
            <FilePlus2 className="h-3 w-3" />
            New
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => startCreateFolder('')}
            className="rounded border border-slate-700/80 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700"
            title="New Root Folder"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="border-b border-slate-800/80 px-2.5 py-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            aria-label="Filter requests"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter name, method, URL..."
            className="w-full rounded border border-slate-800 bg-slate-950 py-1 pl-7 pr-6 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
          {isFiltering && (
            <button
              type="button"
              onClick={() => setFilterQuery('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-100"
              aria-label="Clear filter"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        {isFiltering && (
          <div className="mt-1 text-[10px] text-slate-500">
            {filteredTree.matchedRequestCount} matching{' '}
            {filteredTree.matchedRequestCount === 1 ? 'request' : 'requests'}
          </div>
        )}
      </div>

      {creatingFolderParent === '' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitCreateFolder();
          }}
          className="flex items-center gap-1 border-b border-slate-800 px-2.5 py-2"
        >
          <input
            type="text"
            autoFocus
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="New folder name..."
            className="min-w-0 flex-1 rounded border border-blue-500/60 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded p-1 text-emerald-400 hover:bg-slate-800"
            aria-label="Create folder"
          >
            <Check className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setCreatingFolderParent(undefined)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800"
            aria-label="Cancel folder creation"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </form>
      )}

      <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {treeNodes.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
            No requests yet. Click <span className="text-slate-300">New</span> to create your first
            request.
          </div>
        ) : filteredTree.nodes.length === 0 ? (
          <div className="space-y-2 rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
            <p>No requests match &quot;{filterQuery.trim()}&quot;.</p>
            <button
              type="button"
              onClick={() => setFilterQuery('')}
              className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700"
            >
              Clear filter
            </button>
          </div>
        ) : (
          filteredTree.nodes.map((node) => renderNode(node, 0))
        )}
      </div>
    </aside>
  );
}

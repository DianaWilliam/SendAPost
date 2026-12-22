import { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  FilePlus2,
  FileUp,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Pencil,
  Play,
  Search,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { useLoadTestStore } from '../../state/loadTestStore';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useRunnerStore } from '../../state/runnerStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { getMethodBadgeClasses } from '../../utils/formatters';
import {
  buildCollectionTree,
  collectAllFolderPaths,
  filterCollectionTree,
  getParentFolderRelativePath,
  type CollectionFolderNode,
  type CollectionRequestNode,
  type CollectionTreeNode,
} from '../../utils/treeBuilder';

const DRAG_REQUEST_MIME = 'application/x-senda-request-path';

export function CollectionTree() {
  const { t } = useTranslation();
  const workspace = useWorkspaceStore((s) => s.workspace);
  const selectedRequestPath = useWorkspaceStore((s) => s.selectedRequestPath);
  const isSaving = useWorkspaceStore((s) => s.isSaving);
  const selectRequest = useWorkspaceStore((s) => s.selectRequest);
  const createRequest = useWorkspaceStore((s) => s.createRequest);
  const duplicateRequest = useWorkspaceStore((s) => s.duplicateRequest);
  const createFolder = useWorkspaceStore((s) => s.createFolder);
  const deleteRequest = useWorkspaceStore((s) => s.deleteRequest);
  const moveRequest = useWorkspaceStore((s) => s.moveRequest);
  const renameRequest = useWorkspaceStore((s) => s.renameRequest);
  const setMoveRequestModalPath = useUiStore((s) => s.setMoveRequestModalPath);
  const setShowImportCurlModal = useUiStore((s) => s.setShowImportCurlModal);
  const setShowImportCollectionModal = useUiStore((s) => s.setShowImportCollectionModal);

  const dirtyDraftsById = useRequestEditorStore((s) => s.dirtyDraftsById);

  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [filterQuery, setFilterQuery] = useState('');
  const [creatingFolderParent, setCreatingFolderParent] = useState<string | null | undefined>(
    undefined,
  );
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);
  const [draggingRequestPath, setDraggingRequestPath] = useState<string | null>(null);
  const [dropTargetFolder, setDropTargetFolder] = useState<string | null>(null);
  const autoExpandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const clearDragState = () => {
    if (autoExpandTimerRef.current) {
      clearTimeout(autoExpandTimerRef.current);
      autoExpandTimerRef.current = null;
    }
    setDraggingRequestPath(null);
    setDropTargetFolder(null);
  };

  const canDropOnFolder = (folderPath: string): boolean => {
    if (!draggingRequestPath) {
      return false;
    }
    return getParentFolderRelativePath(draggingRequestPath) !== folderPath;
  };

  const handleFolderDragOver = (event: React.DragEvent, folderPath: string) => {
    const hasRequestPayload =
      Boolean(draggingRequestPath) || event.dataTransfer.types.includes(DRAG_REQUEST_MIME);
    if (!hasRequestPayload || (draggingRequestPath && !canDropOnFolder(folderPath))) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    if (dropTargetFolder !== folderPath) {
      setDropTargetFolder(folderPath);
      if (autoExpandTimerRef.current) {
        clearTimeout(autoExpandTimerRef.current);
        autoExpandTimerRef.current = null;
      }
      if (folderPath !== '' && !isExpanded(folderPath)) {
        autoExpandTimerRef.current = setTimeout(() => {
          setExpandedFolders((prev) => ({ ...prev, [folderPath]: true }));
          autoExpandTimerRef.current = null;
        }, 450);
      }
    }
  };

  const handleFolderDrop = (event: React.DragEvent, folderPath: string) => {
    event.preventDefault();
    event.stopPropagation();
    const draggedPath = event.dataTransfer.getData(DRAG_REQUEST_MIME) || draggingRequestPath;
    clearDragState();
    if (!draggedPath) {
      return;
    }
    if (getParentFolderRelativePath(draggedPath) === folderPath) {
      return;
    }
    void moveRequest(draggedPath, folderPath || null);
  };

  const renderFolder = (folder: CollectionFolderNode, depth: number) => {
    const expanded = isExpanded(folder.folderRelativePath);
    const paddingLeft = 8 + depth * 14;
    const isDropTarget = dropTargetFolder === folder.folderRelativePath;

    const collectFolderIds = () => {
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
      return ids;
    };

    const handleRunFolder = () => {
      const ids = collectFolderIds();
      if (ids.length > 0) {
        useRunnerStore.getState().addRequestSteps(ids, true);
        useUiStore.getState().setActiveView('runner');
      }
    };

    const handleLoadTestFolder = () => {
      const ids = collectFolderIds();
      if (ids.length > 0) {
        useLoadTestStore.getState().addRequestSteps(ids, true);
        useUiStore.getState().setActiveView('load');
      }
    };

    return (
      <div key={folder.folderRelativePath}>
        <div
          style={{ paddingLeft }}
          onDragOver={(e) => handleFolderDragOver(e, folder.folderRelativePath)}
          onDragLeave={(e) => {
            if (
              !e.currentTarget.contains(e.relatedTarget as Node | null) &&
              dropTargetFolder === folder.folderRelativePath
            ) {
              setDropTargetFolder(null);
            }
          }}
          onDrop={(e) => handleFolderDrop(e, folder.folderRelativePath)}
          className={`group flex items-center justify-between rounded-md py-1 pr-1.5 text-xs transition-colors ${
            isDropTarget
              ? 'bg-blue-600/25 text-blue-100 ring-1 ring-blue-400/70'
              : 'text-slate-300 hover:bg-slate-800/60'
          }`}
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
              title={t('sidebar.runFolderTitle')}
            >
              <Play className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={handleLoadTestFolder}
              className="rounded p-1 text-slate-400 hover:bg-amber-500/20 hover:text-amber-300"
              title={t('sidebar.loadTestFolderTitle')}
            >
              <Activity className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void createRequest(folder.folderRelativePath)}
              className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
              title={t('sidebar.newRequestInFolderTitle')}
            >
              <FilePlus2 className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => startCreateFolder(folder.folderRelativePath)}
              className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
              title={t('sidebar.newSubfolderTitle')}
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
              placeholder={t('sidebar.folderNamePlaceholder')}
              className="min-w-0 flex-1 rounded border border-blue-500/60 bg-slate-950 px-2 py-0.5 text-xs text-slate-100 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded p-1 text-emerald-400 hover:bg-slate-800"
              aria-label={t('sidebar.confirmFolderAria')}
            >
              <Check className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setCreatingFolderParent(undefined)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800"
              aria-label={t('sidebar.cancelFolderAria')}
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
            aria-label={t('sidebar.confirmRenameAria')}
          >
            <Check className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRenamingPath(null)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800"
            aria-label={t('sidebar.cancelRenameAria')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </form>
      );
    }

    return (
      <div
        key={node.relativePath}
        draggable={!isConfirmingDelete}
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_REQUEST_MIME, node.relativePath);
          e.dataTransfer.effectAllowed = 'move';
          setDraggingRequestPath(node.relativePath);
        }}
        onDragEnd={clearDragState}
        style={{ paddingLeft }}
        className={`group flex items-center justify-between rounded-md py-1.5 pr-1.5 text-xs transition-colors ${
          draggingRequestPath === node.relativePath ? 'opacity-50' : ''
        } ${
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
              title={t('sidebar.unsavedChanges')}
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
              {t('common.delete')}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeletePath(null)}
              className="rounded px-1 py-0.5 text-[10px] text-slate-400 hover:bg-slate-700"
            >
              {t('common.cancel')}
            </button>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setMoveRequestModalPath(node.relativePath)}
              className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
              title={t('sidebar.moveToFolderTitle')}
              aria-label={t('sidebar.moveToFolderAria')}
            >
              <FolderInput className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void duplicateRequest(node.relativePath)}
              className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
              title={t('sidebar.duplicateRequestTitle')}
            >
              <Copy className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => startRename(node)}
              className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-slate-100"
              title={t('sidebar.renameRequestTitle')}
            >
              <Pencil className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setConfirmDeletePath(node.relativePath)}
              className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
              title={t('sidebar.deleteRequestTitle')}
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
          {t('sidebar.collections')}
        </span>
        <div className="flex items-center gap-1">
          {allFolderPaths.length > 0 && (
            <button
              type="button"
              onClick={toggleExpandAll}
              className="rounded border border-slate-800 bg-slate-950/70 p-1 text-slate-400 hover:border-slate-700 hover:text-slate-100"
              title={allFoldersExpanded ? t('sidebar.collapseAll') : t('sidebar.expandAll')}
              aria-label={allFoldersExpanded ? t('sidebar.collapseAll') : t('sidebar.expandAll')}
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
            title={t('sidebar.newRequestTitle')}
          >
            <FilePlus2 className="h-3 w-3" />
            {t('common.new')}
          </button>
          <button
            type="button"
            onClick={() => setShowImportCurlModal(true)}
            className="rounded border border-slate-700/80 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700"
            title={t('sidebar.importCurlTitle')}
            aria-label={t('sidebar.importCurlAria')}
          >
            <Terminal className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowImportCollectionModal(true)}
            className="rounded border border-slate-700/80 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700"
            title={t('sidebar.importCollectionTitle')}
            aria-label={t('sidebar.importCollectionAria')}
          >
            <FileUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => startCreateFolder('')}
            className="rounded border border-slate-700/80 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700"
            title={t('sidebar.newRootFolderTitle')}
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
            aria-label={t('sidebar.filterAria')}
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder={t('sidebar.filterPlaceholder')}
            className="w-full rounded border border-slate-800 bg-slate-950 py-1 pl-7 pr-6 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
          {isFiltering && (
            <button
              type="button"
              onClick={() => setFilterQuery('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-100"
              aria-label={t('sidebar.clearFilterAria')}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        {isFiltering && (
          <div className="mt-1 text-[10px] text-slate-500">
            {t(
              filteredTree.matchedRequestCount === 1
                ? 'sidebar.matchingSingular'
                : 'sidebar.matchingPlural',
              { count: filteredTree.matchedRequestCount },
            )}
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
            placeholder={t('sidebar.newFolderPlaceholder')}
            className="min-w-0 flex-1 rounded border border-blue-500/60 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded p-1 text-emerald-400 hover:bg-slate-800"
            aria-label={t('sidebar.createFolderAria')}
          >
            <Check className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setCreatingFolderParent(undefined)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800"
            aria-label={t('sidebar.cancelFolderCreationAria')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </form>
      )}

      <div
        className="flex-1 space-y-0.5 overflow-y-auto p-2"
        onDragOver={(e) => handleFolderDragOver(e, '')}
        onDragLeave={(e) => {
          if (
            !e.currentTarget.contains(e.relatedTarget as Node | null) &&
            dropTargetFolder === ''
          ) {
            setDropTargetFolder(null);
          }
        }}
        onDrop={(e) => handleFolderDrop(e, '')}
      >
        {draggingRequestPath && getParentFolderRelativePath(draggingRequestPath) !== '' && (
          <div
            onDragOver={(e) => handleFolderDragOver(e, '')}
            onDrop={(e) => handleFolderDrop(e, '')}
            className={`mb-1.5 rounded-md border border-dashed px-2 py-1.5 text-center text-[11px] transition-colors ${
              dropTargetFolder === ''
                ? 'border-blue-400 bg-blue-600/20 text-blue-200'
                : 'border-slate-700 bg-slate-950/60 text-slate-400'
            }`}
          >
            {t('sidebar.dropToRoot')}
          </div>
        )}
        {treeNodes.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
            {t('sidebar.emptyCollectionPrefix')}{' '}
            <span className="text-slate-300">{t('common.new')}</span>{' '}
            {t('sidebar.emptyCollectionSuffix')}
          </div>
        ) : filteredTree.nodes.length === 0 ? (
          <div className="space-y-2 rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
            <p>{t('sidebar.noMatchingRequests', { query: filterQuery.trim() })}</p>
            <button
              type="button"
              onClick={() => setFilterQuery('')}
              className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700"
            >
              {t('sidebar.clearFilter')}
            </button>
          </div>
        ) : (
          filteredTree.nodes.map((node) => renderNode(node, 0))
        )}
      </div>
    </aside>
  );
}

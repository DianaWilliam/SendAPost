import type {
  FolderDto,
  PersistedFolderDto,
  PersistedRequestDto,
  RequestDto,
} from '../ipc/types';

export interface CollectionFolderNode {
  kind: 'folder';
  id: string;
  name: string;
  folderRelativePath: string;
  persistedPath?: string;
  folder?: FolderDto;
  children: CollectionTreeNode[];
}

export interface CollectionRequestNode {
  kind: 'request';
  id: string;
  name: string;
  method: string;
  relativePath: string;
  fileName: string;
  request: RequestDto;
}

export type CollectionTreeNode = CollectionFolderNode | CollectionRequestNode;

const COLLECTIONS_PREFIX = 'collections/';
const REQUEST_EXTENSION = '.request.json';

function normalizeSlashes(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

export function normalizeCollectionFolderPath(folderPath: string | null | undefined): string {
  if (!folderPath) {
    return '';
  }

  let normalized = normalizeSlashes(folderPath.trim());
  if (normalized === 'collections') {
    return '';
  }

  if (normalized.startsWith(COLLECTIONS_PREFIX)) {
    normalized = normalized.slice(COLLECTIONS_PREFIX.length);
  }

  return normalized.replace(/^\/+|\/+$/g, '');
}

export function getParentFolderRelativePath(requestRelativePath: string): string {
  let normalized = normalizeSlashes(requestRelativePath);
  if (normalized.startsWith(COLLECTIONS_PREFIX)) {
    normalized = normalized.slice(COLLECTIONS_PREFIX.length);
  }

  const lastSlash = normalized.lastIndexOf('/');
  return lastSlash <= 0 ? '' : normalized.slice(0, lastSlash);
}

export function getFileNameFromRelativePath(relativePath: string): string {
  const normalized = normalizeSlashes(relativePath);
  const lastSlash = normalized.lastIndexOf('/');
  return lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
}

export function getRequestFileBaseName(requestRelativePath: string): string {
  const fileName = getFileNameFromRelativePath(requestRelativePath);
  if (fileName.toLowerCase().endsWith(REQUEST_EXTENSION)) {
    return fileName.slice(0, fileName.length - REQUEST_EXTENSION.length);
  }
  return fileName;
}

export function slugifySegment(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'folder';
}

function getFolderSegmentName(folderRelativePath: string): string {
  const normalized = normalizeCollectionFolderPath(folderRelativePath);
  if (!normalized) {
    return '';
  }
  const lastSlash = normalized.lastIndexOf('/');
  return lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
}

function getParentDirectoryPath(folderRelativePath: string): string {
  const normalized = normalizeCollectionFolderPath(folderRelativePath);
  const lastSlash = normalized.lastIndexOf('/');
  return lastSlash <= 0 ? '' : normalized.slice(0, lastSlash);
}

function resolveOrderIndex(
  node: CollectionTreeNode,
  orderMap: ReadonlyMap<string, number>,
): number {
  const candidates: string[] = [node.id];

  if (node.kind === 'request') {
    candidates.push(node.relativePath, node.fileName, getRequestFileBaseName(node.relativePath));
  } else {
    const segment = getFolderSegmentName(node.folderRelativePath);
    if (segment) {
      candidates.push(segment);
    }
    candidates.push(node.folderRelativePath);
    if (node.persistedPath) {
      candidates.push(node.persistedPath);
    }
  }

  for (const candidate of candidates) {
    const index = orderMap.get(candidate);
    if (index !== undefined) {
      return index;
    }
  }

  return Number.POSITIVE_INFINITY;
}

function sortChildren(
  children: CollectionTreeNode[],
  itemOrder: readonly string[] | undefined,
): void {
  const orderMap = new Map<string, number>();
  if (itemOrder) {
    itemOrder.forEach((entry, index) => {
      if (entry && !orderMap.has(entry)) {
        orderMap.set(entry, index);
      }
    });
  }

  children.sort((a, b) => {
    const orderA = resolveOrderIndex(a, orderMap);
    const orderB = resolveOrderIndex(b, orderMap);
    if (orderA !== orderB) {
      return orderA - orderB;
    }

    if (a.kind !== b.kind) {
      return a.kind === 'folder' ? -1 : 1;
    }

    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  for (const child of children) {
    if (child.kind === 'folder') {
      sortChildren(child.children, child.folder?.itemOrder);
    }
  }
}

export function buildCollectionTree(
  folders: readonly PersistedFolderDto[],
  requests: readonly PersistedRequestDto[],
): CollectionTreeNode[] {
  const folderMap = new Map<string, CollectionFolderNode>();

  const rootOrderEntry = folders.find(
    (item) => normalizeCollectionFolderPath(item.folder.relativePath) === '',
  );

  const rootChildren: CollectionTreeNode[] = [];

  const ensureFolderNode = (rawFolderPath: string): CollectionFolderNode | null => {
    const normalized = normalizeCollectionFolderPath(rawFolderPath);
    if (!normalized) {
      return null;
    }

    const existing = folderMap.get(normalized);
    if (existing) {
      return existing;
    }

    const segmentName = getFolderSegmentName(normalized);
    const node: CollectionFolderNode = {
      kind: 'folder',
      id: `implicit-folder:${normalized}`,
      name: segmentName,
      folderRelativePath: normalized,
      children: [],
    };
    folderMap.set(normalized, node);

    const parentPath = getParentDirectoryPath(normalized);
    if (!parentPath) {
      rootChildren.push(node);
    } else {
      const parentNode = ensureFolderNode(parentPath);
      if (parentNode) {
        parentNode.children.push(node);
      }
    }

    return node;
  };

  for (const persisted of folders) {
    const normalized = normalizeCollectionFolderPath(persisted.folder.relativePath);
    if (!normalized) {
      continue;
    }

    const node = ensureFolderNode(normalized);
    if (node) {
      node.id = persisted.folder.id;
      node.name = persisted.folder.name;
      node.persistedPath = persisted.relativePath;
      node.folder = persisted.folder;
    }
  }

  for (const persisted of requests) {
    const parentPath = getParentFolderRelativePath(persisted.relativePath);
    const reqNode: CollectionRequestNode = {
      kind: 'request',
      id: persisted.request.id,
      name: persisted.request.name,
      method: (persisted.request.method ?? 'GET').toUpperCase(),
      relativePath: persisted.relativePath,
      fileName: getFileNameFromRelativePath(persisted.relativePath),
      request: persisted.request,
    };

    if (!parentPath) {
      rootChildren.push(reqNode);
    } else {
      const parentNode = ensureFolderNode(parentPath);
      if (parentNode) {
        parentNode.children.push(reqNode);
      } else {
        rootChildren.push(reqNode);
      }
    }
  }

  sortChildren(rootChildren, rootOrderEntry?.folder.itemOrder);
  return rootChildren;
}

export interface FilteredCollectionTree {
  nodes: CollectionTreeNode[];
  matchedRequestCount: number;
  matchedFolderPaths: string[];
}

function countRequestsInNodes(nodes: readonly CollectionTreeNode[]): number {
  let count = 0;
  for (const node of nodes) {
    if (node.kind === 'request') {
      count++;
    } else {
      count += countRequestsInNodes(node.children);
    }
  }
  return count;
}

function matchesRequestQuery(node: CollectionRequestNode, query: string): boolean {
  return (
    node.name.toLowerCase().includes(query) ||
    node.method.toLowerCase().includes(query) ||
    (node.request.urlTemplate ?? '').toLowerCase().includes(query) ||
    node.relativePath.toLowerCase().includes(query)
  );
}

export function collectAllFolderPaths(nodes: readonly CollectionTreeNode[]): string[] {
  const paths: string[] = [];
  const walk = (items: readonly CollectionTreeNode[]) => {
    for (const item of items) {
      if (item.kind === 'folder') {
        paths.push(item.folderRelativePath);
        walk(item.children);
      }
    }
  };
  walk(nodes);
  return paths;
}

export function filterCollectionTree(
  nodes: readonly CollectionTreeNode[],
  rawQuery: string,
): FilteredCollectionTree {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return {
      nodes: [...nodes],
      matchedRequestCount: countRequestsInNodes(nodes),
      matchedFolderPaths: [],
    };
  }

  let matchedRequestCount = 0;
  const matchedFolderPaths: string[] = [];

  const filterList = (items: readonly CollectionTreeNode[]): CollectionTreeNode[] => {
    const result: CollectionTreeNode[] = [];
    for (const item of items) {
      if (item.kind === 'request') {
        if (matchesRequestQuery(item, query)) {
          matchedRequestCount++;
          result.push(item);
        }
        continue;
      }

      const folderNameMatches = item.name.toLowerCase().includes(query);
      if (folderNameMatches) {
        matchedRequestCount += countRequestsInNodes(item.children);
        matchedFolderPaths.push(item.folderRelativePath);
        for (const nested of collectAllFolderPaths(item.children)) {
          matchedFolderPaths.push(nested);
        }
        result.push(item);
        continue;
      }

      const filteredChildren = filterList(item.children);
      if (filteredChildren.length > 0) {
        matchedFolderPaths.push(item.folderRelativePath);
        result.push({
          ...item,
          children: filteredChildren,
        });
      }
    }
    return result;
  };

  return {
    nodes: filterList(nodes),
    matchedRequestCount,
    matchedFolderPaths,
  };
}

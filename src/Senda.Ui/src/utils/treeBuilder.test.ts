import { describe, expect, it } from 'vitest';
import type { PersistedFolderDto, PersistedRequestDto } from '../ipc/types';
import {
  buildCollectionTree,
  collectAllFolderPaths,
  filterCollectionTree,
  getParentFolderRelativePath,
  getRequestFileBaseName,
} from './treeBuilder';

describe('treeBuilder', () => {
  it('extracts parent folder and base file name from request relative paths', () => {
    expect(getParentFolderRelativePath('collections/health.request.json')).toBe('');
    expect(getParentFolderRelativePath('collections/auth/login.request.json')).toBe('auth');
    expect(getParentFolderRelativePath('collections/v1/users/get-user.request.json')).toBe(
      'v1/users',
    );

    expect(getRequestFileBaseName('collections/auth/login.request.json')).toBe('login');
  });

  it('synthesizes implicit intermediate folders when _folder.json is missing', () => {
    const requests: PersistedRequestDto[] = [
      {
        relativePath: 'collections/billing/invoices/list.request.json',
        request: { id: 'req-1', name: 'List Invoices', method: 'GET', urlTemplate: 'https://x' },
      },
    ];

    const tree = buildCollectionTree([], requests);
    expect(tree).toHaveLength(1);
    const billing = tree[0];
    expect(billing.kind).toBe('folder');
    if (billing.kind !== 'folder') return;

    expect(billing.name).toBe('billing');
    expect(billing.folderRelativePath).toBe('billing');
    expect(billing.children).toHaveLength(1);

    const invoices = billing.children[0];
    expect(invoices.kind).toBe('folder');
    if (invoices.kind !== 'folder') return;

    expect(invoices.name).toBe('invoices');
    expect(invoices.folderRelativePath).toBe('billing/invoices');
    expect(invoices.children).toHaveLength(1);
    expect(invoices.children[0].kind).toBe('request');
  });

  it('respects FolderDto.itemOrder and falls back to folders before requests alphabetically', () => {
    const folders: PersistedFolderDto[] = [
      {
        relativePath: 'collections/auth/_folder.json',
        folder: {
          id: 'folder-auth',
          name: 'Auth Flows',
          relativePath: 'auth',
          itemOrder: ['refresh.request.json', 'req-login'],
        },
      },
      {
        relativePath: 'collections/zeta/_folder.json',
        folder: {
          id: 'folder-zeta',
          name: 'Zeta',
          relativePath: 'zeta',
          itemOrder: [],
        },
      },
    ];

    const requests: PersistedRequestDto[] = [
      {
        relativePath: 'collections/alpha.request.json',
        request: { id: 'req-alpha', name: 'Alpha Root', method: 'GET', urlTemplate: '' },
      },
      {
        relativePath: 'collections/auth/login.request.json',
        request: { id: 'req-login', name: 'Login', method: 'POST', urlTemplate: '' },
      },
      {
        relativePath: 'collections/auth/refresh.request.json',
        request: { id: 'req-refresh', name: 'Refresh', method: 'POST', urlTemplate: '' },
      },
      {
        relativePath: 'collections/auth/logout.request.json',
        request: { id: 'req-logout', name: 'Logout', method: 'POST', urlTemplate: '' },
      },
    ];

    const tree = buildCollectionTree(folders, requests);
    expect(tree.map((n) => n.name)).toEqual(['Auth Flows', 'Zeta', 'Alpha Root']);

    const authNode = tree[0];
    if (authNode.kind !== 'folder') throw new Error('Expected folder');
    expect(authNode.children.map((n) => n.name)).toEqual(['Refresh', 'Login', 'Logout']);
  });

  it('filters collection tree by name, HTTP method, URL, and folder name', () => {
    const folders: PersistedFolderDto[] = [
      {
        relativePath: 'collections/auth/_folder.json',
        folder: { id: 'f-auth', name: 'Auth', relativePath: 'auth', itemOrder: [] },
      },
      {
        relativePath: 'collections/orders/_folder.json',
        folder: { id: 'f-orders', name: 'Orders', relativePath: 'orders', itemOrder: [] },
      },
    ];
    const requests: PersistedRequestDto[] = [
      {
        relativePath: 'collections/auth/login.request.json',
        request: { id: 'r1', name: 'Login', method: 'POST', urlTemplate: '{{baseUrl}}/auth/login' },
      },
      {
        relativePath: 'collections/orders/list.request.json',
        request: {
          id: 'r2',
          name: 'List Orders',
          method: 'GET',
          urlTemplate: '{{baseUrl}}/v2/orders',
        },
      },
    ];

    const tree = buildCollectionTree(folders, requests);
    expect(collectAllFolderPaths(tree)).toEqual(['auth', 'orders']);

    const byMethod = filterCollectionTree(tree, 'post');
    expect(byMethod.matchedRequestCount).toBe(1);
    expect(byMethod.nodes).toHaveLength(1);
    expect(byMethod.matchedFolderPaths).toEqual(['auth']);

    const byUrl = filterCollectionTree(tree, '/v2/orders');
    expect(byUrl.matchedRequestCount).toBe(1);
    expect(byUrl.matchedFolderPaths).toEqual(['orders']);

    const byFolder = filterCollectionTree(tree, 'auth');
    expect(byFolder.matchedRequestCount).toBe(1);
    expect(byFolder.nodes[0].name).toBe('Auth');

    const empty = filterCollectionTree(tree, 'does-not-exist');
    expect(empty.matchedRequestCount).toBe(0);
    expect(empty.nodes).toHaveLength(0);
  });
});

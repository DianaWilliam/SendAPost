import { describe, expect, it } from 'vitest';
import type { PersistedFolderDto, PersistedRequestDto } from '../ipc/types';
import {
  buildCollectionTree,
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
});

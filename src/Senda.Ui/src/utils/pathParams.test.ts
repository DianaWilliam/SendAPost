import { describe, expect, it } from 'vitest';
import {
  extractPathParamNames,
  findPathParamMatches,
  syncPathParamsWithUrl,
} from './pathParams';

describe('pathParams utilities', () => {
  it('extracts path params while ignoring scheme, port, query, and fragment', () => {
    expect(
      extractPathParamNames('https://localhost:8080/api/:version/pokemon/:id/:id?q=:ignored#:hash'),
    ).toEqual(['version', 'id']);
  });

  it('supports template baseUrl prefix', () => {
    expect(extractPathParamNames('{{baseUrl}}/pokemon/:id')).toEqual(['id']);
    expect(findPathParamMatches('{{baseUrl}}/pokemon/:id')).toEqual([
      { from: 20, to: 23, name: 'id' },
    ]);
  });

  it('preserves existing values when syncing with updated URL', () => {
    const synced = syncPathParamsWithUrl('{{baseUrl}}/users/:userId/posts/:postId', [
      { key: 'userId', value: '42', enabled: true, description: 'User ID' },
      { key: 'removed', value: '99', enabled: true, description: 'Old' },
    ]);

    expect(synced).toEqual([
      { key: 'userId', value: '42', enabled: true, description: 'User ID' },
      { key: 'postId', value: '', enabled: true, description: '' },
    ]);
  });
});

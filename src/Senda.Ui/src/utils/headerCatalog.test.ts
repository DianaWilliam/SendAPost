import { describe, expect, it } from 'vitest';
import type { PersistedRequestDto } from '../ipc/types';
import { buildHeaderSuggestions, getHeaderValueSuggestions } from './headerCatalog';

function makeReq(id: string, headers: Array<{ key: string; value: string }>): PersistedRequestDto {
  return {
    relativePath: `collections/${id}.request.json`,
    request: {
      id,
      name: id,
      method: 'GET',
      urlTemplate: 'https://api.example.com',
      headers: headers.map((h) => ({ ...h, enabled: true })),
    },
  };
}

describe('headerCatalog', () => {
  it('includes standard headers and merges workspace custom headers', () => {
    const catalog = buildHeaderSuggestions([
      makeReq('r1', [
        { key: 'X-Tenant-Id', value: 'tenant-alpha' },
        { key: 'Content-Type', value: 'application/vnd.api+json' },
        { key: 'Authorization', value: 'Bearer real-secret-123' },
      ]),
    ]);

    const tenant = catalog.find((h) => h.name === 'X-Tenant-Id');
    expect(tenant).toBeDefined();
    expect(tenant?.source).toBe('workspace');
    expect(tenant?.values.map((v) => v.value)).toContain('tenant-alpha');

    const contentTypeValues = getHeaderValueSuggestions('content-type', catalog).map(
      (v) => v.value,
    );
    expect(contentTypeValues).toContain('application/json');
    expect(contentTypeValues).toContain('application/vnd.api+json');

    // Non-template Authorization values must not be leaked into workspace suggestions.
    const authValues = getHeaderValueSuggestions('authorization', catalog).map((v) => v.value);
    expect(authValues).not.toContain('Bearer real-secret-123');
    expect(authValues).toContain('Bearer {{token}}');
  });
});

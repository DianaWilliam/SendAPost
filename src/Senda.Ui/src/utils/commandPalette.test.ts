import { describe, expect, it } from 'vitest';
import { filterAndRankPaletteItems, type CommandPaletteItem } from './commandPalette';

const noop = () => {};

const ITEMS: CommandPaletteItem[] = [
  {
    id: 'r1',
    category: 'request',
    title: 'List Users',
    subtitle: '{{baseUrl}}/users',
    badge: 'GET',
    run: noop,
  },
  {
    id: 'r2',
    category: 'request',
    title: 'Create User',
    subtitle: '{{baseUrl}}/users',
    badge: 'POST',
    run: noop,
  },
  { id: 'e1', category: 'environment', title: 'Production', subtitle: '4 variables', run: noop },
  { id: 'w1', category: 'workspace', title: 'Billing API', subtitle: '/repos/billing', run: noop },
  {
    id: 'c1',
    category: 'command',
    title: 'Toggle Sidebar',
    shortcut: 'Ctrl+B',
    keywords: ['collapse', 'collections'],
    run: noop,
  },
  {
    id: 'c2',
    category: 'command',
    title: 'Open Collection Runner',
    keywords: ['batch'],
    run: noop,
  },
];

describe('commandPalette', () => {
  it('returns items grouped by category when query is empty', () => {
    const result = filterAndRankPaletteItems(ITEMS, '');
    expect(result.map((i) => i.id)).toEqual(['r1', 'r2', 'e1', 'w1', 'c1', 'c2']);
  });

  it('filters strictly to commands when query starts with >', () => {
    const result = filterAndRankPaletteItems(ITEMS, '>');
    expect(result.every((i) => i.category === 'command')).toBe(true);
    expect(result).toHaveLength(2);

    const narrowed = filterAndRankPaletteItems(ITEMS, '> collapse');
    expect(narrowed.map((i) => i.id)).toEqual(['c1']);
  });

  it('ranks title matches above subtitle matches and supports multi-term queries', () => {
    const byMulti = filterAndRankPaletteItems(ITEMS, 'post user');
    expect(byMulti.map((i) => i.id)).toEqual(['r2']);

    const byProd = filterAndRankPaletteItems(ITEMS, 'prod');
    expect(byProd.map((i) => i.id)).toEqual(['e1']);
  });
});

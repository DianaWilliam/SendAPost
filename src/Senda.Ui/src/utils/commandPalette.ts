export type CommandPaletteCategory = 'request' | 'environment' | 'workspace' | 'command';

export interface CommandPaletteItem {
  id: string;
  category: CommandPaletteCategory;
  title: string;
  subtitle?: string;
  badge?: string;
  shortcut?: string;
  active?: boolean;
  dirty?: boolean;
  keywords?: string[];
  run: () => void | Promise<void>;
}

const CATEGORY_ORDER: Record<CommandPaletteCategory, number> = {
  request: 0,
  environment: 1,
  workspace: 2,
  command: 3,
};

function scoreTermAgainstItem(item: CommandPaletteItem, term: string): number {
  const titleLower = item.title.toLowerCase();
  if (titleLower === term) {
    return 100;
  }
  if (titleLower.startsWith(term)) {
    return 80;
  }
  if (titleLower.includes(term)) {
    return 60;
  }

  const badgeLower = item.badge?.toLowerCase() ?? '';
  if (badgeLower === term || badgeLower.startsWith(term)) {
    return 45;
  }

  const subtitleLower = item.subtitle?.toLowerCase() ?? '';
  if (subtitleLower.includes(term)) {
    return 35;
  }

  if (item.keywords?.some((kw) => kw.toLowerCase().includes(term))) {
    return 35;
  }

  return 0;
}

export function filterAndRankPaletteItems(
  items: readonly CommandPaletteItem[],
  rawQuery: string,
): CommandPaletteItem[] {
  const leadingTrimmed = rawQuery.trimStart();
  const commandOnly = leadingTrimmed.startsWith('>');
  const normalizedQuery = (commandOnly ? leadingTrimmed.slice(1) : leadingTrimmed)
    .trim()
    .toLowerCase();

  const pool = commandOnly
    ? items.filter((item) => item.category === 'command')
    : [...items];

  if (!normalizedQuery) {
    return pool.sort((a, b) => CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category]);
  }

  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  const scored: Array<{ item: CommandPaletteItem; score: number }> = [];

  for (const item of pool) {
    let totalScore = 0;
    let allMatched = true;

    for (const term of terms) {
      const termScore = scoreTermAgainstItem(item, term);
      if (termScore === 0) {
        allMatched = false;
        break;
      }
      totalScore += termScore;
    }

    if (allMatched) {
      scored.push({ item, score: totalScore });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    const catDiff = CATEGORY_ORDER[a.item.category] - CATEGORY_ORDER[b.item.category];
    if (catDiff !== 0) {
      return catDiff;
    }
    return a.item.title.localeCompare(b.item.title, undefined, { sensitivity: 'base' });
  });

  return scored.map((entry) => entry.item);
}

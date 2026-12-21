import type { KeyValueEntryDto } from '../ipc/types';

export interface PathParamMatch {
  from: number;
  to: number;
  name: string;
}

function isIdentifierStart(char: string): boolean {
  const code = char.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95;
}

function isIdentifierPart(char: string): boolean {
  const code = char.charCodeAt(0);
  return isIdentifierStart(char) || (code >= 48 && code <= 57) || code === 45;
}

function getPathRange(url: string): { start: number; end: number } | null {
  if (!url) {
    return null;
  }

  const queryIndex = url.indexOf('?');
  const fragmentIndex = url.indexOf('#');
  let pathEnd = url.length;
  if (queryIndex >= 0 && queryIndex < pathEnd) {
    pathEnd = queryIndex;
  }
  if (fragmentIndex >= 0 && fragmentIndex < pathEnd) {
    pathEnd = fragmentIndex;
  }

  const schemeIndex = url.indexOf('://');
  if (schemeIndex >= 0 && schemeIndex < pathEnd) {
    const authorityEnd = url.indexOf('/', schemeIndex + 3);
    if (authorityEnd < 0 || authorityEnd >= pathEnd) {
      return null;
    }
    return { start: authorityEnd, end: pathEnd };
  }

  const firstSlash = url.indexOf('/');
  if (firstSlash < 0 || firstSlash >= pathEnd) {
    return null;
  }

  return { start: firstSlash, end: pathEnd };
}

export function findPathParamMatches(urlTemplate: string): PathParamMatch[] {
  const range = getPathRange(urlTemplate);
  if (!range) {
    return [];
  }

  const matches: PathParamMatch[] = [];
  let i = range.start;
  while (i < range.end) {
    if (urlTemplate[i] === '/' && i + 1 < range.end && urlTemplate[i + 1] === ':') {
      const nameStart = i + 2;
      if (nameStart < range.end && isIdentifierStart(urlTemplate[nameStart])) {
        let nameEnd = nameStart + 1;
        while (nameEnd < range.end && isIdentifierPart(urlTemplate[nameEnd])) {
          nameEnd++;
        }

        if (nameEnd === range.end || urlTemplate[nameEnd] === '/') {
          matches.push({
            from: i + 1,
            to: nameEnd,
            name: urlTemplate.slice(nameStart, nameEnd),
          });
          i = nameEnd;
          continue;
        }
      }
    }
    i++;
  }

  return matches;
}

export function extractPathParamNames(urlTemplate: string): string[] {
  const matches = findPathParamMatches(urlTemplate);
  if (matches.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const names: string[] = [];
  for (const match of matches) {
    if (!seen.has(match.name)) {
      seen.add(match.name);
      names.push(match.name);
    }
  }
  return names;
}

export function syncPathParamsWithUrl(
  urlTemplate: string,
  existing: readonly KeyValueEntryDto[] = [],
): KeyValueEntryDto[] {
  const names = extractPathParamNames(urlTemplate);
  if (names.length === 0) {
    return [];
  }

  const existingByKey = new Map<string, KeyValueEntryDto>();
  for (const entry of existing) {
    const key = entry.key.trim();
    if (key && !existingByKey.has(key)) {
      existingByKey.set(key, entry);
    }
  }

  return names.map((name) => {
    const prev = existingByKey.get(name);
    if (prev) {
      return {
        key: name,
        value: prev.value,
        enabled: prev.enabled !== false,
        description: prev.description ?? '',
      };
    }

    return {
      key: name,
      value: '',
      enabled: true,
      description: '',
    };
  });
}

export function buildPathParamMap(
  pathParams: readonly KeyValueEntryDto[] | undefined,
): ReadonlyMap<string, KeyValueEntryDto> {
  const map = new Map<string, KeyValueEntryDto>();
  if (!pathParams) {
    return map;
  }

  for (const entry of pathParams) {
    const key = entry.key.trim();
    if (key) {
      map.set(key, entry);
    }
  }

  return map;
}

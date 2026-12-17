import type { InspectResponseResultDto } from '../ipc/types';

export function buildCellJsonPath(rowJsonPath: string, relativeJsonPath: string): string {
  if (!relativeJsonPath) {
    return rowJsonPath;
  }
  return `${rowJsonPath}${relativeJsonPath}`;
}

export function sanitizeVariableKey(raw: string): string {
  return raw
    .trim()
    .replace(/\{\{|\}\}/g, '')
    .replace(/[^a-zA-Z0-9_.-]+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '');
}

export function suggestVariableKey(jsonPath: string, fallbackLabel?: string): string {
  const trimmed = jsonPath.trim();
  if (trimmed && trimmed !== '$') {
    const quotedMatch = trimmed.match(/\[['"]([^'"]+)['"]\]\s*$/);
    if (quotedMatch?.[1]) {
      const sanitized = sanitizeVariableKey(quotedMatch[1]);
      if (sanitized) {
        return sanitized;
      }
    }

    const propMatch = trimmed.match(/\.([a-zA-Z_][a-zA-Z0-9_-]*)\s*$/);
    if (propMatch?.[1]) {
      const sanitized = sanitizeVariableKey(propMatch[1]);
      if (sanitized) {
        return sanitized;
      }
    }

    const indexMatch = trimmed.match(/([a-zA-Z_][a-zA-Z0-9_-]*)?\[(-?\d+)\]\s*$/);
    if (indexMatch) {
      const base = indexMatch[1] ? sanitizeVariableKey(indexMatch[1]) : 'item';
      const idx = indexMatch[2].replace('-', 'neg_');
      const combined = sanitizeVariableKey(`${base}_${idx}`);
      if (combined) {
        return combined;
      }
    }
  }

  if (fallbackLabel) {
    const sanitizedFallback = sanitizeVariableKey(fallbackLabel);
    if (sanitizedFallback) {
      return sanitizedFallback;
    }
  }

  return 'extracted_value';
}

export function isValidVariableKey(key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed || trimmed.includes('{{') || trimmed.includes('}}')) {
    return false;
  }
  return /^[a-zA-Z0-9_.-]+$/.test(trimmed);
}

export function getJsonKindBadgeClasses(kind: string): string {
  switch (kind) {
    case 'string':
      return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
    case 'number':
      return 'border-sky-500/30 bg-sky-500/10 text-sky-300';
    case 'boolean':
      return 'border-violet-500/30 bg-violet-500/10 text-violet-300';
    case 'object':
      return 'border-amber-500/30 bg-amber-500/10 text-amber-300';
    case 'array':
      return 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300';
    case 'null':
    default:
      return 'border-slate-700 bg-slate-800/70 text-slate-400';
  }
}

export function formatSourceKindLabel(kind: string): string {
  switch (kind) {
    case 'objectArray':
      return 'Array of Objects';
    case 'primitiveArray':
      return 'Array of Values';
    case 'singleObject':
      return 'Single Object';
    default:
      return kind;
  }
}

export function buildQuickJsonPathExamples(inspection: InspectResponseResultDto | null): string[] {
  const examples: string[] = ['$'];

  if (inspection?.defaultTablePath) {
    const base = inspection.defaultTablePath;
    if (base !== '$') {
      examples.push(base);
    }
    const candidate = inspection.tableCandidates.find((c) => c.path === base);
    if (candidate && candidate.kind !== 'singleObject' && candidate.rowCount > 0) {
      examples.push(`${base}[0]`);
      examples.push(`${base}[*]`);
    }
  } else if (inspection?.rootKind === 'array') {
    examples.push('$[0]');
    examples.push('$[*]');
  } else if (inspection?.rootKind === 'object') {
    examples.push('$.*');
  }

  return Array.from(new Set(examples)).slice(0, 5);
}

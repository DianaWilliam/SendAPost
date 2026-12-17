export const MAX_PRETTY_JSON_BYTES = 1024 * 1024;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }

  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }

  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }

  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) {
    return '0 ms';
  }

  if (ms > 0 && ms < 1) {
    return '< 1 ms';
  }

  if (ms < 1000) {
    return `${Math.round(ms)} ms`;
  }

  return `${(ms / 1000).toFixed(2)} s`;
}

export interface PrettyJsonResult {
  formatted: string;
  isJson: boolean;
  skippedLarge: boolean;
}

export function tryPrettyFormatJson(
  text: string,
  maxBytes: number = MAX_PRETTY_JSON_BYTES,
): PrettyJsonResult {
  if (!text) {
    return { formatted: '', isJson: false, skippedLarge: false };
  }

  if (text.length > maxBytes) {
    return { formatted: text, isJson: false, skippedLarge: true };
  }

  const trimmed = text.trim();
  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) {
    return { formatted: text, isJson: false, skippedLarge: false };
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    return {
      formatted: JSON.stringify(parsed, null, 2),
      isJson: true,
      skippedLarge: false,
    };
  } catch {
    return { formatted: text, isJson: false, skippedLarge: false };
  }
}

export function getMethodBadgeClasses(method: string): string {
  switch (method.trim().toUpperCase()) {
    case 'GET':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    case 'POST':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    case 'PUT':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
    case 'PATCH':
      return 'bg-violet-500/15 text-violet-300 border-violet-500/30';
    case 'DELETE':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
    case 'HEAD':
    case 'OPTIONS':
      return 'bg-slate-500/20 text-slate-300 border-slate-500/30';
    default:
      return 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30';
  }
}

export function getStatusBadgeClasses(statusCode: number): string {
  if (statusCode >= 200 && statusCode < 300) {
    return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  }
  if (statusCode >= 300 && statusCode < 400) {
    return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
  }
  if (statusCode >= 400 && statusCode < 500) {
    return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  }
  if (statusCode >= 500) {
    return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
  }
  return 'bg-slate-700/40 text-slate-200 border-slate-600/40';
}

export function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  return 'An unexpected error occurred.';
}

import {
  IpcErrorCodes,
  RpcClientError,
  type ExtractToRuntimeParams,
  type ExtractToRuntimeResultDto,
  type InspectResponseParams,
  type InspectResponseResultDto,
  type JsonValueKind,
  type ProjectTableParams,
  type ProjectTableResultDto,
  type QueryJsonPathParams,
  type QueryJsonPathResultDto,
  type TabularCellDto,
  type TabularColumnDto,
  type TabularRowDto,
  type TabularSourceCandidateDto,
} from '../types';
import type { MockContext, MockHandlerFn } from './mockContext';

const PREFERRED_ARRAY_NAMES = new Set([
  'data',
  'items',
  'results',
  'records',
  'value',
  'values',
  'rows',
  'entries',
  'content',
  'list',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getMockValueKind(value: unknown): JsonValueKind {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  switch (typeof value) {
    case 'string':
      return 'string';
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    default:
      return 'object';
  }
}

function formatMockRawJson(value: unknown): string {
  const json = JSON.stringify(value) ?? 'null';
  return json.length > 32768 ? `${json.slice(0, 32768)}... [truncated]` : json;
}

function formatMockDisplayValue(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[ ${value.length} items ]`;
  }
  if (isPlainObject(value)) {
    return `{ ${Object.keys(value).length} keys }`;
  }
  return String(value);
}

function createMockCell(value: unknown): TabularCellDto {
  const kind = getMockValueKind(value);
  return {
    kind,
    displayValue: kind === 'null' ? 'null' : formatMockDisplayValue(value),
    rawJson: formatMockRawJson(value),
  };
}

function formatMockPropertySegment(name: string): string {
  return /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(name)
    ? `.${name}`
    : `['${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}']`;
}

function estimateArrayColumns(arr: unknown[]): number {
  if (arr.length === 0) {
    return 0;
  }
  const first = arr[0];
  if (isPlainObject(first)) {
    return Object.keys(first).length;
  }
  return 1;
}

function collectMockTableCandidates(root: unknown): TabularSourceCandidateDto[] {
  const candidates: Array<TabularSourceCandidateDto & { score: number }> = [];

  const pushArray = (path: string, arr: unknown[], name: string, depth: number) => {
    const hasObjects = arr.some((item) => isPlainObject(item));
    const kind = hasObjects ? 'objectArray' : 'primitiveArray';
    const preferredBoost = PREFERRED_ARRAY_NAMES.has(name.toLowerCase()) ? 100 : 0;
    const score =
      (hasObjects ? 1000 : 200) + preferredBoost - depth * 10 + Math.min(arr.length, 50);
    candidates.push({
      path,
      kind,
      rowCount: arr.length,
      estimatedColumns: estimateArrayColumns(arr),
      score,
    });
  };

  if (Array.isArray(root)) {
    pushArray('$', root, '$', 0);
  } else if (isPlainObject(root)) {
    for (const [key, val] of Object.entries(root)) {
      const seg = `$${formatMockPropertySegment(key)}`;
      if (Array.isArray(val)) {
        pushArray(seg, val, key, 1);
      } else if (isPlainObject(val)) {
        for (const [nestedKey, nestedVal] of Object.entries(val)) {
          if (Array.isArray(nestedVal)) {
            pushArray(`${seg}${formatMockPropertySegment(nestedKey)}`, nestedVal, nestedKey, 2);
          }
        }
      }
    }
    candidates.push({
      path: '$',
      kind: 'singleObject',
      rowCount: 1,
      estimatedColumns: Object.keys(root).length,
      score: 100,
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.map(({ score: _score, ...rest }) => rest);
}

function flattenMockObject(
  obj: Record<string, unknown>,
  prefixPath: string,
  depth: number,
  maxDepth: number,
  colMap: Map<string, TabularColumnDto>,
  cells: Map<string, TabularCellDto>,
): void {
  for (const [key, value] of Object.entries(obj)) {
    const relPath = `${prefixPath}${formatMockPropertySegment(key)}`;
    const label = relPath.startsWith('.') ? relPath.slice(1) : relPath;
    if (isPlainObject(value) && depth < maxDepth && Object.keys(value).length > 0) {
      flattenMockObject(value, relPath, depth + 1, maxDepth, colMap, cells);
      continue;
    }

    const kind = getMockValueKind(value);
    if (!colMap.has(relPath)) {
      colMap.set(relPath, {
        key: relPath,
        label,
        relativeJsonPath: relPath,
        dominantKind: kind,
      });
    }
    cells.set(relPath, createMockCell(value));
  }
}

function getMockSortRank(kind: JsonValueKind): number {
  switch (kind) {
    case 'boolean':
      return 1;
    case 'number':
      return 2;
    case 'string':
      return 3;
    case 'array':
      return 4;
    case 'object':
      return 5;
    default:
      return 99;
  }
}

function compareMockCells(a: TabularCellDto, b: TabularCellDto, dir: number): number {
  const aNull = a.kind === 'null';
  const bNull = b.kind === 'null';
  if (aNull && bNull) {
    return 0;
  }
  if (aNull) {
    return 1;
  }
  if (bNull) {
    return -1;
  }

  const rankA = getMockSortRank(a.kind);
  const rankB = getMockSortRank(b.kind);
  if (rankA !== rankB) {
    return (rankA - rankB) * dir;
  }

  if (a.kind === 'number') {
    const numA = Number(a.displayValue);
    const numB = Number(b.displayValue);
    return (numA - numB) * dir;
  }

  return a.displayValue.localeCompare(b.displayValue) * dir;
}

export interface MockMatchNode {
  normalizedPath: string;
  value: unknown;
}

export function evaluateMockJsonPath(
  root: unknown,
  expression: string,
):
  | { isSuccess: true; matches: MockMatchNode[] }
  | { isSuccess: false; errorMessage: string; errorPosition: number } {
  const trimmed = expression.trim();
  if (!trimmed.startsWith('$')) {
    return {
      isSuccess: false,
      errorMessage: "JSONPath expression must start with '$'.",
      errorPosition: 0,
    };
  }

  let current: MockMatchNode[] = [{ normalizedPath: '$', value: root }];
  let i = 1;

  const fail = (msg: string, pos: number) => ({
    isSuccess: false as const,
    errorMessage: msg,
    errorPosition: pos,
  });

  while (i < trimmed.length) {
    if (trimmed.startsWith('..', i)) {
      i += 2;
      if (i >= trimmed.length) {
        return fail("Expected property name or selector after '..'.", i);
      }
      if (trimmed[i] === '*') {
        i++;
        const next: MockMatchNode[] = [];
        const walkAll = (node: MockMatchNode) => {
          if (Array.isArray(node.value)) {
            node.value.forEach((v, idx) => {
              const child = { normalizedPath: `${node.normalizedPath}[${idx}]`, value: v };
              next.push(child);
              walkAll(child);
            });
          } else if (isPlainObject(node.value)) {
            for (const [k, v] of Object.entries(node.value)) {
              const child = {
                normalizedPath: `${node.normalizedPath}${formatMockPropertySegment(k)}`,
                value: v,
              };
              next.push(child);
              walkAll(child);
            }
          }
        };
        current.forEach(walkAll);
        current = next;
        continue;
      }

      const start = i;
      while (i < trimmed.length && /[a-zA-Z0-9_-]/.test(trimmed[i])) {
        i++;
      }
      const targetKey = trimmed.slice(start, i);
      if (!targetKey) {
        return fail('Invalid descendant property selector.', start);
      }
      const next: MockMatchNode[] = [];
      const walkKey = (node: MockMatchNode) => {
        if (Array.isArray(node.value)) {
          node.value.forEach((v, idx) => {
            walkKey({ normalizedPath: `${node.normalizedPath}[${idx}]`, value: v });
          });
        } else if (isPlainObject(node.value)) {
          for (const [k, v] of Object.entries(node.value)) {
            const childPath = `${node.normalizedPath}${formatMockPropertySegment(k)}`;
            if (k === targetKey) {
              next.push({ normalizedPath: childPath, value: v });
            }
            walkKey({ normalizedPath: childPath, value: v });
          }
        }
      };
      current.forEach(walkKey);
      current = next;
      continue;
    }

    if (trimmed[i] === '.') {
      i++;
      if (i >= trimmed.length) {
        return fail("Expected property name or '*' after '.'.", i);
      }
      if (trimmed[i] === '*') {
        i++;
        const next: MockMatchNode[] = [];
        for (const node of current) {
          if (isPlainObject(node.value)) {
            for (const [k, v] of Object.entries(node.value)) {
              next.push({
                normalizedPath: `${node.normalizedPath}${formatMockPropertySegment(k)}`,
                value: v,
              });
            }
          }
        }
        current = next;
        continue;
      }

      const start = i;
      while (i < trimmed.length && /[a-zA-Z0-9_-]/.test(trimmed[i])) {
        i++;
      }
      const prop = trimmed.slice(start, i);
      if (!prop) {
        return fail(`Unexpected character '${trimmed[i]}' after '.'.`, start);
      }
      const next: MockMatchNode[] = [];
      for (const node of current) {
        if (isPlainObject(node.value) && Object.prototype.hasOwnProperty.call(node.value, prop)) {
          next.push({
            normalizedPath: `${node.normalizedPath}${formatMockPropertySegment(prop)}`,
            value: node.value[prop],
          });
        }
      }
      current = next;
      continue;
    }

    if (trimmed[i] === '[') {
      const bracketStart = i;
      i++;
      while (i < trimmed.length && /\s/.test(trimmed[i])) {
        i++;
      }
      if (i >= trimmed.length) {
        return fail("Unclosed '[' selector.", bracketStart);
      }

      if (trimmed[i] === '*') {
        i++;
        while (i < trimmed.length && /\s/.test(trimmed[i])) {
          i++;
        }
        if (trimmed[i] !== ']') {
          return fail("Expected ']' after '*'.", i);
        }
        i++;
        const next: MockMatchNode[] = [];
        for (const node of current) {
          if (Array.isArray(node.value)) {
            for (let idx = 0; idx < node.value.length; idx++) {
              next.push({
                normalizedPath: `${node.normalizedPath}[${idx}]`,
                value: node.value[idx],
              });
            }
          } else if (isPlainObject(node.value)) {
            for (const [k, v] of Object.entries(node.value)) {
              next.push({
                normalizedPath: `${node.normalizedPath}${formatMockPropertySegment(k)}`,
                value: v,
              });
            }
          }
        }
        current = next;
        continue;
      }

      if (trimmed[i] === "'" || trimmed[i] === '"') {
        const quote = trimmed[i];
        i++;
        let key = '';
        let closed = false;
        while (i < trimmed.length) {
          if (trimmed[i] === '\\' && i + 1 < trimmed.length) {
            key += trimmed[i + 1];
            i += 2;
            continue;
          }
          if (trimmed[i] === quote) {
            closed = true;
            i++;
            break;
          }
          key += trimmed[i++];
        }
        if (!closed) {
          return fail('Unterminated quoted property name.', bracketStart);
        }
        while (i < trimmed.length && /\s/.test(trimmed[i])) {
          i++;
        }
        if (trimmed[i] !== ']') {
          return fail("Expected ']' after quoted property name.", i);
        }
        i++;
        const next: MockMatchNode[] = [];
        for (const node of current) {
          if (isPlainObject(node.value) && Object.prototype.hasOwnProperty.call(node.value, key)) {
            next.push({
              normalizedPath: `${node.normalizedPath}${formatMockPropertySegment(key)}`,
              value: node.value[key],
            });
          }
        }
        current = next;
        continue;
      }

      const closeIdx = trimmed.indexOf(']', i);
      if (closeIdx === -1) {
        return fail("Unclosed '[' selector.", bracketStart);
      }
      const inside = trimmed.slice(i, closeIdx).trim();
      i = closeIdx + 1;

      if (/^-?\d+$/.test(inside)) {
        const index = Number(inside);
        const next: MockMatchNode[] = [];
        for (const node of current) {
          if (Array.isArray(node.value)) {
            const resolvedIdx = index < 0 ? node.value.length + index : index;
            if (resolvedIdx >= 0 && resolvedIdx < node.value.length) {
              next.push({
                normalizedPath: `${node.normalizedPath}[${resolvedIdx}]`,
                value: node.value[resolvedIdx],
              });
            }
          }
        }
        current = next;
        continue;
      }

      return fail(`Unsupported bracket selector '${inside}' in mock mode.`, bracketStart);
    }

    return fail(`Unexpected token '${trimmed[i]}' at position ${i}.`, i);
  }

  return { isSuccess: true, matches: current };
}

export function createInspectionHandlers(ctx: MockContext): Record<string, MockHandlerFn> {
  return {
    'response.inspect': (params): InspectResponseResultDto => {
      const input = params as InspectResponseParams;
      const rawBody = ctx.getRequiredResponseBody(input.responseId);
      try {
        const parsed: unknown = JSON.parse(rawBody);
        const candidates = collectMockTableCandidates(parsed);
        return {
          responseId: input.responseId,
          isValidJson: true,
          bodyTruncated: false,
          rootKind: getMockValueKind(parsed),
          errorMessage: null,
          defaultTablePath: candidates[0]?.path ?? null,
          tableCandidates: candidates,
        };
      } catch (error) {
        return {
          responseId: input.responseId,
          isValidJson: false,
          bodyTruncated: false,
          rootKind: null,
          errorMessage: error instanceof Error ? error.message : 'Invalid JSON payload.',
          defaultTablePath: null,
          tableCandidates: [],
        };
      }
    },

    'response.queryJsonPath': (params): QueryJsonPathResultDto => {
      const input = params as QueryJsonPathParams;
      const rawBody = ctx.getRequiredResponseBody(input.responseId);
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        return {
          responseId: input.responseId,
          expression: input.expression,
          isSuccess: false,
          errorMessage: 'Response body is not valid JSON.',
          errorPosition: 0,
          totalMatches: 0,
          truncated: false,
          matches: [],
        };
      }

      const evaluated = evaluateMockJsonPath(parsed, input.expression);
      if (!evaluated.isSuccess) {
        return {
          responseId: input.responseId,
          expression: input.expression,
          isSuccess: false,
          errorMessage: evaluated.errorMessage,
          errorPosition: evaluated.errorPosition,
          totalMatches: 0,
          truncated: false,
          matches: [],
        };
      }

      const maxMatches = Math.max(1, input.maxMatches ?? 200);
      const totalMatches = evaluated.matches.length;
      const sliced = evaluated.matches.slice(0, maxMatches);

      return {
        responseId: input.responseId,
        expression: input.expression,
        isSuccess: true,
        errorMessage: null,
        errorPosition: null,
        totalMatches,
        truncated: totalMatches > maxMatches,
        matches: sliced.map((item) => ({
          normalizedPath: item.normalizedPath,
          kind: getMockValueKind(item.value),
          displayValue: formatMockDisplayValue(item.value),
          rawJson: formatMockRawJson(item.value),
        })),
      };
    },

    'response.projectTable': (params): ProjectTableResultDto => {
      const input = params as ProjectTableParams;
      const rawBody = ctx.getRequiredResponseBody(input.responseId);
      const parsed: unknown = JSON.parse(rawBody);
      const candidates = collectMockTableCandidates(parsed);
      const sourcePath = input.sourcePath?.trim() || candidates[0]?.path || '$';
      const maxFlattenDepth = Math.max(0, Math.min(5, input.maxFlattenDepth ?? 2));
      const offset = Math.max(0, input.offset ?? 0);
      const limit = Math.max(1, Math.min(2000, input.limit ?? 500));

      const evaluated = evaluateMockJsonPath(parsed, sourcePath);
      if (!evaluated.isSuccess) {
        throw new RpcClientError(
          IpcErrorCodes.InvalidParams,
          evaluated.errorMessage ?? `Invalid JSONPath '${sourcePath}'.`,
        );
      }

      let targetNodes: Array<{ path: string; value: unknown }> = [];
      if (evaluated.matches.length === 1 && Array.isArray(evaluated.matches[0].value)) {
        const basePath = evaluated.matches[0].normalizedPath;
        targetNodes = evaluated.matches[0].value.map((item, idx) => ({
          path: `${basePath}[${idx}]`,
          value: item,
        }));
      } else {
        targetNodes = evaluated.matches.map((m) => ({ path: m.normalizedPath, value: m.value }));
      }

      const colMap = new Map<string, TabularColumnDto>();
      const rowMaps: Array<{
        rowIndex: number;
        rowJsonPath: string;
        values: Map<string, TabularCellDto>;
      }> = [];

      for (let i = 0; i < targetNodes.length; i++) {
        const node = targetNodes[i];
        const cells = new Map<string, TabularCellDto>();

        if (isPlainObject(node.value)) {
          flattenMockObject(node.value, '', 0, maxFlattenDepth, colMap, cells);
        } else {
          const key = '$value';
          if (!colMap.has(key)) {
            colMap.set(key, {
              key,
              label: 'Value',
              relativeJsonPath: '',
              dominantKind: getMockValueKind(node.value),
            });
          }
          cells.set(key, createMockCell(node.value));
        }

        rowMaps.push({
          rowIndex: i,
          rowJsonPath: node.path,
          values: cells,
        });
      }

      const columns = Array.from(colMap.values());
      let rows: TabularRowDto[] = rowMaps.map((entry) => ({
        rowIndex: entry.rowIndex,
        rowJsonPath: entry.rowJsonPath,
        cells: columns.map(
          (col) => entry.values.get(col.key) ?? { kind: 'null', displayValue: '', rawJson: null },
        ),
      }));

      const totalRows = rows.length;
      const search = input.search?.trim().toLowerCase();
      if (search) {
        rows = rows.filter((row) =>
          row.cells.some(
            (cell) =>
              cell.displayValue.toLowerCase().includes(search) ||
              (cell.rawJson?.toLowerCase().includes(search) ?? false),
          ),
        );
      }

      if (input.sortColumnKey) {
        const colIdx = columns.findIndex((c) => c.key === input.sortColumnKey);
        if (colIdx >= 0) {
          const dir = input.sortDirection === 'desc' ? -1 : 1;
          rows = [...rows].sort((a, b) => {
            const cmp = compareMockCells(a.cells[colIdx], b.cells[colIdx], dir);
            return cmp !== 0 ? cmp : a.rowIndex - b.rowIndex;
          });
        }
      }

      const filteredRows = rows.length;
      const pagedRows = rows.slice(offset, offset + limit);

      return {
        responseId: input.responseId,
        sourcePath,
        maxFlattenDepth,
        totalRows,
        filteredRows,
        offset,
        limit,
        hasMore: offset + pagedRows.length < filteredRows,
        truncatedRows: false,
        truncatedColumns: false,
        columns,
        rows: pagedRows,
      };
    },

    'response.extractToRuntime': (params): ExtractToRuntimeResultDto => {
      const input = params as ExtractToRuntimeParams;
      const key = input.variableKey?.trim();
      if (!key) {
        throw new RpcClientError(IpcErrorCodes.InvalidParams, 'Variable key cannot be empty.');
      }

      const rawBody = ctx.getRequiredResponseBody(input.responseId);
      const parsed: unknown = JSON.parse(rawBody);
      const evaluated = evaluateMockJsonPath(parsed, input.jsonPath);
      if (!evaluated.isSuccess) {
        throw new RpcClientError(
          IpcErrorCodes.InvalidParams,
          evaluated.errorMessage ?? `Invalid JSONPath '${input.jsonPath}'.`,
        );
      }

      const matchIndex = input.matchIndex ?? 0;
      const match = evaluated.matches[matchIndex];
      if (!match) {
        throw new RpcClientError(
          IpcErrorCodes.NotFound,
          `JSONPath '${input.jsonPath}' produced no match at index ${matchIndex}.`,
        );
      }

      const isSecret = Boolean(input.isSecret);
      const rawValue =
        match.value === null
          ? 'null'
          : typeof match.value === 'string'
            ? match.value
            : typeof match.value === 'number' || typeof match.value === 'boolean'
              ? String(match.value)
              : JSON.stringify(match.value);

      ctx.runtimeVariables.set(key, { value: rawValue, isSecret });

      return {
        variableKey: key,
        extractedPath: match.normalizedPath,
        valueKind: getMockValueKind(match.value),
        valuePreview: isSecret ? '***' : rawValue.slice(0, 120),
        isSecret,
      };
    },
  };
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  columnSizingFeature,
  createColumnHelper,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type SortingState,
  type Updater,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Braces,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  Search,
  Variable,
} from 'lucide-react';
import { sendaClient } from '../../ipc/client';
import {
  IpcErrorCodes,
  RpcClientError,
  type InspectResponseResultDto,
  type ProjectTableResultDto,
  type TabularCellDto,
  type TabularColumnDto,
  type TabularRowDto,
} from '../../ipc/types';
import { useResponseInspectionStore } from '../../state/responseInspectionStore';
import { useUiStore } from '../../state/uiStore';
import { extractErrorMessage } from '../../utils/formatters';
import {
  buildCellJsonPath,
  formatSourceKindLabel,
  getJsonKindBadgeClasses,
  suggestVariableKey,
} from '../../utils/responseInspection';
import { CellJsonPopover, type InspectedCellData } from './CellJsonPopover';
import type { ExtractRuntimeTarget } from './ExtractRuntimeModal';
import { useTranslation } from '../../i18n';

const TABLE_FEATURES = tableFeatures({
  rowSortingFeature,
  columnSizingFeature,
});

const ROW_HEIGHT_PX = 36;
const INDEX_COLUMN_WIDTH = 56;
const CUSTOM_PATH_OPTION = '__custom__';

interface ResponseTableViewProps {
  responseId: string;
  inspection: InspectResponseResultDto;
  onOpenExtract: (target: ExtractRuntimeTarget) => void;
}

function estimateColumnWidth(col: TabularColumnDto): number {
  const headerBased = Math.max(col.label.length * 8 + 44, 130);
  if (col.dominantKind === 'boolean' || col.dominantKind === 'number') {
    return Math.min(Math.max(headerBased, 120), 200);
  }
  if (col.dominantKind === 'object' || col.dominantKind === 'array') {
    return Math.min(Math.max(headerBased, 160), 240);
  }
  return Math.min(Math.max(headerBased, 170), 280);
}

export function ResponseTableView({
  responseId,
  inspection,
  onOpenExtract,
}: ResponseTableViewProps) {
  const { t } = useTranslation();
  const formatCandidateKind = (kind: string): string => {
    if (kind === 'objectArray') return t('response.sourceKindObjectArray');
    if (kind === 'primitiveArray') return t('response.sourceKindPrimitiveArray');
    if (kind === 'singleObject') return t('response.sourceKindSingleObject');
    return formatSourceKindLabel(kind);
  };
  const initialSource = inspection.defaultTablePath ?? inspection.tableCandidates[0]?.path ?? '$';

  const [sourcePath, setSourcePath] = useState(initialSource);
  const [isCustomPathMode, setIsCustomPathMode] = useState(false);
  const [customPathDraft, setCustomPathDraft] = useState(initialSource);
  const [maxFlattenDepth, setMaxFlattenDepth] = useState(2);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sorting, setSorting] = useState<SortingState>([]);
  const [offset, setOffset] = useState(0);
  const [pageSize, setPageSize] = useState(250);

  const [projection, setProjection] = useState<ProjectTableResultDto | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isExpired, setIsExpired] = useState(false);
  const [copiedIndicator, setCopiedIndicator] = useState<string | null>(null);
  const [inspectedCell, setInspectedCell] = useState<InspectedCellData | null>(null);

  const requestSeqRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Debounce global search input before querying backend projection.
  useEffect(() => {
    const timerId = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setOffset(0);
    }, 250);
    return () => window.clearTimeout(timerId);
  }, [searchInput]);

  const activeSort = sorting[0] ?? null;

  useEffect(() => {
    const currentSeq = ++requestSeqRef.current;
    setIsLoading(true);
    setErrorMessage(null);

    void sendaClient.response
      .projectTable({
        responseId,
        sourcePath,
        maxFlattenDepth,
        search: debouncedSearch || null,
        sortColumnKey: activeSort ? activeSort.id : null,
        sortDirection: activeSort?.desc ? 'desc' : 'asc',
        offset,
        limit: pageSize,
      })
      .then((result) => {
        if (requestSeqRef.current !== currentSeq) {
          return;
        }
        setProjection(result);
        setIsExpired(false);
        scrollContainerRef.current?.scrollTo({ top: 0 });
      })
      .catch((error) => {
        if (requestSeqRef.current !== currentSeq) {
          return;
        }
        if (error instanceof RpcClientError && error.code === IpcErrorCodes.NotFound) {
          useResponseInspectionStore.getState().markExpired(responseId);
          setIsExpired(true);
        }
        setErrorMessage(extractErrorMessage(error));
      })
      .finally(() => {
        if (requestSeqRef.current === currentSeq) {
          setIsLoading(false);
        }
      });
  }, [responseId, sourcePath, maxFlattenDepth, debouncedSearch, activeSort, offset, pageSize]);

  const handleSortingChange = useCallback((updater: Updater<SortingState>) => {
    setSorting((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      return next.slice(0, 1);
    });
    setOffset(0);
  }, []);

  const handleCopyText = useCallback(async (text: string, token: string, toastLabel: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndicator(token);
      useUiStore.getState().addToast('info', toastLabel);
      window.setTimeout(() => {
        setCopiedIndicator((curr) => (curr === token ? null : curr));
      }, 1200);
    } catch {
      // Clipboard may be unavailable.
    }
  }, []);

  const columns = useMemo(() => {
    const helper = createColumnHelper<typeof TABLE_FEATURES, TabularRowDto>();
    const defs: Array<ColumnDef<typeof TABLE_FEATURES, TabularRowDto, unknown>> = [
      helper.display({
        id: '__rowIndex',
        size: INDEX_COLUMN_WIDTH,
        header: () => <span className="text-[11px] font-semibold text-slate-500">#</span>,
        cell: (info) => (
          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
            {info.row.original.rowIndex + 1}
          </span>
        ),
      }),
    ];

    const dtoColumns = projection?.columns ?? [];
    dtoColumns.forEach((col, colIndex) => {
      defs.push(
        helper.accessor((row) => row.cells[colIndex], {
          id: col.key,
          size: estimateColumnWidth(col),
          enableSorting: true,
          header: () => (
            <div className="flex min-w-0 items-center justify-between gap-1.5">
              <span
                className="truncate font-mono text-[11px] font-medium text-slate-200"
                title={col.label}
              >
                {col.label}
              </span>
              <span
                className={`shrink-0 rounded border px-1 py-0.2 font-mono text-[9px] ${getJsonKindBadgeClasses(
                  col.dominantKind,
                )}`}
              >
                {col.dominantKind}
              </span>
            </div>
          ),
          cell: (info) => {
            const cell: TabularCellDto = (info.getValue() as TabularCellDto | undefined) ?? {
              kind: 'null',
              displayValue: '',
              rawJson: null,
            };
            const row = info.row.original;
            const cellPath = buildCellJsonPath(row.rowJsonPath, col.relativeJsonPath);
            const copyToken = `${row.rowIndex}:${col.key}`;
            const rawCopyValue =
              cell.kind === 'object' || cell.kind === 'array'
                ? (cell.rawJson ?? cell.displayValue)
                : cell.kind === 'null'
                  ? 'null'
                  : cell.displayValue;

            return (
              <div className="group flex h-full w-full items-center justify-between gap-1.5">
                <div className="min-w-0 flex-1 truncate">
                  {cell.kind === 'null' ? (
                    <span className="font-mono text-[11px] italic text-slate-500">
                      {cell.displayValue || 'null'}
                    </span>
                  ) : cell.kind === 'boolean' ? (
                    <span
                      className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                        cell.displayValue === 'true'
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                      }`}
                    >
                      {cell.displayValue}
                    </span>
                  ) : cell.kind === 'number' ? (
                    <span
                      className="font-mono text-xs text-sky-300 tabular-nums"
                      title={cell.displayValue}
                    >
                      {cell.displayValue}
                    </span>
                  ) : cell.kind === 'object' || cell.kind === 'array' ? (
                    <button
                      type="button"
                      onClick={() =>
                        setInspectedCell({
                          columnLabel: col.label,
                          jsonPath: cellPath,
                          kind: cell.kind,
                          displayValue: cell.displayValue,
                          rawJson: cell.rawJson ?? cell.displayValue,
                        })
                      }
                      className="inline-flex max-w-full items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-200 hover:bg-amber-500/20"
                      title={t('response.tableInspectNestedJson')}
                    >
                      <Braces className="h-3 w-3 shrink-0" />
                      <span className="truncate">{cell.displayValue}</span>
                    </button>
                  ) : (
                    <span className="text-xs text-slate-200" title={cell.displayValue}>
                      {cell.displayValue}
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  <button
                    type="button"
                    title={t('response.tableCopyValue')}
                    onClick={() =>
                      void handleCopyText(
                        rawCopyValue,
                        `val:${copyToken}`,
                        t('response.tableCopiedCell'),
                      )
                    }
                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                  >
                    {copiedIndicator === `val:${copyToken}` ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    title={t('response.tableCopyJsonPath', { path: cellPath })}
                    onClick={() =>
                      void handleCopyText(
                        cellPath,
                        `path:${copyToken}`,
                        t('response.tableCopiedJsonPath', { path: cellPath }),
                      )
                    }
                    className="rounded px-1 py-0.5 font-mono text-[10px] text-slate-400 hover:bg-slate-800 hover:text-blue-300"
                  >
                    {copiedIndicator === `path:${copyToken}` ? '✓' : '$'}
                  </button>
                  <button
                    type="button"
                    title={t('response.tableExtractRuntime')}
                    onClick={() =>
                      onOpenExtract({
                        jsonPath: cellPath,
                        valuePreview: cell.displayValue,
                        valueKind: cell.kind,
                        suggestedKey: suggestVariableKey(cellPath, col.label),
                      })
                    }
                    className="rounded p-1 text-blue-400 hover:bg-blue-500/20 hover:text-blue-200"
                  >
                    <Variable className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          },
        }) as ColumnDef<typeof TABLE_FEATURES, TabularRowDto, unknown>,
      );
    });

    return defs;
  }, [projection?.columns, copiedIndicator, handleCopyText, onOpenExtract, t]);

  const rowsData = projection?.rows ?? [];

  const table = useTable(
    {
      features: TABLE_FEATURES,
      data: rowsData,
      columns,
      manualSorting: true,
      enableMultiSort: false,
      state: {
        sorting,
      },
      onSortingChange: handleSortingChange,
    },
    (state) => ({ sorting: state.sorting }),
  );

  const tableRows = table.getRowModel().rows;

  const rowVirtualizer = useVirtualizer({
    count: tableRows.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => ROW_HEIGHT_PX,
    overscan: 12,
  });

  const handleCandidateSelectChange = (value: string) => {
    if (value === CUSTOM_PATH_OPTION) {
      setIsCustomPathMode(true);
      setCustomPathDraft(sourcePath);
      return;
    }
    setIsCustomPathMode(false);
    setSourcePath(value);
    setCustomPathDraft(value);
    setSorting([]);
    setOffset(0);
  };

  const applyCustomPath = () => {
    const trimmed = customPathDraft.trim();
    if (!trimmed) {
      return;
    }
    setSourcePath(trimmed);
    setSorting([]);
    setOffset(0);
  };

  const totalColumnsWidth = useMemo(() => {
    return table.getHeaderGroups()[0]?.headers.reduce((sum, h) => sum + h.getSize(), 0) ?? 400;
  }, [table, projection?.columns]);

  const filteredRows = projection?.filteredRows ?? 0;
  const totalRows = projection?.totalRows ?? 0;
  const startRow = filteredRows === 0 ? 0 : offset + 1;
  const endRow = offset + (projection?.rows.length ?? 0);
  const canPrev = offset > 0;
  const canNext = Boolean(projection?.hasMore);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 p-2">
        <div className="flex items-center gap-1.5">
          <label htmlFor="table-source-select" className="text-[11px] font-medium text-slate-400">
            {t('response.tableSource')}
          </label>
          <select
            id="table-source-select"
            value={
              isCustomPathMode || !inspection.tableCandidates.some((c) => c.path === sourcePath)
                ? CUSTOM_PATH_OPTION
                : sourcePath
            }
            onChange={(e) => handleCandidateSelectChange(e.target.value)}
            className="max-w-xs rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            {inspection.tableCandidates.map((candidate) => (
              <option key={candidate.path} value={candidate.path}>
                {candidate.path} ({formatCandidateKind(candidate.kind)} · {candidate.rowCount})
              </option>
            ))}
            <option value={CUSTOM_PATH_OPTION}>{t('response.tableCustomJsonPath')}</option>
          </select>
        </div>

        {(isCustomPathMode || !inspection.tableCandidates.some((c) => c.path === sourcePath)) && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              applyCustomPath();
            }}
            className="flex items-center gap-1"
          >
            <input
              type="text"
              value={customPathDraft}
              onChange={(e) => setCustomPathDraft(e.target.value)}
              placeholder="$.data.items[*]"
              aria-label={t('response.tableCustomSourceAria')}
              className="w-48 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
            >
              {t('common.apply')}
            </button>
          </form>
        )}

        <div className="flex items-center gap-1.5">
          <label htmlFor="table-flatten-select" className="text-[11px] font-medium text-slate-400">
            {t('response.tableFlatten')}
          </label>
          <select
            id="table-flatten-select"
            value={maxFlattenDepth}
            onChange={(e) => {
              setMaxFlattenDepth(Number(e.target.value));
              setOffset(0);
            }}
            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            <option value={0}>{t('response.tableDepth', { depth: 0 })}</option>
            <option value={1}>{t('response.tableDepth', { depth: 1 })}</option>
            <option value={2}>{t('response.tableDepth', { depth: 2 })}</option>
            <option value={3}>{t('response.tableDepth', { depth: 3 })}</option>
          </select>
        </div>

        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('response.tableFilterRowsPlaceholder')}
            aria-label={t('response.tableSearchAria')}
            className="w-full rounded border border-slate-700 bg-slate-950 py-1 pr-2.5 pl-8 text-xs text-slate-200 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        {isLoading && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-400" />}
      </div>

      {/* Warning banners */}
      {(inspection.bodyTruncated || projection?.truncatedRows || projection?.truncatedColumns) && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          {inspection.bodyTruncated && <span>{t('response.bodyTruncated')}</span>}
          {projection?.truncatedRows && <span>{t('response.tableTruncatedRows')}</span>}
          {projection?.truncatedColumns && <span>{t('response.tableTruncatedColumns')}</span>}
        </div>
      )}

      {isExpired ? (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200">
          {t('response.expiredCache')}
        </div>
      ) : errorMessage ? (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
          {errorMessage}
        </div>
      ) : null}

      {/* Virtualized Grid */}
      <div
        ref={scrollContainerRef}
        className="min-h-0 flex-1 overflow-auto rounded-lg border border-slate-800 bg-slate-950/80"
      >
        {!projection && isLoading ? (
          <div className="flex h-40 items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
            {t('response.tableProjecting')}
          </div>
        ) : projection && projection.columns.length === 0 ? (
          <div className="flex h-40 items-center justify-center p-6 text-center text-xs text-slate-500">
            {t('response.tableNoColumns', { path: sourcePath })}
          </div>
        ) : (
          <table
            className="grid border-collapse text-left"
            style={{ minWidth: `${totalColumnsWidth}px` }}
          >
            <thead className="sticky top-0 z-10 grid border-b border-slate-800 bg-slate-900">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id} className="flex w-full">
                  {headerGroup.headers.map((header) => {
                    const canSort = header.column.getCanSort();
                    const sortDir = header.column.getIsSorted();
                    return (
                      <th
                        key={header.id}
                        style={{
                          width: `${header.getSize()}px`,
                          minWidth: `${header.getSize()}px`,
                        }}
                        onClick={canSort ? header.column.getToggleSortingHandler() : undefined}
                        className={`flex items-center justify-between gap-1.5 border-r border-slate-800/80 px-2.5 py-2 text-xs select-none last:border-r-0 ${
                          canSort ? 'cursor-pointer hover:bg-slate-800/70' : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <table.FlexRender header={header} />
                        </div>
                        {canSort && (
                          <span className="shrink-0 text-slate-500">
                            {sortDir === 'asc' ? (
                              <ArrowUp className="h-3 w-3 text-blue-400" />
                            ) : sortDir === 'desc' ? (
                              <ArrowDown className="h-3 w-3 text-blue-400" />
                            ) : (
                              <ArrowUpDown className="h-3 w-3 opacity-50" />
                            )}
                          </span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>

            {tableRows.length === 0 ? (
              <tbody className="grid">
                <tr className="flex w-full">
                  <td className="w-full p-6 text-center text-xs text-slate-500">
                    {debouncedSearch
                      ? t('response.tableNoMatchingRows', { query: debouncedSearch })
                      : t('response.tableNoRows')}
                  </td>
                </tr>
              </tbody>
            ) : (
              <tbody
                className="relative grid"
                style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
              >
                {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                  const row = tableRows[virtualRow.index];
                  return (
                    <tr
                      key={row.id}
                      data-index={virtualRow.index}
                      style={{
                        height: `${ROW_HEIGHT_PX}px`,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                      className="absolute top-0 left-0 flex w-full border-b border-slate-800/70 hover:bg-slate-900/70"
                    >
                      {row.getAllCells().map((cell) => (
                        <td
                          key={cell.id}
                          style={{
                            width: `${cell.column.getSize()}px`,
                            minWidth: `${cell.column.getSize()}px`,
                          }}
                          className="flex items-center border-r border-slate-800/50 px-2.5 last:border-r-0"
                        >
                          <table.FlexRender cell={cell} />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            )}
          </table>
        )}
      </div>

      {/* Pagination Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-1.5 text-[11px] text-slate-400">
        <div>
          {t('response.tableShowingPrefix')}{' '}
          <strong className="font-medium text-slate-200">{startRow}</strong>–
          <strong className="font-medium text-slate-200">{endRow}</strong>{' '}
          {t('response.tableShowingOf')}{' '}
          <strong className="font-medium text-slate-200">{filteredRows.toLocaleString()}</strong>{' '}
          {filteredRows !== totalRows && (
            <span>{t('response.tableFilteredFrom', { total: totalRows.toLocaleString() })}</span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span>{t('response.tableRowsPerPage')}</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setOffset(0);
              }}
              aria-label={t('response.tableRowsPerPageAria')}
              className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[11px] text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              <option value={100}>100</option>
              <option value={250}>250</option>
              <option value={500}>500</option>
            </select>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!canPrev || isLoading}
              onClick={() => setOffset(Math.max(0, offset - pageSize))}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              {t('common.prev')}
            </button>
            <button
              type="button"
              disabled={!canNext || isLoading}
              onClick={() => setOffset(offset + pageSize)}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
            >
              {t('common.next')}
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {inspectedCell && (
        <CellJsonPopover
          cell={inspectedCell}
          onClose={() => setInspectedCell(null)}
          onExtract={onOpenExtract}
        />
      )}
    </div>
  );
}

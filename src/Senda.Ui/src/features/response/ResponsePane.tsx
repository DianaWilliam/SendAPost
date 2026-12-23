import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Loader2,
  ShieldAlert,
  Table2,
  Terminal,
  WrapText,
} from 'lucide-react';
import { CodeEditor, type CodeEditorLanguage } from '../../editor/CodeEditor';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useResponseInspectionStore } from '../../state/responseInspectionStore';
import { useSettingsStore } from '../../state/settingsStore';
import {
  formatBytes,
  formatDurationMs,
  getStatusBadgeClasses,
  tryPrettyFormatJson,
} from '../../utils/formatters';
import { ExtractRuntimeModal, type ExtractRuntimeTarget } from './ExtractRuntimeModal';
import { JsonPathExplorerView } from './JsonPathExplorerView';
import { ResponseTableView } from './ResponseTableView';
import { type TranslationKey, useTranslation } from '../../i18n';

const LAYER_LABEL_KEYS: Record<string, TranslationKey> = {
  PathParam: 'variables.layerPathParam',
  Request: 'variables.layerRequest',
  Runtime: 'variables.layerRuntime',
  Dynamic: 'variables.layerDynamic',
  DataFile: 'variables.layerDataFile',
  Environment: 'variables.layerEnvironment',
  Workspace: 'variables.layerWorkspace',
  Global: 'variables.layerGlobal',
  Unresolved: 'variables.layerUnresolved',
};

export function ResponsePane() {
  const { t } = useTranslation();
  const isExecuting = useRequestEditorStore((s) => s.isExecuting);
  const lastResult = useRequestEditorStore((s) => s.lastResult);
  const loadedChunk = useRequestEditorStore((s) => s.loadedChunk);
  const loadedBodyText = useRequestEditorStore((s) => s.loadedBodyText);
  const isLoadingChunk = useRequestEditorStore((s) => s.isLoadingChunk);
  const activeResponseTab = useRequestEditorStore((s) => s.activeResponseTab);
  const setActiveResponseTab = useRequestEditorStore((s) => s.setActiveResponseTab);
  const cancelActiveExecution = useRequestEditorStore((s) => s.cancelActiveExecution);
  const loadResponseBodyChunk = useRequestEditorStore((s) => s.loadResponseBodyChunk);

  const autoFormatResponseJson = useSettingsStore((s) => s.settings.editor.autoFormatResponseJson);
  const wordWrap = useSettingsStore((s) => s.settings.editor.wordWrap);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const [rawView, setRawView] = useState(!autoFormatResponseJson);
  const [copied, setCopied] = useState(false);
  const [extractTarget, setExtractTarget] = useState<ExtractRuntimeTarget | null>(null);

  const summary = lastResult?.outcome === 'success' ? (lastResult.response ?? null) : null;
  const responseId = summary?.responseId ?? null;

  useEffect(() => {
    setRawView(!autoFormatResponseJson);
  }, [autoFormatResponseJson, responseId]);
  const inspectionEntry = useResponseInspectionStore((s) =>
    responseId ? s.entries[responseId] : undefined,
  );
  const ensureInspected = useResponseInspectionStore((s) => s.ensureInspected);

  useEffect(() => {
    setExtractTarget(null);
  }, [responseId]);

  useEffect(() => {
    if (!summary || summary.isBinary) {
      return;
    }
    void ensureInspected(summary.responseId);
  }, [summary, ensureInspected]);

  const inspection = inspectionEntry?.data ?? null;
  const hasValidJson = Boolean(inspection?.isValidJson);
  const hasTableCandidates = hasValidJson && (inspection?.tableCandidates.length ?? 0) > 0;

  useEffect(() => {
    if (!summary) {
      return;
    }
    if (summary.isBinary && (activeResponseTab === 'table' || activeResponseTab === 'jsonpath')) {
      setActiveResponseTab('body');
      return;
    }
    if (
      inspection &&
      !inspection.isValidJson &&
      (activeResponseTab === 'table' || activeResponseTab === 'jsonpath')
    ) {
      setActiveResponseTab('body');
      return;
    }
    if (
      inspection &&
      inspection.isValidJson &&
      inspection.tableCandidates.length === 0 &&
      activeResponseTab === 'table'
    ) {
      setActiveResponseTab('body');
    }
  }, [summary, inspection, activeResponseTab, setActiveResponseTab]);
  const rawBodyText = useMemo(() => {
    if (!summary) {
      return '';
    }
    if (loadedChunk && loadedChunk.responseId === summary.responseId) {
      return loadedBodyText;
    }
    return summary.bodyText ?? '';
  }, [summary, loadedChunk, loadedBodyText]);

  const prettyResult = useMemo(() => {
    return tryPrettyFormatJson(rawBodyText);
  }, [rawBodyText]);

  const displayedBody = rawView ? rawBodyText : prettyResult.formatted;

  const responseLanguage: CodeEditorLanguage = useMemo(() => {
    if (prettyResult.isJson) {
      return 'json';
    }
    const media = (summary?.mediaType ?? summary?.contentType ?? '').toLowerCase();
    if (media.includes('json')) {
      return 'json';
    }
    if (media.includes('xml')) {
      return 'xml';
    }
    return 'text';
  }, [prettyResult.isJson, summary?.mediaType, summary?.contentType]);

  const handleCopyBody = async () => {
    if (!displayedBody) {
      return;
    }
    try {
      await navigator.clipboard.writeText(displayedBody);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
  };

  if (isExecuting) {
    return (
      <section className="flex h-full flex-col items-center justify-center gap-3 bg-slate-950/70 p-6 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-blue-400" />
        <div className="text-sm font-medium text-slate-200">{t('response.executing')}</div>
        <button
          type="button"
          onClick={() => void cancelActiveExecution()}
          className="rounded-md border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
        >
          {t('response.cancelExecution')}
        </button>
      </section>
    );
  }

  if (!lastResult) {
    return (
      <section className="flex h-full flex-col items-center justify-center gap-2 bg-slate-950/70 p-6 text-center">
        <p className="text-sm font-medium text-slate-400">{t('response.emptyTitle')}</p>
        <p className="max-w-xs text-xs text-slate-600">{t('response.emptyDesc')}</p>
      </section>
    );
  }

  if (lastResult.outcome === 'resolutionFailure') {
    const report = lastResult.resolutionReport;
    return (
      <section className="flex h-full flex-col gap-4 overflow-auto bg-slate-950/70 p-5">
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-4">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-amber-200">
                {t('response.resolutionFailed')}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-amber-100/80">
                {lastResult.resolutionError ?? t('response.resolutionFailedDefault')}
              </p>
              {lastResult.resolvedUrlAttempt && (
                <div className="mt-2 rounded bg-slate-950/80 px-2.5 py-1.5 font-mono text-[11px] text-slate-300">
                  {lastResult.resolvedUrlAttempt}
                </div>
              )}
            </div>
          </div>

          {report.unresolvedVariables.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {report.unresolvedVariables.map((name) => (
                <span
                  key={name}
                  className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] text-amber-300"
                >
                  {`{{${name}}}`}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>
    );
  }

  if (lastResult.outcome === 'transportFailure' || !summary) {
    return (
      <section className="flex h-full flex-col gap-4 overflow-auto bg-slate-950/70 p-5">
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-rose-200">
                  {t('response.requestFailed')}
                </h3>
                {lastResult.failure?.kind && (
                  <span className="rounded border border-rose-500/30 bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] text-rose-300">
                    {lastResult.failure.kind}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-rose-100/90">
                {lastResult.failure?.message ?? t('response.unknownTransportFailure')}
              </p>
              {lastResult.failure?.detail && (
                <pre className="mt-2 overflow-auto rounded bg-slate-950/80 p-2.5 font-mono text-[11px] text-slate-300">
                  {lastResult.failure.detail}
                </pre>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  }

  const report = lastResult.resolutionReport;
  const defaultCandidateCount =
    inspection?.tableCandidates.find((c) => c.path === inspection.defaultTablePath)?.rowCount ??
    inspection?.tableCandidates[0]?.rowCount;

  return (
    <section className="flex h-full min-h-0 flex-col bg-slate-950/70">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-md border px-2 py-0.5 font-mono text-xs font-semibold ${getStatusBadgeClasses(
              summary.statusCode,
            )}`}
          >
            {summary.statusCode} {summary.reasonPhrase}
          </span>
          <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-400">
            HTTP/{summary.httpVersion}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-400">
          <span>
            {t('response.ttfb')}{' '}
            <strong className="font-medium text-slate-200">
              {formatDurationMs(summary.metrics.timeToFirstByteMs)}
            </strong>
          </span>
          <span>
            {t('response.total')}{' '}
            <strong className="font-medium text-slate-200">
              {formatDurationMs(summary.metrics.totalDurationMs)}
            </strong>
          </span>
          <span>
            {t('response.size')}{' '}
            <strong className="font-medium text-slate-200">
              {formatBytes(summary.metrics.bodySizeBytes)}
            </strong>
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 pt-1">
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveResponseTab('body')}
            className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
              activeResponseTab === 'body'
                ? 'border-blue-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {t('response.tabBody')}
          </button>
          <button
            type="button"
            disabled={!hasTableCandidates}
            title={
              summary.isBinary
                ? t('response.unavailableBinary')
                : inspection && !inspection.isValidJson
                  ? t('response.notValidJson')
                  : inspection && inspection.tableCandidates.length === 0
                    ? t('response.noTabularStructure')
                    : t('response.viewAsTableTitle')
            }
            onClick={() => setActiveResponseTab('table')}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              activeResponseTab === 'table'
                ? 'border-blue-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Table2 className="h-3.5 w-3.5" />
            <span>
              {t('response.tabTable')}
              {hasTableCandidates && defaultCandidateCount !== undefined
                ? ` (${defaultCandidateCount})`
                : ''}
            </span>
          </button>
          <button
            type="button"
            disabled={!hasValidJson}
            title={
              summary.isBinary
                ? t('response.unavailableBinary')
                : inspection && !inspection.isValidJson
                  ? t('response.notValidJson')
                  : t('response.queryJsonPathTitle')
            }
            onClick={() => setActiveResponseTab('jsonpath')}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              activeResponseTab === 'jsonpath'
                ? 'border-blue-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>{t('response.tabJsonPath')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveResponseTab('headers')}
            className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
              activeResponseTab === 'headers'
                ? 'border-blue-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {t('response.tabHeaders', { count: summary.headers.length })}
          </button>
          <button
            type="button"
            onClick={() => setActiveResponseTab('resolution')}
            className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
              activeResponseTab === 'resolution'
                ? 'border-blue-500 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {t('response.tabResolution', { count: report.resolvedVariables.length })}
          </button>
        </div>

        {activeResponseTab === 'body' && !summary.isBinary && rawBodyText && (
          <div className="flex shrink-0 items-center gap-1.5 pb-1">
            {prettyResult.isJson && (
              <button
                type="button"
                onClick={() => setRawView(!rawView)}
                className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800"
              >
                {rawView ? t('response.pretty') : t('response.raw')}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                void updateSettings((curr) => ({
                  ...curr,
                  editor: { ...curr.editor, wordWrap: !curr.editor.wordWrap },
                }))
              }
              title={t('response.wordWrapTitle')}
              aria-pressed={wordWrap}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] transition-colors ${
                wordWrap
                  ? 'border-blue-500/60 bg-blue-500/15 text-blue-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <WrapText className="h-3 w-3" />
              <span className="hidden sm:inline">{t('response.wordWrap')}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyBody()}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800"
            >
              {copied ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copied ? t('common.copied') : t('common.copy')}
            </button>
          </div>
        )}
      </div>

      <div
        className={`flex min-h-0 flex-1 flex-col ${
          activeResponseTab === 'table' ? 'overflow-hidden p-3' : 'overflow-auto p-4'
        }`}
      >
        {activeResponseTab === 'body' && (
          <>
            {summary.isBinary ? (
              <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-300">
                <p className="font-medium">{t('response.binaryPayload')}</p>
                <p className="mt-1 text-slate-400">
                  {t('response.contentType')}{' '}
                  <code className="text-slate-200">
                    {summary.contentType ?? t('response.unknown')}
                  </code>{' '}
                  • {t('response.size')} {formatBytes(summary.metrics.bodySizeBytes)}
                </p>
              </div>
            ) : summary.bodyOmitted &&
              !(loadedChunk && loadedChunk.responseId === summary.responseId) ? (
              <div className="flex flex-col items-start gap-3 rounded-lg border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-300">
                <p>
                  {t('response.bodyExceedsInline', {
                    size: formatBytes(summary.metrics.bodySizeBytes),
                  })}
                </p>
                <button
                  type="button"
                  disabled={isLoadingChunk}
                  onClick={() => void loadResponseBodyChunk(summary.responseId, 0, 262144)}
                  className="rounded-md bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {isLoadingChunk ? t('response.loadingPreview') : t('response.loadFirstChunk')}
                </button>
              </div>
            ) : displayedBody ? (
              <div className="flex min-h-0 flex-1 flex-col gap-2">
                {summary.bodyTruncated && (
                  <div className="rounded border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
                    {t('response.bodyTruncated')}
                  </div>
                )}
                <CodeEditor
                  value={displayedBody}
                  readOnly
                  language={responseLanguage}
                  documentKey={`${summary.responseId}:${rawView ? 'raw' : 'pretty'}`}
                  minHeight="240px"
                  className="min-h-0 flex-1"
                  ariaLabel={t('response.ariaBody')}
                />
                {loadedChunk &&
                  loadedChunk.responseId === summary.responseId &&
                  loadedChunk.hasMore && (
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs text-slate-300">
                      <span>
                        {t('response.showingChars', {
                          shown: loadedBodyText.length.toLocaleString(),
                          total: loadedChunk.totalLength.toLocaleString(),
                        })}
                      </span>
                      <button
                        type="button"
                        disabled={isLoadingChunk}
                        onClick={() =>
                          void loadResponseBodyChunk(
                            summary.responseId,
                            loadedChunk.offset + loadedChunk.returnedLength,
                            262144,
                            true,
                          )
                        }
                        className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1 font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                      >
                        {isLoadingChunk ? t('common.loading') : t('response.loadMoreChunk')}
                      </button>
                    </div>
                  )}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                {t('response.emptyBody')}
              </div>
            )}
          </>
        )}

        {activeResponseTab === 'table' && (
          <>
            {inspectionEntry?.isLoading && !inspection ? (
              <div className="flex h-40 items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
                {t('response.inspectingJson')}
              </div>
            ) : inspectionEntry?.expired ? (
              <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200">
                {inspectionEntry.error}
              </div>
            ) : inspection && hasTableCandidates ? (
              <ResponseTableView
                key={summary.responseId}
                responseId={summary.responseId}
                inspection={inspection}
                onOpenExtract={setExtractTarget}
              />
            ) : (
              <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                {inspectionEntry?.error ?? t('response.noTabularAvailable')}
              </div>
            )}
          </>
        )}

        {activeResponseTab === 'jsonpath' && (
          <>
            {inspectionEntry?.isLoading && !inspection ? (
              <div className="flex h-40 items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
                {t('response.inspectingJson')}
              </div>
            ) : inspectionEntry?.expired ? (
              <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200">
                {inspectionEntry.error}
              </div>
            ) : inspection && hasValidJson ? (
              <JsonPathExplorerView
                key={summary.responseId}
                responseId={summary.responseId}
                inspection={inspection}
                onOpenExtract={setExtractTarget}
              />
            ) : (
              <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                {inspectionEntry?.error ?? t('response.notValidJsonPeriod')}
              </div>
            )}
          </>
        )}

        {activeResponseTab === 'headers' && (
          <div className="overflow-hidden rounded-lg border border-slate-800">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-900/90 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="w-1/3 px-3 py-2">{t('response.headerCol')}</th>
                  <th className="px-3 py-2">{t('common.value')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 bg-slate-950/50">
                {summary.headers.map((header, idx) => (
                  <tr key={`${header.key}-${idx}`}>
                    <td className="px-3 py-2 font-mono text-slate-300">{header.key}</td>
                    <td className="px-3 py-2 font-mono text-slate-400 break-all">{header.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeResponseTab === 'resolution' && (
          <div className="flex flex-col gap-4">
            {report.resolvedVariables.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                {t('response.noInterpolatedVars')}
              </div>
            ) : (
              <div className="overflow-hidden rounded-lg border border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-slate-900/90 text-[11px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-3 py-2">{t('response.variableCol')}</th>
                      <th className="px-3 py-2">{t('response.layerCol')}</th>
                      <th className="px-3 py-2">{t('response.previewCol')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 bg-slate-950/50">
                    {report.resolvedVariables.map((item) => (
                      <tr key={item.key}>
                        <td className="px-3 py-2 font-mono text-slate-200">{item.key}</td>
                        <td className="px-3 py-2">
                          <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] text-slate-300">
                            {LAYER_LABEL_KEYS[item.sourceLayer]
                              ? t(LAYER_LABEL_KEYS[item.sourceLayer])
                              : item.sourceLayer}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-400">
                          {item.isSecret ? '••••••' : (item.preview ?? '')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {extractTarget && (
        <ExtractRuntimeModal
          responseId={summary.responseId}
          target={extractTarget}
          onClose={() => setExtractTarget(null)}
        />
      )}
    </section>
  );
}

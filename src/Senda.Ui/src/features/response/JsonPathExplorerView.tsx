import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Play,
  Variable,
} from 'lucide-react';
import { sendaClient } from '../../ipc/client';
import {
  IpcErrorCodes,
  RpcClientError,
  type InspectResponseResultDto,
  type QueryJsonPathResultDto,
} from '../../ipc/types';
import { useResponseInspectionStore } from '../../state/responseInspectionStore';
import { useUiStore } from '../../state/uiStore';
import { extractErrorMessage, tryPrettyFormatJson } from '../../utils/formatters';
import {
  buildQuickJsonPathExamples,
  getJsonKindBadgeClasses,
  suggestVariableKey,
} from '../../utils/responseInspection';
import type { ExtractRuntimeTarget } from './ExtractRuntimeModal';
import { useTranslation } from '../../i18n';

interface JsonPathExplorerViewProps {
  responseId: string;
  inspection: InspectResponseResultDto;
  onOpenExtract: (target: ExtractRuntimeTarget) => void;
}

export function JsonPathExplorerView({
  responseId,
  inspection,
  onOpenExtract,
}: JsonPathExplorerViewProps) {
  const { t } = useTranslation();
  const initialExpr = inspection.defaultTablePath ?? '$';

  const [expression, setExpression] = useState(initialExpr);
  const [result, setResult] = useState<QueryJsonPathResultDto | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const [isExpired, setIsExpired] = useState(false);
  const [expandedIndices, setExpandedIndices] = useState<Set<number>>(() => new Set());
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const requestSeqRef = useRef(0);

  const examples = useMemo(() => buildQuickJsonPathExamples(inspection), [inspection]);

  const executeQuery = useCallback(
    async (exprToRun: string) => {
      const trimmed = exprToRun.trim();
      if (!trimmed) {
        return;
      }

      const currentSeq = ++requestSeqRef.current;
      setIsLoading(true);
      setRpcError(null);

      try {
        const res = await sendaClient.response.queryJsonPath({
          responseId,
          expression: trimmed,
          maxMatches: 200,
        });
        if (requestSeqRef.current !== currentSeq) {
          return;
        }
        setResult(res);
        setExpandedIndices(new Set());
        setIsExpired(false);
      } catch (error) {
        if (requestSeqRef.current !== currentSeq) {
          return;
        }
        if (error instanceof RpcClientError && error.code === IpcErrorCodes.NotFound) {
          useResponseInspectionStore.getState().markExpired(responseId);
          setIsExpired(true);
        }
        setRpcError(extractErrorMessage(error));
      } finally {
        if (requestSeqRef.current === currentSeq) {
          setIsLoading(false);
        }
      }
    },
    [responseId],
  );

  useEffect(() => {
    void executeQuery(initialExpr);
  }, [executeQuery, initialExpr]);

  const handleCopy = async (text: string, token: string, toastMessage: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedToken(token);
      useUiStore.getState().addToast('info', toastMessage);
      window.setTimeout(() => {
        setCopiedToken((curr) => (curr === token ? null : curr));
      }, 1200);
    } catch {
      // Clipboard may be unavailable.
    }
  };

  const toggleExpanded = (idx: number) => {
    setExpandedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Query bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void executeQuery(expression);
        }}
        className="flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-900/70 p-2.5"
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={expression}
            onChange={(e) => setExpression(e.target.value)}
            placeholder="$.data[?(@.active == true)].name"
            aria-label={t('response.jsonPathAria')}
            className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isLoading || !expression.trim()}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            {t('common.run')}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-slate-500">{t('response.jsonPathExamples')}</span>
          {examples.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setExpression(ex);
                void executeQuery(ex);
              }}
              className="rounded border border-slate-700/80 bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-slate-300 hover:border-blue-500/50 hover:text-blue-300"
            >
              {ex}
            </button>
          ))}
        </div>
      </form>

      {isExpired ? (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200">
          {t('response.expiredCache')}
        </div>
      ) : rpcError ? (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
          {rpcError}
        </div>
      ) : null}

      {/* Syntax error feedback */}
      {result && !result.isSuccess && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-rose-200">
                {result.errorMessage ?? t('response.jsonPathInvalid')}
              </p>
              {result.errorPosition !== null && result.errorPosition >= 0 && (
                <pre className="mt-2 overflow-auto rounded border border-rose-500/20 bg-slate-950/90 p-2 font-mono text-[11px] text-slate-200">
                  {result.expression}
                  {'\n'}
                  {`${' '.repeat(Math.min(result.errorPosition, result.expression.length))}^`}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Matches */}
      {result && result.isSuccess && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              <strong className="font-medium text-slate-200">
                {result.totalMatches.toLocaleString()}
              </strong>{' '}
              {result.totalMatches === 1
                ? t('response.jsonPathMatchSingular')
                : t('response.jsonPathMatchPlural')}
              {result.truncated && (
                <span className="ml-2 text-amber-300">
                  {t('response.jsonPathShowingFirst', { count: result.matches.length })}
                </span>
              )}
            </span>
          </div>

          {result.matches.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
              {t('response.jsonPathNoNodes')}{' '}
              <code className="text-slate-300">{result.expression}</code>.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {result.matches.map((match, idx) => {
                const isExpanded = expandedIndices.has(idx);
                const prettyRaw = isExpanded
                  ? tryPrettyFormatJson(match.rawJson).formatted || match.rawJson
                  : '';

                return (
                  <div
                    key={`${match.normalizedPath}-${idx}`}
                    className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleExpanded(idx)}
                          aria-label={
                            isExpanded
                              ? t('response.jsonPathCollapseRaw')
                              : t('response.jsonPathExpandRaw')
                          }
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              match.normalizedPath,
                              `p:${idx}`,
                              t('response.jsonPathCopiedPath', { path: match.normalizedPath }),
                            )
                          }
                          title={t('response.jsonPathClickToCopy')}
                          className="truncate font-mono text-xs text-blue-300 hover:underline"
                        >
                          {match.normalizedPath}
                        </button>
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] ${getJsonKindBadgeClasses(
                            match.kind,
                          )}`}
                        >
                          {match.kind}
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              match.rawJson,
                              `v:${idx}`,
                              t('response.jsonPathCopiedJson'),
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800"
                        >
                          {copiedToken === `v:${idx}` ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {t('common.copy')}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenExtract({
                              jsonPath: match.normalizedPath,
                              valuePreview: match.displayValue,
                              valueKind: match.kind,
                              suggestedKey: suggestVariableKey(match.normalizedPath),
                            })
                          }
                          className="inline-flex items-center gap-1 rounded bg-blue-600/85 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-blue-500"
                        >
                          <Variable className="h-3 w-3" />
                          {t('response.jsonPathExtract')}
                        </button>
                      </div>
                    </div>

                    <div className="mt-1.5 pl-6 font-mono text-xs text-slate-300 break-all">
                      {match.displayValue}
                    </div>

                    {isExpanded && (
                      <pre className="mt-2 ml-6 max-h-64 overflow-auto rounded border border-slate-800 bg-slate-950 p-2.5 font-mono text-[11px] leading-relaxed text-slate-200">
                        {prettyRaw}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

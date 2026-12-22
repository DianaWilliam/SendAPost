import { useCallback, useEffect, useState } from 'react';
import { Clock, ExternalLink, Search, Trash2, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { sendaClient } from '../../ipc/client';
import type { HttpHistoryEntryDto } from '../../ipc/types';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useTabsStore } from '../../state/tabsStore';
import { useUiStore } from '../../state/uiStore';
import { extractErrorMessage } from '../../utils/formatters';

export interface HistoryPanelProps {
  open: boolean;
  onClose: () => void;
}

const METHOD_OPTIONS = ['', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export function HistoryPanel({ open, onClose }: HistoryPanelProps) {
  const { t } = useTranslation();
  const [entries, setEntries] = useState<HttpHistoryEntryDto[]>([]);
  const [selected, setSelected] = useState<HttpHistoryEntryDto | null>(null);
  const [search, setSearch] = useState('');
  const [method, setMethod] = useState('');
  const [statusGroup, setStatusGroup] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const openEphemeralDraft = useRequestEditorStore((s) => s.openEphemeralDraft);
  const addToast = useUiStore((s) => s.addToast);

  const loadHistory = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await sendaClient.history.list({
        search: search.trim() || null,
        method: method || null,
        statusGroup,
        limit: 200,
      });
      setEntries(result.entries);
    } catch (error) {
      addToast('error', extractErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [search, method, statusGroup, addToast]);

  useEffect(() => {
    if (open) {
      void loadHistory();
    }
  }, [open, loadHistory]);

  if (!open) {
    return null;
  }

  const handleOpenInTab = (entry: HttpHistoryEntryDto) => {
    const draftId = `hist-${entry.id}`;
    openEphemeralDraft({
      id: draftId,
      name: entry.requestName,
      method: entry.method,
      urlTemplate: entry.resolvedUrl,
      headers: entry.maskedRequestHeaders,
      body: entry.requestBodyPreview
        ? { type: 'raw', content: entry.requestBodyPreview, contentType: 'text/plain' }
        : { type: 'none' },
    });
    useTabsStore.getState().openTab(draftId);
    useUiStore.getState().setActiveView('editor');
    onClose();
  };

  const handleDelete = async (id: string) => {
    try {
      await sendaClient.history.delete({ id });
      setEntries((curr) => curr.filter((e) => e.id !== id));
      if (selected?.id === id) {
        setSelected(null);
      }
    } catch (error) {
      addToast('error', extractErrorMessage(error));
    }
  };

  const handleClear = async () => {
    try {
      await sendaClient.history.clear();
      setEntries([]);
      setSelected(null);
    } catch (error) {
      addToast('error', extractErrorMessage(error));
    }
  };

  return (
    <div
      role="dialog"
      aria-label={t('history.title')}
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-2xl flex-col border-l border-slate-700 bg-slate-900 shadow-2xl"
    >
      <header className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <Clock className="h-4 w-4 text-sky-400" />
          <span>{t('history.title')}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleClear()}
            disabled={entries.length === 0}
            className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 disabled:opacity-40"
          >
            {t('common.clear')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label={t('history.closeAria')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 p-3 text-xs">
        <div className="relative min-w-[160px] flex-1">
          <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('history.searchPlaceholder')}
            className="w-full rounded border border-slate-700 bg-slate-950 py-1 pl-7 pr-2 text-xs text-slate-100"
          />
        </div>
        <select
          value={method}
          onChange={(e) => setMethod(e.target.value)}
          className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
        >
          {METHOD_OPTIONS.map((m) => (
            <option key={m || 'all'} value={m}>
              {m || t('history.allMethods')}
            </option>
          ))}
        </select>
        <select
          value={statusGroup ?? ''}
          onChange={(e) => setStatusGroup(e.target.value ? Number(e.target.value) : null)}
          className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
        >
          <option value="">{t('history.allStatus')}</option>
          <option value="2">2xx</option>
          <option value="3">3xx</option>
          <option value="4">4xx</option>
          <option value="5">5xx</option>
        </select>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-2">
        <div className="divide-y divide-slate-800/80 overflow-y-auto border-r border-slate-800">
          {isLoading && <p className="p-4 text-xs text-slate-500">{t('history.loading')}</p>}
          {!isLoading && entries.length === 0 && (
            <p className="p-4 text-xs text-slate-500">{t('history.empty')}</p>
          )}
          {entries.map((entry) => (
            <div
              key={entry.id}
              onClick={() => setSelected(entry)}
              className={`cursor-pointer p-3 text-xs hover:bg-slate-800/50 ${
                selected?.id === entry.id ? 'bg-slate-800/70' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-semibold text-sky-300">{entry.method}</span>
                <span className="text-[11px] text-slate-400">
                  {entry.statusCode ?? t('history.errorBadge')} • {Math.round(entry.durationMs)}ms
                </span>
              </div>
              <p className="mt-1 truncate font-medium text-slate-200">{entry.requestName}</p>
              <p className="truncate font-mono text-[11px] text-slate-500">{entry.resolvedUrl}</p>
            </div>
          ))}
        </div>

        <div className="space-y-3 overflow-y-auto p-4 text-xs">
          {!selected ? (
            <p className="text-slate-500">{t('history.selectPrompt')}</p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-100">{selected.requestName}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleOpenInTab(selected)}
                    className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-blue-500"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{t('history.openInTab')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(selected.id)}
                    className="rounded border border-slate-700 p-1 text-slate-400 hover:bg-slate-800 hover:text-rose-300"
                    aria-label={t('history.deleteEntryAria')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <p className="break-all rounded bg-slate-950 p-2 font-mono text-[11px] text-slate-300">
                {selected.method} {selected.resolvedUrl}
              </p>
              {selected.errorMessage && (
                <p className="rounded border border-rose-500/30 bg-rose-500/10 p-2 text-rose-300">
                  {selected.errorMessage}
                </p>
              )}
              {selected.maskedRequestHeaders.length > 0 && (
                <div>
                  <h4 className="mb-1 font-semibold text-slate-300">
                    {t('history.requestHeadersMasked')}
                  </h4>
                  <pre className="max-h-32 overflow-auto rounded bg-slate-950 p-2 font-mono text-[11px] text-slate-300">
                    {selected.maskedRequestHeaders.map((h) => `${h.key}: ${h.value}`).join('\n')}
                  </pre>
                </div>
              )}
              {selected.responseBodyPreview && (
                <div>
                  <h4 className="mb-1 font-semibold text-slate-300">
                    {t('history.responsePreview')}
                  </h4>
                  <pre className="max-h-64 overflow-auto rounded bg-slate-950 p-2 font-mono text-[11px] text-slate-300">
                    {selected.responseBodyPreview}
                  </pre>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

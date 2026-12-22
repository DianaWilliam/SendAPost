import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Terminal, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { sendaClient } from '../../ipc/client';
import type { ImportCurlResultDto } from '../../ipc/types';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useTabsStore } from '../../state/tabsStore';
import { useUiStore } from '../../state/uiStore';
import { extractErrorMessage, getMethodBadgeClasses } from '../../utils/formatters';

export function ImportCurlModal() {
  const { t } = useTranslation();
  const isOpen = useUiStore((s) => s.showImportCurlModal);
  const setOpen = useUiStore((s) => s.setShowImportCurlModal);
  const setActiveView = useUiStore((s) => s.setActiveView);
  const addToast = useUiStore((s) => s.addToast);

  const [command, setCommand] = useState('');
  const [preview, setPreview] = useState<ImportCurlResultDto | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setCommand('');
      setPreview(null);
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, setOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const trimmed = command.trim();
    if (!trimmed) {
      setPreview(null);
      return;
    }

    let canceled = false;
    const timer = setTimeout(() => {
      setIsParsing(true);
      void sendaClient.request
        .importCurl({ curlCommand: trimmed })
        .then((res) => {
          if (!canceled) {
            setPreview(res);
          }
        })
        .catch((err) => {
          if (!canceled) {
            setPreview({
              isSuccess: false,
              request: null,
              warnings: [],
              errorMessage: extractErrorMessage(err),
            });
          }
        })
        .finally(() => {
          if (!canceled) {
            setIsParsing(false);
          }
        });
    }, 180);

    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [command, isOpen]);

  if (!isOpen) {
    return null;
  }

  const handleImport = async () => {
    const trimmed = command.trim();
    if (!trimmed) {
      return;
    }

    let result = preview;
    if (!result || isParsing) {
      try {
        result = await sendaClient.request.importCurl({ curlCommand: trimmed });
      } catch (error) {
        addToast('error', extractErrorMessage(error));
        return;
      }
    }

    if (!result.isSuccess || !result.request) {
      setPreview(result);
      return;
    }

    useRequestEditorStore.getState().openEphemeralDraft(result.request, null);
    useTabsStore.getState().openTab(result.request.id);
    setActiveView('editor');
    setOpen(false);
    addToast('success', t('modals.importCurlSuccessToast', { name: result.request.name }));
    if (result.warnings.length > 0) {
      addToast('info', result.warnings[0]);
    }
  };

  const parsedReq = preview?.isSuccess ? preview.request : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setOpen(false);
        }
      }}
    >
      <div
        role="dialog"
        aria-label={t('modals.importCurlAria')}
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Terminal className="h-4 w-4 text-blue-400" />
            {t('modals.importCurlTitle')}
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label={t('modals.importCurlCloseAria')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <p className="text-slate-400">
            {t('modals.importCurlDescPrefix')} <code className="text-slate-200">curl</code>{' '}
            {t('modals.importCurlDescSuffix')}
          </p>

          <textarea
            ref={textareaRef}
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleImport();
              }
            }}
            rows={7}
            spellCheck={false}
            placeholder={`curl -X POST 'https://api.example.com/users' \\\n  -H 'Content-Type: application/json' \\\n  -d '{"name": "Ada"}'`}
            className="w-full rounded-md border border-slate-700 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
          />

          {preview && !preview.isSuccess && preview.errorMessage && (
            <div className="flex items-center gap-2 rounded-md border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-rose-200">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              <span>{preview.errorMessage}</span>
            </div>
          )}

          {parsedReq && (
            <div className="space-y-1.5 rounded-md border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex items-center gap-2">
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getMethodBadgeClasses(
                    parsedReq.method ?? 'GET',
                  )}`}
                >
                  {(parsedReq.method ?? 'GET').toUpperCase()}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-200">
                  {parsedReq.urlTemplate}
                </span>
              </div>
              <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
                <span>
                  {t('modals.importCurlStatsParams', {
                    count: parsedReq.queryParams?.length ?? 0,
                  })}
                </span>
                <span>
                  {t('modals.importCurlStatsHeaders', {
                    count: parsedReq.headers?.length ?? 0,
                  })}
                </span>
                <span>
                  {t('modals.importCurlStatsBody', { type: parsedReq.body?.type ?? 'none' })}
                </span>
              </div>
              {preview && preview.warnings.length > 0 && (
                <div className="space-y-0.5 pt-1 text-[11px] text-amber-300">
                  {preview.warnings.map((w, i) => (
                    <div key={`${i}-${w}`}>• {w}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-300 hover:bg-slate-700"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              disabled={!command.trim() || (preview !== null && !preview.isSuccess)}
              onClick={() => void handleImport()}
              className="rounded-md bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500 disabled:opacity-40"
            >
              {t('modals.importCurlSubmit')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

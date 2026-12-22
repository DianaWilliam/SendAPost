import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Code2, Copy, Eye, EyeOff, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { sendaClient } from '../../ipc/client';
import type { CurlExportMode, CurlShellFormat, ExportCurlResultDto } from '../../ipc/types';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { extractErrorMessage } from '../../utils/formatters';

export function ExportCurlModal() {
  const { t } = useTranslation();
  const isOpen = useUiStore((s) => s.showExportCurlModal);
  const setOpen = useUiStore((s) => s.setShowExportCurlModal);
  const addToast = useUiStore((s) => s.addToast);

  const draft = useRequestEditorStore((s) => s.draft);
  const activeEnvironmentId = useWorkspaceStore((s) => s.workspace?.activeEnvironmentId ?? null);

  const [mode, setMode] = useState<CurlExportMode>('resolved');
  const [format, setFormat] = useState<CurlShellFormat>('bash');
  const [revealSecrets, setRevealSecrets] = useState(false);
  const [result, setResult] = useState<ExportCurlResultDto | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRevealSecrets(false);
      setCopied(false);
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
    if (!isOpen || !draft) {
      return;
    }

    let canceled = false;
    setIsLoading(true);

    void sendaClient.request
      .exportCurl({
        request: draft,
        environmentId: activeEnvironmentId,
        mode,
        format,
        revealSecrets: mode === 'resolved' ? revealSecrets : false,
      })
      .then((res) => {
        if (!canceled) {
          setResult(res);
        }
      })
      .catch((error) => {
        if (!canceled) {
          addToast('error', extractErrorMessage(error));
        }
      })
      .finally(() => {
        if (!canceled) {
          setIsLoading(false);
        }
      });

    return () => {
      canceled = true;
    };
  }, [isOpen, draft, activeEnvironmentId, mode, format, revealSecrets, addToast]);

  if (!isOpen || !draft) {
    return null;
  }

  const handleCopy = async () => {
    if (!result?.command) {
      return;
    }
    try {
      await navigator.clipboard.writeText(result.command);
      setCopied(true);
      addToast('success', t('modals.exportCurlCopiedToast'));
      setTimeout(() => setCopied(false), 1800);
    } catch {
      addToast('error', t('modals.exportCurlCopyFailedToast'));
    }
  };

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
        aria-label={t('modals.exportCurlAria')}
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-100">
            <Code2 className="h-4 w-4 shrink-0 text-blue-400" />
            <span className="truncate">{t('modals.exportCurlTitle', { name: draft.name })}</span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label={t('modals.exportCurlCloseAria')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-md border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setMode('resolved')}
                  className={`rounded px-2.5 py-1 font-medium transition-colors ${
                    mode === 'resolved'
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t('modals.exportCurlResolved')}
                </button>
                <button
                  type="button"
                  onClick={() => setMode('template')}
                  className={`rounded px-2.5 py-1 font-medium transition-colors ${
                    mode === 'template'
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t('modals.exportCurlTemplate', { token: '{{...}}' })}
                </button>
              </div>

              <div className="flex items-center rounded-md border border-slate-700 bg-slate-950 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setFormat('bash')}
                  className={`rounded px-2.5 py-1 font-medium transition-colors ${
                    format === 'bash'
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t('modals.exportCurlBash')}
                </button>
                <button
                  type="button"
                  onClick={() => setFormat('powershell')}
                  className={`rounded px-2.5 py-1 font-medium transition-colors ${
                    format === 'powershell'
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t('modals.exportCurlPowershell')}
                </button>
              </div>
            </div>

            {mode === 'resolved' && (
              <button
                type="button"
                onClick={() => setRevealSecrets((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  revealSecrets
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {revealSecrets ? (
                  <Eye className="h-3.5 w-3.5" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5" />
                )}
                {revealSecrets
                  ? t('modals.exportCurlSecretsRevealed')
                  : t('modals.exportCurlRevealSecrets')}
              </button>
            )}
          </div>

          {mode === 'resolved' && revealSecrets && (
            <div className="flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-950/30 px-3 py-1.5 text-[11px] text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>{t('modals.exportCurlSecretsWarning')}</span>
            </div>
          )}

          <div className="relative overflow-hidden rounded-md border border-slate-800 bg-slate-950">
            <pre className="max-h-72 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-slate-100">
              <code>
                {isLoading && !result ? t('modals.exportCurlGenerating') : (result?.command ?? '')}
              </code>
            </pre>
          </div>

          {result && result.warnings.length > 0 && (
            <div className="space-y-0.5 rounded-md border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-200">
              {result.warnings.map((w, i) => (
                <div key={`${i}-${w}`}>• {w}</div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-300 hover:bg-slate-700"
            >
              {t('common.close')}
            </button>
            <button
              type="button"
              disabled={!result?.command}
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500 disabled:opacity-40"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? t('common.copiedExclaim') : t('common.copy')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

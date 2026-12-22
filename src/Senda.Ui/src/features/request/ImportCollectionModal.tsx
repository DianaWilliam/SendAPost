import { useState } from 'react';
import { AlertTriangle, FileJson, Upload, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { sendaClient } from '../../ipc/client';
import type { PreviewImportResultDto } from '../../ipc/types';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { extractErrorMessage } from '../../utils/formatters';

export interface ImportCollectionModalProps {
  open: boolean;
  onClose: () => void;
  defaultFolderRelativePath?: string | null;
}

export function ImportCollectionModal({
  open,
  onClose,
  defaultFolderRelativePath = null,
}: ImportCollectionModalProps) {
  const { t } = useTranslation();
  const addToast = useUiStore((s) => s.addToast);

  const [format, setFormat] = useState<'auto' | 'postmanV21' | 'openApi3Json'>('auto');
  const [content, setContent] = useState('');
  const [targetFolder, setTargetFolder] = useState(defaultFolderRelativePath ?? '');
  const [importVariablesAsEnv, setImportVariablesAsEnv] = useState(true);
  const [envName, setEnvName] = useState('');
  const [preview, setPreview] = useState<PreviewImportResultDto | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  if (!open) {
    return null;
  }

  const handleFileChange = async (file: File | null) => {
    if (!file) {
      return;
    }

    const text = await file.text();
    setContent(text);
    setPreview(null);
  };

  const handlePreview = async () => {
    if (!content.trim()) {
      addToast('error', t('modals.importCollectionEmptyToast'));
      return;
    }

    setIsBusy(true);
    try {
      const result = await sendaClient.workspace.previewImport({
        content,
        format,
        targetFolderRelativePath: targetFolder.trim() || null,
      });
      setPreview(result);
      if (result.isSuccess && !envName && result.sourceName) {
        setEnvName(result.sourceName);
      }
      if (!result.isSuccess && result.errorMessage) {
        addToast('error', result.errorMessage);
      }
    } catch (error) {
      addToast('error', extractErrorMessage(error));
    } finally {
      setIsBusy(false);
    }
  };

  const handleApply = async () => {
    setIsBusy(true);
    try {
      const result = await sendaClient.workspace.applyImport({
        content,
        format,
        targetFolderRelativePath: targetFolder.trim() || null,
        importVariablesAsEnvironment: importVariablesAsEnv,
        environmentName: envName.trim() || null,
      });

      if (!result.isSuccess) {
        addToast('error', result.errorMessage ?? t('modals.importCollectionFailedToast'));
        return;
      }

      if (result.snapshot) {
        useWorkspaceStore.setState({ workspace: result.snapshot });
      }

      addToast(
        'success',
        t('modals.importCollectionSuccessToast', {
          folders: result.createdFolders,
          requests: result.createdRequests,
        }),
      );
      onClose();
    } catch (error) {
      addToast('error', extractErrorMessage(error));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-label={t('modals.importCollectionTitle')}
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl"
      >
        <header className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <FileJson className="h-4 w-4 text-blue-400" />
            <span>{t('modals.importCollectionTitle')}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label={t('modals.importCollectionCloseAria')}
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium text-slate-300">
                {t('modals.importCollectionFormat')}
              </span>
              <select
                value={format}
                onChange={(e) => {
                  setFormat(e.target.value as 'auto' | 'postmanV21' | 'openApi3Json');
                  setPreview(null);
                }}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
              >
                <option value="auto">{t('modals.importCollectionAuto')}</option>
                <option value="postmanV21">{t('modals.importCollectionPostman')}</option>
                <option value="openApi3Json">{t('modals.importCollectionOpenApi')}</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-300">
                {t('modals.importCollectionTargetFolder')}
              </span>
              <input
                type="text"
                value={targetFolder}
                onChange={(e) => setTargetFolder(e.target.value)}
                placeholder={t('modals.importCollectionTargetPlaceholder')}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-300">
                {t('modals.importCollectionJsonContent')}
              </span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700">
                <Upload className="h-3.5 w-3.5" />
                <span>{t('modals.importCollectionChooseFile')}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            <textarea
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                setPreview(null);
              }}
              rows={7}
              placeholder={t('modals.importCollectionPastePlaceholder')}
              className="w-full rounded border border-slate-700 bg-slate-950 p-2 font-mono text-[11px] text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {preview && preview.isSuccess && (
            <div className="space-y-3 rounded-md border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-100">
                  {preview.sourceName} ({preview.detectedFormat})
                </span>
                <span className="text-[11px] text-slate-400">
                  {t('modals.importCollectionPreviewCounts', {
                    folders: preview.folderCount,
                    requests: preview.requestCount,
                    variables: preview.variableCount,
                  })}
                </span>
              </div>

              {preview.variableCount > 0 && (
                <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-2">
                  <label className="inline-flex items-center gap-2 text-slate-200">
                    <input
                      type="checkbox"
                      checked={importVariablesAsEnv}
                      onChange={(e) => setImportVariablesAsEnv(e.target.checked)}
                      className="rounded border-slate-600 bg-slate-900 accent-blue-500"
                    />
                    <span>{t('modals.importCollectionCreateEnv')}</span>
                  </label>
                  {importVariablesAsEnv && (
                    <input
                      type="text"
                      value={envName}
                      onChange={(e) => setEnvName(e.target.value)}
                      placeholder={t('modals.importCollectionEnvNamePlaceholder')}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
                    />
                  )}
                </div>
              )}

              {preview.slugCollisions.length > 0 && (
                <p className="text-[11px] text-amber-300">
                  {t('modals.importCollectionCollisions', {
                    count: preview.slugCollisions.length,
                  })}
                </p>
              )}

              {preview.warnings.length > 0 && (
                <ul className="space-y-1 border-t border-slate-800 pt-2 text-[11px] text-amber-300">
                  {preview.warnings.map((w, idx) => (
                    <li key={`${w.code}-${idx}`} className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{w.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-slate-800 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={isBusy || !content.trim()}
            onClick={() => void handlePreview()}
            className="rounded border border-blue-500/50 bg-blue-600/20 px-3 py-1.5 text-xs font-medium text-blue-200 hover:bg-blue-600/30 disabled:opacity-50"
          >
            {t('common.preview')}
          </button>
          <button
            type="button"
            disabled={isBusy || !preview?.isSuccess}
            onClick={() => void handleApply()}
            className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {t('modals.importCollectionSubmit')}
          </button>
        </footer>
      </div>
    </div>
  );
}

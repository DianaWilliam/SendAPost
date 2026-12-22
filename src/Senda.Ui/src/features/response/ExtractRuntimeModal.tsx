import { useEffect, useRef, useState } from 'react';
import { Lock, Variable, X } from 'lucide-react';
import { sendaClient } from '../../ipc/client';
import { IpcErrorCodes, RpcClientError } from '../../ipc/types';
import { useResponseInspectionStore } from '../../state/responseInspectionStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { extractErrorMessage } from '../../utils/formatters';
import { getJsonKindBadgeClasses, isValidVariableKey } from '../../utils/responseInspection';
import { useTranslation } from '../../i18n';

export interface ExtractRuntimeTarget {
  jsonPath: string;
  valuePreview: string;
  valueKind?: string;
  suggestedKey: string;
  matchIndex?: number;
}

interface ExtractRuntimeModalProps {
  responseId: string;
  target: ExtractRuntimeTarget;
  onClose: () => void;
}

export function ExtractRuntimeModal({ responseId, target, onClose }: ExtractRuntimeModalProps) {
  const { t } = useTranslation();
  const [jsonPath, setJsonPath] = useState(target.jsonPath);
  const [variableKey, setVariableKey] = useState(target.suggestedKey);
  const [isSecret, setIsSecret] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const keyInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    keyInputRef.current?.focus();
    keyInputRef.current?.select();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSubmitting, onClose]);

  const trimmedKey = variableKey.trim();
  const trimmedPath = jsonPath.trim();
  const isKeyValid = isValidVariableKey(trimmedKey);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!trimmedPath) {
      setErrorMessage(t('response.extractEmptyPath'));
      return;
    }
    if (!isKeyValid) {
      setErrorMessage(t('response.extractInvalidKey'));
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const result = await sendaClient.response.extractToRuntime({
        responseId,
        jsonPath: trimmedPath,
        variableKey: trimmedKey,
        isSecret,
        matchIndex: target.matchIndex ?? 0,
      });

      await useWorkspaceStore.getState().refreshVariables();
      useUiStore.getState().addToast(
        'success',
        t('response.extractToast', {
          token: `{{${result.variableKey}}}`,
          preview: result.valuePreview,
        }),
      );
      onClose();
    } catch (error) {
      if (error instanceof RpcClientError && error.code === IpcErrorCodes.NotFound) {
        const message = extractErrorMessage(error);
        if (
          message.toLowerCase().includes('response') &&
          message.toLowerCase().includes('not found')
        ) {
          useResponseInspectionStore.getState().markExpired(responseId);
        }
        setErrorMessage(message);
      } else {
        setErrorMessage(extractErrorMessage(error));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="extract-runtime-title"
      onClick={() => {
        if (!isSubmitting) {
          onClose();
        }
      }}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-slate-800 bg-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Variable className="h-4 w-4 text-blue-400" />
            <h2 id="extract-runtime-title" className="text-sm font-semibold text-slate-100">
              {t('response.extractTitle')}
            </h2>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label={t('response.extractCloseAria')}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4 p-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="extract-jsonpath-input" className="text-xs font-medium text-slate-300">
              {t('response.extractJsonPathLabel')}
            </label>
            <input
              id="extract-jsonpath-input"
              type="text"
              value={jsonPath}
              onChange={(e) => setJsonPath(e.target.value)}
              className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              placeholder="$.data[0].token"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="extract-variable-key-input"
              className="text-xs font-medium text-slate-300"
            >
              {t('response.extractVarNameLabel')}
            </label>
            <div className="flex items-center gap-2">
              <input
                ref={keyInputRef}
                id="extract-variable-key-input"
                type="text"
                value={variableKey}
                onChange={(e) => setVariableKey(e.target.value)}
                className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                placeholder="access_token"
              />
              {trimmedKey && (
                <span className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-blue-300">
                  {`{{${trimmedKey}}}`}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">
                {t('response.extractValuePreviewLabel')}
              </span>
              {target.valueKind && (
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${getJsonKindBadgeClasses(
                    target.valueKind,
                  )}`}
                >
                  {target.valueKind}
                </span>
              )}
            </div>
            <div className="max-h-24 overflow-auto rounded-md border border-slate-800 bg-slate-950/90 px-3 py-2 font-mono text-[11px] text-slate-300 break-all">
              {target.valuePreview || (
                <span className="italic text-slate-500">{t('common.empty')}</span>
              )}
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={isSecret}
              onChange={(e) => setIsSecret(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-950 text-blue-500 focus:ring-0"
            />
            <Lock className="h-3.5 w-3.5 text-amber-400" />
            <span>{t('response.extractMarkSecret')}</span>
          </label>

          {errorMessage && (
            <div className="rounded-md border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
              {errorMessage}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-800 pt-3">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="rounded-md border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !trimmedKey || !trimmedPath}
              className="rounded-md bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {isSubmitting ? t('response.extractSubmitting') : t('response.extractSubmit')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

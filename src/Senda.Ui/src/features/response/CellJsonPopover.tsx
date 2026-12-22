import { useEffect, useMemo, useState } from 'react';
import { Braces, Check, Copy, Variable, X } from 'lucide-react';
import { tryPrettyFormatJson } from '../../utils/formatters';
import { getJsonKindBadgeClasses, suggestVariableKey } from '../../utils/responseInspection';
import type { ExtractRuntimeTarget } from './ExtractRuntimeModal';
import { useTranslation } from '../../i18n';

export interface InspectedCellData {
  columnLabel: string;
  jsonPath: string;
  kind: string;
  displayValue: string;
  rawJson: string;
}

interface CellJsonPopoverProps {
  cell: InspectedCellData;
  onClose: () => void;
  onExtract: (target: ExtractRuntimeTarget) => void;
}

export function CellJsonPopover({ cell, onClose, onExtract }: CellJsonPopoverProps) {
  const { t } = useTranslation();
  const [copiedPath, setCopiedPath] = useState(false);
  const [copiedValue, setCopiedValue] = useState(false);

  const formattedJson = useMemo(() => {
    return tryPrettyFormatJson(cell.rawJson).formatted || cell.rawJson;
  }, [cell.rawJson]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const copyText = async (text: string, which: 'path' | 'value') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'path') {
        setCopiedPath(true);
        setTimeout(() => setCopiedPath(false), 1400);
      } else {
        setCopiedValue(true);
        setTimeout(() => setCopiedValue(false), 1400);
      }
    } catch {
      // Clipboard may be unavailable.
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={t('response.cellInspectAria', { label: cell.columnLabel })}
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-xl border border-slate-800 bg-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Braces className="h-4 w-4 shrink-0 text-amber-400" />
            <span className="truncate text-sm font-semibold text-slate-100">
              {cell.columnLabel}
            </span>
            <span
              className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] ${getJsonKindBadgeClasses(
                cell.kind,
              )}`}
            >
              {cell.kind}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('response.cellCloseAria')}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/50 px-4 py-2">
          <code
            className="min-w-0 flex-1 truncate font-mono text-[11px] text-blue-300"
            title={cell.jsonPath}
          >
            {cell.jsonPath}
          </code>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void copyText(cell.jsonPath, 'path')}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
            >
              {copiedPath ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {t('response.cellCopyPath')}
            </button>
            <button
              type="button"
              onClick={() => void copyText(formattedJson, 'value')}
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
            >
              {copiedValue ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {t('response.cellCopyJson')}
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onExtract({
                  jsonPath: cell.jsonPath,
                  valuePreview: cell.displayValue,
                  valueKind: cell.kind,
                  suggestedKey: suggestVariableKey(cell.jsonPath, cell.columnLabel),
                });
              }}
              className="inline-flex items-center gap-1 rounded bg-blue-600/90 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-500"
            >
              <Variable className="h-3 w-3" />
              {t('response.jsonPathExtract')}
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto p-4">
          <pre className="whitespace-pre-wrap break-words rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-200">
            {formattedJson}
          </pre>
        </div>
      </div>
    </div>
  );
}

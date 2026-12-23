import { useRef } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { TemplateInput } from '../../editor/TemplateInput';
import type { ValueSuggestionItem } from '../../editor/variableExtension';
import { useTranslation } from '../../i18n';
import type { InspectedVariableDto, KeyValueEntryDto } from '../../ipc/types';
import type { HeaderSuggestion } from '../../utils/headerCatalog';
import { HeaderKeyInput } from './HeaderKeyInput';

interface KeyValueTableProps {
  entries: KeyValueEntryDto[];
  onChange: (nextEntries: KeyValueEntryDto[]) => void;
  variables?: ReadonlyMap<string, InspectedVariableDto>;
  keySuggestions?: ReadonlyArray<HeaderSuggestion>;
  getValueSuggestions?: (key: string) => ReadonlyArray<ValueSuggestionItem>;
  enableTemplateValues?: boolean;
  documentKeyPrefix?: string;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  emptyLabel?: string;
}

export function KeyValueTable({
  entries,
  onChange,
  variables,
  keySuggestions,
  getValueSuggestions,
  enableTemplateValues = false,
  documentKeyPrefix = 'kv',
  keyPlaceholder,
  valuePlaceholder,
  emptyLabel,
}: KeyValueTableProps) {
  const { t } = useTranslation();
  const effectiveKeyPlaceholder = keyPlaceholder ?? t('common.key');
  const effectiveValuePlaceholder = valuePlaceholder ?? t('common.value');
  const effectiveEmptyLabel = emptyLabel ?? t('common.noEntriesConfigured');
  const rowIdsRef = useRef<WeakMap<KeyValueEntryDto, string>>(new WeakMap());
  const nextRowSeqRef = useRef(1);

  const getRowId = (entry: KeyValueEntryDto): string => {
    const existing = rowIdsRef.current.get(entry);
    if (existing) {
      return existing;
    }
    const created = `kv-row-${nextRowSeqRef.current++}`;
    rowIdsRef.current.set(entry, created);
    return created;
  };

  const handleUpdate = (index: number, patch: Partial<KeyValueEntryDto>) => {
    const current = entries[index];
    const rowId = getRowId(current);
    const updated: KeyValueEntryDto = { ...current, ...patch };
    rowIdsRef.current.set(updated, rowId);

    const next = entries.map((entry, idx) => (idx === index ? updated : entry));
    onChange(next);
  };

  const handleRemove = (index: number) => {
    onChange(entries.filter((_, idx) => idx !== index));
  };

  const handleAdd = () => {
    const fresh: KeyValueEntryDto = { key: '', value: '', enabled: true, description: null };
    rowIdsRef.current.set(fresh, `kv-row-${nextRowSeqRef.current++}`);
    onChange([...entries, fresh]);
  };

  return (
    <div className="flex flex-col gap-2">
      {entries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-800 px-3 py-5 text-center text-xs text-slate-500">
          {effectiveEmptyLabel}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-800">
          <table className="w-full table-fixed border-collapse text-left text-xs">
            <thead className="bg-slate-900/90 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="w-9 px-2 py-2 text-center">{t('common.on')}</th>
                <th className="w-[28%] px-2 py-2">{effectiveKeyPlaceholder}</th>
                <th className="px-2 py-2">{effectiveValuePlaceholder}</th>
                <th className="hidden w-[22%] px-2 py-2 sm:table-cell">
                  {t('common.description')}
                </th>
                <th className="w-9 px-2 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 bg-slate-950/50">
              {entries.map((entry, index) => {
                const rowId = getRowId(entry);
                return (
                  <tr key={rowId} className="hover:bg-slate-900/40">
                    <td className="px-2 py-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={entry.enabled !== false}
                        onChange={(e) => handleUpdate(index, { enabled: e.target.checked })}
                        className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 accent-blue-500"
                        aria-label={t('common.enableRowAria', { index: index + 1 })}
                      />
                    </td>
                    <td className="min-w-0 overflow-hidden px-1.5 py-1.5">
                      {keySuggestions ? (
                        <HeaderKeyInput
                          value={entry.key}
                          onChange={(nextKey) => handleUpdate(index, { key: nextKey })}
                          suggestions={keySuggestions}
                          placeholder={effectiveKeyPlaceholder}
                          ariaLabel={t('common.rowAria', {
                            label: effectiveKeyPlaceholder,
                            index: index + 1,
                          })}
                          className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                        />
                      ) : (
                        <input
                          type="text"
                          value={entry.key}
                          title={entry.key || undefined}
                          onChange={(e) => handleUpdate(index, { key: e.target.value })}
                          placeholder={effectiveKeyPlaceholder}
                          spellCheck={false}
                          className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                        />
                      )}
                    </td>
                    <td className="min-w-0 overflow-hidden px-1.5 py-1.5">
                      {enableTemplateValues ? (
                        <TemplateInput
                          value={entry.value}
                          onChange={(nextValue) => handleUpdate(index, { value: nextValue })}
                          variables={variables}
                          valueSuggestions={getValueSuggestions?.(entry.key)}
                          documentKey={`${documentKeyPrefix}:${rowId}`}
                          placeholder={effectiveValuePlaceholder}
                          ariaLabel={t('common.rowAria', {
                            label: effectiveValuePlaceholder,
                            index: index + 1,
                          })}
                          variant="bare"
                        />
                      ) : (
                        <input
                          type="text"
                          value={entry.value}
                          title={entry.value || undefined}
                          onChange={(e) => handleUpdate(index, { value: e.target.value })}
                          placeholder={effectiveValuePlaceholder}
                          spellCheck={false}
                          className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                        />
                      )}
                    </td>
                    <td className="hidden min-w-0 overflow-hidden px-1.5 py-1.5 sm:table-cell">
                      <input
                        type="text"
                        value={entry.description ?? ''}
                        title={entry.description || undefined}
                        onChange={(e) =>
                          handleUpdate(index, { description: e.target.value || null })
                        }
                        placeholder={t('common.optionalNote')}
                        className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-xs text-slate-400 placeholder:text-slate-600 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                      />
                    </td>
                    <td className="px-1.5 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleRemove(index)}
                        className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                        aria-label={t('common.removeRowAria', { index: index + 1 })}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div>
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700/80 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100"
        >
          <Plus className="h-3.5 w-3.5" />
          {t('common.addRow')}
        </button>
      </div>
    </div>
  );
}

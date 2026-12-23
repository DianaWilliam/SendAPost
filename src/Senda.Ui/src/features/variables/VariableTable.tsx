import { useEffect, useRef, useState } from 'react';
import { Eraser, Eye, EyeOff, Lock, Plus, Trash2 } from 'lucide-react';
import type { VariableItemDto } from '../../ipc/types';
import { useTranslation } from '../../i18n';

interface VariableTableProps {
  variables: VariableItemDto[];
  onChange: (nextVariables: VariableItemDto[]) => void;
  onRevealSecret?: (key: string) => Promise<string | null>;
  scopeKey?: string;
  emptyLabel?: string;
}

function omitRowKey<T>(record: Record<string, T>, rowId: string): Record<string, T> {
  if (!(rowId in record)) {
    return record;
  }

  const copy = { ...record };
  delete copy[rowId];
  return copy;
}

export function VariableTable({
  variables,
  onChange,
  onRevealSecret,
  scopeKey = 'default',
  emptyLabel,
}: VariableTableProps) {
  const { t } = useTranslation();
  const resolvedEmptyLabel = emptyLabel ?? t('variables.tableDefaultEmpty');
  const rowIdsRef = useRef<WeakMap<VariableItemDto, string>>(new WeakMap());
  const nextRowSeqRef = useRef(1);
  const variablesRef = useRef(variables);
  variablesRef.current = variables;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [visibleRowIds, setVisibleRowIds] = useState<Record<string, boolean>>({});
  const [fetchedSecretsByRowId, setFetchedSecretsByRowId] = useState<Record<string, string>>({});
  const [revealingRowId, setRevealingRowId] = useState<string | null>(null);

  useEffect(() => {
    setVisibleRowIds({});
    setFetchedSecretsByRowId({});
    setRevealingRowId(null);
  }, [scopeKey]);

  const getRowId = (item: VariableItemDto): string => {
    const existing = rowIdsRef.current.get(item);
    if (existing) {
      return existing;
    }
    const created = `var-row-${nextRowSeqRef.current++}`;
    rowIdsRef.current.set(item, created);
    return created;
  };

  const updateRow = (index: number, patch: Partial<VariableItemDto>) => {
    const current = variables[index];
    const rowId = getRowId(current);
    const updated: VariableItemDto = { ...current, ...patch };
    rowIdsRef.current.set(updated, rowId);

    const next = variables.map((entry, idx) => (idx === index ? updated : entry));
    onChange(next);
  };

  const removeRow = (index: number) => {
    const current = variables[index];
    const rowId = getRowId(current);
    setVisibleRowIds((prev) => omitRowKey(prev, rowId));
    setFetchedSecretsByRowId((prev) => omitRowKey(prev, rowId));

    onChange(variables.filter((_, idx) => idx !== index));
  };

  const addRow = () => {
    const fresh: VariableItemDto = {
      key: '',
      value: '',
      isSecret: false,
      hasValue: false,
      enabled: true,
      description: null,
    };
    rowIdsRef.current.set(fresh, `var-row-${nextRowSeqRef.current++}`);
    onChange([...variables, fresh]);
  };

  const handleToggleReveal = async (item: VariableItemDto, rowId: string) => {
    if (visibleRowIds[rowId]) {
      setVisibleRowIds((prev) => omitRowKey(prev, rowId));
      return;
    }

    if (item.value !== null || rowId in fetchedSecretsByRowId) {
      setVisibleRowIds((prev) => ({ ...prev, [rowId]: true }));
      return;
    }

    if (!onRevealSecret || !item.key.trim()) {
      return;
    }

    setRevealingRowId(rowId);
    try {
      const secretValue = await onRevealSecret(item.key.trim());
      if (secretValue !== null) {
        setFetchedSecretsByRowId((prev) => ({ ...prev, [rowId]: secretValue }));
        setVisibleRowIds((prev) => ({ ...prev, [rowId]: true }));
      }
    } finally {
      setRevealingRowId((curr) => (curr === rowId ? null : curr));
    }
  };

  const handleToggleSecret = async (
    index: number,
    item: VariableItemDto,
    rowId: string,
    nextSecret: boolean,
  ) => {
    if (nextSecret || item.value !== null) {
      updateRow(index, { isSecret: nextSecret });
      return;
    }

    if (rowId in fetchedSecretsByRowId) {
      const cached = fetchedSecretsByRowId[rowId];
      setFetchedSecretsByRowId((prev) => omitRowKey(prev, rowId));
      updateRow(index, {
        isSecret: false,
        value: cached,
        hasValue: cached.length > 0,
      });
      return;
    }

    if (item.hasValue && onRevealSecret && item.key.trim()) {
      setRevealingRowId(rowId);
      try {
        const secretValue = await onRevealSecret(item.key.trim());
        if (secretValue === null) {
          return;
        }

        const latestVariables = variablesRef.current;
        const latestIndex = latestVariables.findIndex((entry) => getRowId(entry) === rowId);
        if (latestIndex < 0) {
          return;
        }

        const target = latestVariables[latestIndex];
        const updated: VariableItemDto = {
          ...target,
          isSecret: false,
          value: secretValue,
          hasValue: secretValue.length > 0,
        };
        rowIdsRef.current.set(updated, rowId);
        onChangeRef.current(
          latestVariables.map((entry, idx) => (idx === latestIndex ? updated : entry)),
        );
      } finally {
        setRevealingRowId((curr) => (curr === rowId ? null : curr));
      }
      return;
    }

    updateRow(index, {
      isSecret: false,
      value: '',
      hasValue: false,
    });
  };

  const handleClearSecret = (index: number, rowId: string) => {
    setVisibleRowIds((prev) => omitRowKey(prev, rowId));
    setFetchedSecretsByRowId((prev) => omitRowKey(prev, rowId));
    updateRow(index, { value: '', hasValue: false });
  };

  return (
    <div className="flex flex-col gap-2">
      {variables.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-800 px-3 py-6 text-center text-xs text-slate-500">
          {resolvedEmptyLabel}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-800">
          <table className="w-full table-fixed border-collapse text-left text-xs">
            <thead className="bg-slate-900/90 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="w-9 px-2 py-2 text-center">{t('common.on')}</th>
                <th className="w-[26%] px-2 py-2">{t('common.key')}</th>
                <th className="px-2 py-2">{t('common.value')}</th>
                <th className="w-16 px-2 py-2 text-center">{t('variables.secret')}</th>
                <th className="hidden w-[22%] px-2 py-2 md:table-cell">
                  {t('common.description')}
                </th>
                <th className="w-24 px-2 py-2 text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 bg-slate-950/50">
              {variables.map((item, index) => {
                const rowId = getRowId(item);
                const isSecret = Boolean(item.isSecret);
                const isMaskedStored = isSecret && item.value === null && Boolean(item.hasValue);
                const isVisible = Boolean(visibleRowIds[rowId]);
                const displayedValue = isMaskedStored
                  ? (fetchedSecretsByRowId[rowId] ?? '')
                  : (item.value ?? '');
                const canReveal =
                  isSecret &&
                  ((item.value !== null && item.value !== '') ||
                    (Boolean(item.hasValue) &&
                      Boolean(onRevealSecret) &&
                      Boolean(item.key.trim())));
                const canClear = isSecret && (Boolean(item.hasValue) || Boolean(item.value));

                return (
                  <tr key={rowId} className="hover:bg-slate-900/40">
                    <td className="px-2 py-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={item.enabled !== false}
                        onChange={(e) => updateRow(index, { enabled: e.target.checked })}
                        className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 accent-blue-500"
                        aria-label={t('variables.tableEnableAria', { name: item.key || index + 1 })}
                      />
                    </td>

                    <td className="min-w-0 overflow-hidden px-1.5 py-1.5">
                      <input
                        type="text"
                        value={item.key}
                        title={item.key || undefined}
                        onChange={(e) => updateRow(index, { key: e.target.value })}
                        placeholder={t('variables.tableKeyPlaceholder')}
                        spellCheck={false}
                        className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                      />
                    </td>

                    <td className="min-w-0 overflow-hidden px-1.5 py-1.5">
                      <div className="flex min-w-0 items-center gap-1">
                        {isSecret && <Lock className="h-3 w-3 shrink-0 text-violet-400/80" />}
                        <input
                          type={isSecret && !isVisible ? 'password' : 'text'}
                          value={displayedValue}
                          title={isSecret && !isVisible ? undefined : displayedValue || undefined}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setFetchedSecretsByRowId((prev) => omitRowKey(prev, rowId));
                            updateRow(index, {
                              value: nextVal,
                              hasValue: nextVal.length > 0,
                            });
                          }}
                          placeholder={
                            isMaskedStored
                              ? t('variables.tableStoredLocally')
                              : isSecret
                                ? t('variables.tableEnterSecret')
                                : t('common.value')
                          }
                          spellCheck={false}
                          className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                        />
                      </div>
                    </td>

                    <td className="px-2 py-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={isSecret}
                        disabled={revealingRowId === rowId}
                        onChange={(e) =>
                          void handleToggleSecret(index, item, rowId, e.target.checked)
                        }
                        className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 accent-violet-500"
                        aria-label={t('variables.tableSecretAria', { name: item.key || index + 1 })}
                      />
                    </td>

                    <td className="hidden min-w-0 overflow-hidden px-1.5 py-1.5 md:table-cell">
                      <input
                        type="text"
                        value={item.description ?? ''}
                        title={item.description || undefined}
                        onChange={(e) => updateRow(index, { description: e.target.value || null })}
                        placeholder={t('common.optionalNote')}
                        className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-xs text-slate-400 placeholder:text-slate-600 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                      />
                    </td>

                    <td className="px-1.5 py-1.5">
                      <div className="flex items-center justify-end gap-0.5">
                        {isSecret && (
                          <button
                            type="button"
                            disabled={!canReveal || revealingRowId === rowId}
                            onClick={() => void handleToggleReveal(item, rowId)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-30"
                            title={
                              isVisible
                                ? t('variables.tableHideSecret')
                                : t('variables.tableRevealSecret')
                            }
                            aria-label={
                              isVisible
                                ? t('variables.tableHideSecret')
                                : t('variables.tableRevealSecret')
                            }
                          >
                            {isVisible ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}

                        {canClear && (
                          <button
                            type="button"
                            onClick={() => handleClearSecret(index, rowId)}
                            className="rounded p-1 text-slate-400 hover:bg-amber-500/15 hover:text-amber-300"
                            title={t('variables.tableClearSecret')}
                            aria-label={t('variables.tableClearSecret')}
                          >
                            <Eraser className="h-3.5 w-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => removeRow(index)}
                          className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                          title={t('variables.tableRemoveVar')}
                          aria-label={t('variables.tableRemoveVarAria', { index: index + 1 })}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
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
          onClick={addRow}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700/80 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100"
        >
          <Plus className="h-3.5 w-3.5" />
          {t('variables.tableAddVar')}
        </button>
      </div>
    </div>
  );
}

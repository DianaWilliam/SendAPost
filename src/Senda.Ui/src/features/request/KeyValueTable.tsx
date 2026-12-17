import { Plus, Trash2 } from 'lucide-react';
import type { KeyValueEntryDto } from '../../ipc/types';

interface KeyValueTableProps {
  entries: KeyValueEntryDto[];
  onChange: (nextEntries: KeyValueEntryDto[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  emptyLabel?: string;
}

export function KeyValueTable({
  entries,
  onChange,
  keyPlaceholder = 'Key',
  valuePlaceholder = 'Value',
  emptyLabel = 'No entries configured.',
}: KeyValueTableProps) {
  const handleUpdate = (index: number, patch: Partial<KeyValueEntryDto>) => {
    const next = entries.map((entry, idx) => (idx === index ? { ...entry, ...patch } : entry));
    onChange(next);
  };

  const handleRemove = (index: number) => {
    onChange(entries.filter((_, idx) => idx !== index));
  };

  const handleAdd = () => {
    onChange([...entries, { key: '', value: '', enabled: true, description: null }]);
  };

  return (
    <div className="flex flex-col gap-2">
      {entries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-800 px-3 py-5 text-center text-xs text-slate-500">
          {emptyLabel}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-800">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-slate-900/90 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="w-9 px-2 py-2 text-center">On</th>
                <th className="px-2 py-2">{keyPlaceholder}</th>
                <th className="px-2 py-2">{valuePlaceholder}</th>
                <th className="hidden px-2 py-2 sm:table-cell">Description</th>
                <th className="w-9 px-2 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 bg-slate-950/50">
              {entries.map((entry, index) => (
                <tr key={index} className="hover:bg-slate-900/40">
                  <td className="px-2 py-1.5 text-center">
                    <input
                      type="checkbox"
                      checked={entry.enabled !== false}
                      onChange={(e) => handleUpdate(index, { enabled: e.target.checked })}
                      className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 accent-blue-500"
                      aria-label={`Enable row ${index + 1}`}
                    />
                  </td>
                  <td className="px-1.5 py-1.5">
                    <input
                      type="text"
                      value={entry.key}
                      onChange={(e) => handleUpdate(index, { key: e.target.value })}
                      placeholder={keyPlaceholder}
                      spellCheck={false}
                      className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                    />
                  </td>
                  <td className="px-1.5 py-1.5">
                    <input
                      type="text"
                      value={entry.value}
                      onChange={(e) => handleUpdate(index, { value: e.target.value })}
                      placeholder={valuePlaceholder}
                      spellCheck={false}
                      className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                    />
                  </td>
                  <td className="hidden px-1.5 py-1.5 sm:table-cell">
                    <input
                      type="text"
                      value={entry.description ?? ''}
                      onChange={(e) =>
                        handleUpdate(index, { description: e.target.value || null })
                      }
                      placeholder="Optional note"
                      className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-xs text-slate-400 placeholder:text-slate-600 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                    />
                  </td>
                  <td className="px-1.5 py-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => handleRemove(index)}
                      className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                      aria-label={`Remove row ${index + 1}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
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
          Add Row
        </button>
      </div>
    </div>
  );
}

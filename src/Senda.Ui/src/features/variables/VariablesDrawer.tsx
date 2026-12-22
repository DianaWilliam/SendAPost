import { useEffect, useMemo, useState } from 'react';
import { Lock, Plus, Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { type TranslationKey, useTranslation } from '../../i18n';

const LAYER_LABEL_KEYS: Record<string, TranslationKey> = {
  PathParam: 'variables.layerPathParam',
  Request: 'variables.layerRequest',
  Runtime: 'variables.layerRuntime',
  Dynamic: 'variables.layerDynamic',
  DataFile: 'variables.layerDataFile',
  Environment: 'variables.layerEnvironment',
  Workspace: 'variables.layerWorkspace',
  Global: 'variables.layerGlobal',
  Unresolved: 'variables.layerUnresolved',
};

function getLayerBadgeClasses(layer: string): string {
  switch (layer) {
    case 'Runtime':
      return 'border-cyan-500/30 bg-cyan-500/15 text-cyan-300';
    case 'Environment':
      return 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300';
    case 'Workspace':
      return 'border-blue-500/30 bg-blue-500/15 text-blue-300';
    default:
      return 'border-slate-600/40 bg-slate-700/30 text-slate-300';
  }
}

export function VariablesDrawer() {
  const { t } = useTranslation();
  const formatLayer = (layer: string): string => {
    const key = LAYER_LABEL_KEYS[layer];
    return key ? t(key) : layer;
  };
  const showDrawer = useUiStore((s) => s.showVariablesDrawer);
  const setShowDrawer = useUiStore((s) => s.setShowVariablesDrawer);
  const openEnvironmentsModal = useUiStore((s) => s.openEnvironmentsModal);

  const workspace = useWorkspaceStore((s) => s.workspace);
  const inspectedVariables = useWorkspaceStore((s) => s.inspectedVariables);
  const setRuntimeVariable = useWorkspaceStore((s) => s.setRuntimeVariable);
  const removeRuntimeVariable = useWorkspaceStore((s) => s.removeRuntimeVariable);
  const clearRuntimeVariables = useWorkspaceStore((s) => s.clearRuntimeVariables);

  const [runtimeKey, setRuntimeKey] = useState('');
  const [runtimeValue, setRuntimeValue] = useState('');
  const [runtimeSecret, setRuntimeSecret] = useState(false);
  const [filterText, setFilterText] = useState('');

  useEffect(() => {
    if (!showDrawer) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowDrawer(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showDrawer, setShowDrawer]);

  const runtimeEntries = useMemo(() => {
    const vars = inspectedVariables?.variables ?? [];
    return vars
      .map((item) => {
        const runtimeLayer = item.layers.find((entry) => entry.layer === 'Runtime');
        if (!runtimeLayer) {
          return null;
        }
        return {
          key: item.key,
          isSecret: runtimeLayer.isSecret,
          previewValue: runtimeLayer.previewValue,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [inspectedVariables]);

  const filteredVariables = useMemo(() => {
    const vars = inspectedVariables?.variables ?? [];
    const query = filterText.trim().toLowerCase();
    if (!query) {
      return vars;
    }

    return vars.filter(
      (item) =>
        item.key.toLowerCase().includes(query) ||
        item.effectiveLayer.toLowerCase().includes(query) ||
        (!item.isSecret && item.previewValue.toLowerCase().includes(query)),
    );
  }, [inspectedVariables, filterText]);

  if (!showDrawer) {
    return null;
  }

  const handleAddRuntime = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = runtimeKey.trim();
    if (!trimmed) {
      return;
    }

    const ok = await setRuntimeVariable(trimmed, runtimeValue, runtimeSecret);
    if (ok) {
      setRuntimeKey('');
      setRuntimeValue('');
      setRuntimeSecret(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-950/60"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setShowDrawer(false);
        }
      }}
    >
      <aside
        role="dialog"
        aria-label={t('variables.drawerAria')}
        className="flex h-full w-full max-w-md flex-col border-l border-slate-800 bg-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">{t('variables.drawerTitle')}</h2>
            <p className="text-[11px] text-slate-400">{t('variables.precedence')}</p>
          </div>
          <button
            type="button"
            onClick={() => setShowDrawer(false)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label={t('variables.closeDrawerAria')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
          <section className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                {t('variables.runtimeTitle', { count: runtimeEntries.length })}
              </h3>
              {runtimeEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => void clearRuntimeVariables()}
                  className="text-[11px] text-rose-300 hover:underline"
                >
                  {t('variables.clearAll')}
                </button>
              )}
            </div>

            <form onSubmit={(e) => void handleAddRuntime(e)} className="flex flex-col gap-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={runtimeKey}
                  onChange={(e) => setRuntimeKey(e.target.value)}
                  placeholder={t('common.key')}
                  spellCheck={false}
                  className="w-1/2 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
                <input
                  type={runtimeSecret ? 'password' : 'text'}
                  value={runtimeValue}
                  onChange={(e) => setRuntimeValue(e.target.value)}
                  placeholder={t('common.value')}
                  spellCheck={false}
                  className="w-1/2 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                  <input
                    type="checkbox"
                    checked={runtimeSecret}
                    onChange={(e) => setRuntimeSecret(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 accent-violet-500"
                  />
                  {t('variables.secret')}
                </label>

                <button
                  type="submit"
                  disabled={!runtimeKey.trim()}
                  className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40"
                >
                  <Plus className="h-3 w-3" />
                  {t('variables.setRuntime')}
                </button>
              </div>
            </form>

            {runtimeEntries.length > 0 && (
              <div className="mt-3 divide-y divide-slate-800/80 rounded border border-slate-800 bg-slate-900/50">
                {runtimeEntries.map((entry) => (
                  <div
                    key={entry.key}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 font-mono text-slate-200">
                        {entry.isSecret && <Lock className="h-3 w-3 text-violet-400" />}
                        <span className="truncate">{entry.key}</span>
                      </div>
                      <div className="truncate font-mono text-[11px] text-slate-400">
                        {entry.isSecret ? '••••••' : entry.previewValue || t('common.emptyParens')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void removeRuntimeVariable(entry.key)}
                      className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                      aria-label={t('variables.removeRuntimeAria', { key: entry.key })}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="flex flex-1 flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                {t('variables.effectiveScope', { count: filteredVariables.length })}
              </h3>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder={t('variables.filterPlaceholder')}
                className="w-full rounded-md border border-slate-700 bg-slate-950 py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
              />
            </div>

            {filteredVariables.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 p-5 text-center text-xs text-slate-500">
                {t('variables.noMatching')}
              </div>
            ) : (
              <div className="space-y-1.5">
                {filteredVariables.map((item) => {
                  const overridden = item.layers.filter(
                    (entry) => entry.layer !== item.effectiveLayer,
                  );

                  return (
                    <div
                      key={item.key}
                      className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 truncate font-mono font-medium text-slate-100">
                          {item.isSecret && <Lock className="h-3 w-3 shrink-0 text-violet-400" />}
                          {item.key}
                        </span>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${getLayerBadgeClasses(
                            item.effectiveLayer,
                          )}`}
                        >
                          {formatLayer(item.effectiveLayer)}
                        </span>
                      </div>

                      <div className="mt-1 break-all font-mono text-[11px] text-slate-400">
                        {item.isSecret
                          ? item.previewValue || '••••••'
                          : item.previewValue || t('common.emptyParens')}
                      </div>

                      {overridden.length > 0 && (
                        <div className="mt-1.5 border-t border-slate-800/80 pt-1 text-[10px] text-slate-500">
                          {t('variables.overrides')}{' '}
                          {overridden
                            .map(
                              (entry) =>
                                `${formatLayer(entry.layer)} (${entry.isSecret ? '••••••' : entry.previewValue || t('common.empty')})`,
                            )
                            .join(', ')}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="border-t border-slate-800 px-4 py-3">
          <button
            type="button"
            onClick={() => {
              setShowDrawer(false);
              openEnvironmentsModal(workspace ? 'environments' : 'global');
            }}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {t('variables.manageEnvsGlobals')}
          </button>
        </div>
      </aside>
    </div>
  );
}

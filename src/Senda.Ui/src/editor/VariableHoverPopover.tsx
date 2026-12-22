import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Eye, EyeOff, Pencil, Plus, X } from 'lucide-react';
import { useTranslation, type TranslationKey } from '../i18n';
import { findDynamicVariableDescriptor, mergeRequestVariablesIntoMap } from './templateVariables';
import { useVariableHoverStore } from './variableHoverStore';
import { useRequestEditorStore } from '../state/requestEditorStore';
import { useUiStore } from '../state/uiStore';
import { useWorkspaceStore } from '../state/workspaceStore';
import type { InspectedVariableDto, SecretScope, VariableItemDto } from '../ipc/types';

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

const LAYER_BADGE_STYLES: Record<string, string> = {
  PathParam: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  Request: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  Runtime: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  Dynamic: 'border-teal-500/40 bg-teal-500/15 text-teal-300',
  DataFile: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  Environment: 'border-blue-500/40 bg-blue-500/15 text-blue-300',
  Workspace: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300',
  Global: 'border-purple-500/40 bg-purple-500/15 text-purple-300',
  Unresolved: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
};

function upsertVariable(
  list: readonly VariableItemDto[],
  key: string,
  value: string,
): VariableItemDto[] {
  const index = list.findIndex((item) => item.key === key);
  if (index >= 0) {
    return list.map((item, idx) =>
      idx === index ? { ...item, value, hasValue: value.length > 0, enabled: true } : item,
    );
  }
  return [...list, { key, value, isSecret: false, hasValue: value.length > 0, enabled: true }];
}

type EditableLayer = 'Request' | 'Environment' | 'Workspace' | 'Global' | 'Runtime';

export function VariableHoverPopover() {
  const { t } = useTranslation();
  const target = useVariableHoverStore((s) => s.target);
  const setPointerInsidePopover = useVariableHoverStore((s) => s.setPointerInsidePopover);
  const setPinned = useVariableHoverStore((s) => s.setPinned);
  const closeImmediately = useVariableHoverStore((s) => s.closeImmediately);

  const workspace = useWorkspaceStore((s) => s.workspace);
  const globalConfig = useWorkspaceStore((s) => s.globalConfig);
  const inspectedVariables = useWorkspaceStore((s) => s.inspectedVariables);
  const saveEnvironment = useWorkspaceStore((s) => s.saveEnvironment);
  const saveWorkspaceConfig = useWorkspaceStore((s) => s.saveWorkspaceConfig);
  const saveGlobalConfig = useWorkspaceStore((s) => s.saveGlobalConfig);
  const setRuntimeVariable = useWorkspaceStore((s) => s.setRuntimeVariable);
  const revealSecret = useWorkspaceStore((s) => s.revealSecret);

  const draft = useRequestEditorStore((s) => s.draft);
  const updateDraft = useRequestEditorStore((s) => s.updateDraft);
  const addToast = useUiStore((s) => s.addToast);

  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState('');
  const [createLayer, setCreateLayer] = useState<EditableLayer>('Environment');
  const [revealedValue, setRevealedValue] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const variableMap = useMemo(
    () => mergeRequestVariablesIntoMap(inspectedVariables, draft?.variables),
    [inspectedVariables, draft?.variables],
  );

  const activeEnv = useMemo(() => {
    if (!workspace?.activeEnvironmentId) {
      return null;
    }
    return (
      workspace.environments.find((e) => e.environment.id === workspace.activeEnvironmentId) ?? null
    );
  }, [workspace]);

  const pathParamEntry = useMemo(() => {
    if (!target || target.kind !== 'pathParam') {
      return null;
    }
    return (draft?.pathParams ?? []).find((p) => p.key.trim() === target.key) ?? null;
  }, [target, draft?.pathParams]);

  const inspected: InspectedVariableDto | null = useMemo(() => {
    if (!target || target.kind !== 'variable') {
      return null;
    }
    return variableMap.get(target.key) ?? null;
  }, [target, variableMap]);

  useEffect(() => {
    setIsEditing(false);
    setEditValue('');
    setRevealedValue(null);
    setCopied(false);
    setPinned(false);
    setCreateLayer(activeEnv ? 'Environment' : 'Request');
  }, [target?.kind, target?.key, activeEnv, setPinned]);

  useEffect(() => {
    if (isEditing) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isEditing]);

  useEffect(() => {
    if (!target) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeImmediately();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, closeImmediately]);

  if (!target || typeof document === 'undefined') {
    return null;
  }

  const isPathParam = target.kind === 'pathParam';
  const dynamicDescriptor = !isPathParam ? findDynamicVariableDescriptor(target.key) : null;
  const isDynamic = dynamicDescriptor !== null;
  const isSecret = !isPathParam && !isDynamic && Boolean(inspected?.isSecret);
  const effectiveLayer = isPathParam
    ? 'PathParam'
    : isDynamic
      ? 'Dynamic'
      : (inspected?.effectiveLayer ?? 'Unresolved');

  const currentDisplayValue = isPathParam
    ? (pathParamEntry?.value ?? '')
    : isDynamic
      ? `${dynamicDescriptor.description}\n${t('variables.popoverExamplePrefix')} ${dynamicDescriptor.example}`
      : isSecret
        ? (revealedValue ?? '••••••')
        : (inspected?.previewValue ?? '');

  const popoverWidth = 320;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const left = Math.max(8, Math.min(vw - popoverWidth - 8, target.anchorRect.left));
  const openAbove = target.anchorRect.top > 180;
  const top = openAbove
    ? Math.max(8, target.anchorRect.top)
    : Math.min(vh - 180, target.anchorRect.bottom);

  const secretScopeInfo = (): { scope: SecretScope; environmentId?: string | null } | null => {
    if (!inspected) {
      return null;
    }
    if (inspected.effectiveLayer === 'Global') {
      return { scope: 'global' };
    }
    if (inspected.effectiveLayer === 'Workspace') {
      return { scope: 'workspace' };
    }
    if (inspected.effectiveLayer === 'Environment' && activeEnv) {
      return { scope: 'environment', environmentId: activeEnv.environment.id };
    }
    return null;
  };

  const handleReveal = async (): Promise<string | null> => {
    if (revealedValue !== null) {
      setRevealedValue(null);
      return null;
    }
    const info = secretScopeInfo();
    if (!info) {
      return null;
    }
    const value = await revealSecret(info.scope, target.key, info.environmentId);
    if (value !== null) {
      setRevealedValue(value);
    }
    return value;
  };

  const handleCopy = async () => {
    let valueToCopy = '';
    if (isPathParam) {
      valueToCopy = pathParamEntry?.value ?? '';
    } else if (isSecret) {
      if (revealedValue === null) {
        addToast('info', t('variables.popoverRevealFirst'));
        return;
      }
      valueToCopy = revealedValue;
    } else {
      valueToCopy = inspected?.previewValue ?? '';
    }

    try {
      await navigator.clipboard.writeText(valueToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      addToast('error', t('common.copyFailed'));
    }
  };

  const startEdit = async () => {
    let initial = '';
    if (isPathParam) {
      initial = pathParamEntry?.value ?? '';
    } else if (isSecret) {
      if (revealedValue !== null) {
        initial = revealedValue;
      } else {
        const info = secretScopeInfo();
        if (info) {
          initial = (await revealSecret(info.scope, target.key, info.environmentId)) ?? '';
          setRevealedValue(initial);
        }
      }
    } else if (inspected) {
      initial = getRawLayerValue(inspected.effectiveLayer, target.key);
    }

    setEditValue(initial);
    setPinned(true);
    setIsEditing(true);
  };

  const getRawLayerValue = (layer: string, key: string): string => {
    if (layer === 'Request') {
      return (draft?.variables ?? []).find((v) => v.key === key)?.value ?? '';
    }
    if (layer === 'Environment' && activeEnv) {
      return activeEnv.environment.variables.find((v) => v.key === key)?.value ?? '';
    }
    if (layer === 'Workspace' && workspace) {
      return workspace.config.variables.find((v) => v.key === key)?.value ?? '';
    }
    if (layer === 'Global' && globalConfig) {
      return globalConfig.variables.find((v) => v.key === key)?.value ?? '';
    }
    return inspected?.previewValue ?? '';
  };

  const persistToLayer = async (layer: EditableLayer | 'PathParam', nextVal: string) => {
    setIsSaving(true);
    try {
      if (layer === 'PathParam') {
        updateDraft((curr) => {
          const existing = curr.pathParams ?? [];
          const idx = existing.findIndex((p) => p.key.trim() === target.key);
          const nextParams =
            idx >= 0
              ? existing.map((p, i) => (i === idx ? { ...p, value: nextVal, enabled: true } : p))
              : [...existing, { key: target.key, value: nextVal, enabled: true, description: '' }];
          return { ...curr, pathParams: nextParams };
        });
        addToast('success', t('variables.popoverUpdatedPathParam', { key: target.key }));
      } else if (layer === 'Request') {
        updateDraft((curr) => ({
          ...curr,
          variables: upsertVariable(curr.variables ?? [], target.key, nextVal),
        }));
        addToast('success', t('variables.popoverSavedRequest', { token: `{{${target.key}}}` }));
      } else if (layer === 'Runtime') {
        await setRuntimeVariable(target.key, nextVal, isSecret);
      } else if (layer === 'Environment' && activeEnv) {
        const nextVars = upsertVariable(activeEnv.environment.variables, target.key, nextVal);
        await saveEnvironment(
          { ...activeEnv.environment, variables: nextVars },
          activeEnv.relativePath,
        );
      } else if (layer === 'Workspace' && workspace) {
        const nextVars = upsertVariable(workspace.config.variables, target.key, nextVal);
        await saveWorkspaceConfig({ ...workspace.config, variables: nextVars });
      } else if (layer === 'Global' && globalConfig) {
        const nextVars = upsertVariable(globalConfig.variables, target.key, nextVal);
        await saveGlobalConfig(nextVars);
      }
      setIsEditing(false);
      setPinned(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (isPathParam) {
      await persistToLayer('PathParam', editValue);
      return;
    }

    if (!inspected) {
      await persistToLayer(createLayer, editValue);
      return;
    }

    const layer = inspected.effectiveLayer;
    if (
      layer === 'Request' ||
      layer === 'Runtime' ||
      layer === 'Environment' ||
      layer === 'Workspace' ||
      layer === 'Global'
    ) {
      await persistToLayer(layer, editValue);
    } else {
      await persistToLayer('Runtime', editValue);
    }
  };

  const overriddenLayers =
    inspected && inspected.layers.length > 1
      ? inspected.layers.filter((entry) => entry.layer !== inspected.effectiveLayer)
      : [];

  const canReveal = isSecret && secretScopeInfo() !== null;
  const canEdit = isPathParam || effectiveLayer !== 'DataFile';
  const formatLayer = (layer: string) =>
    LAYER_LABEL_KEYS[layer] ? t(LAYER_LABEL_KEYS[layer]) : layer;
  const effectiveLayerLabel = formatLayer(effectiveLayer);

  return createPortal(
    <div
      style={{
        left: `${left}px`,
        top: `${top}px`,
        width: `${popoverWidth}px`,
        transform: openAbove ? 'translateY(-100%)' : 'none',
      }}
      onMouseEnter={() => setPointerInsidePopover(true)}
      onMouseLeave={() => setPointerInsidePopover(false)}
      className={`fixed z-50 ${openAbove ? 'pb-2' : 'pt-2'}`}
    >
      <div className="rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-xs text-slate-100 shadow-2xl">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-mono font-semibold text-slate-100">
              {isPathParam ? `:${target.key}` : `{{${target.key}}}`}
            </span>
            <span
              className={`shrink-0 rounded-full border px-1.5 py-0.2 text-[10px] font-medium ${
                LAYER_BADGE_STYLES[effectiveLayer] ?? LAYER_BADGE_STYLES.Unresolved
              }`}
            >
              {isSecret
                ? `${effectiveLayerLabel} ${t('variables.popoverSecretSuffix')}`
                : effectiveLayerLabel}
            </span>
          </div>
          <button
            type="button"
            onClick={closeImmediately}
            className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label={t('variables.popoverCloseAria')}
          >
            <X className="h-3 w-3" />
          </button>
        </div>

        {isEditing ? (
          <div className="space-y-2">
            {!isPathParam && !inspected && (
              <select
                value={createLayer}
                onChange={(e) => setCreateLayer(e.target.value as EditableLayer)}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200 focus:border-blue-500 focus:outline-none"
              >
                <option value="Request">{t('variables.popoverSaveRequest')}</option>
                {activeEnv && (
                  <option value="Environment">
                    {t('variables.popoverSaveEnv', { name: activeEnv.environment.name })}
                  </option>
                )}
                {workspace && (
                  <option value="Workspace">{t('variables.popoverSaveWorkspace')}</option>
                )}
                <option value="Global">{t('variables.popoverSaveGlobal')}</option>
                <option value="Runtime">{t('variables.popoverSaveRuntime')}</option>
              </select>
            )}
            <input
              ref={inputRef}
              type="text"
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSaveEdit();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setIsEditing(false);
                  setPinned(false);
                }
              }}
              placeholder={t('variables.popoverEnterValue')}
              className="w-full rounded border border-blue-500/70 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-100 focus:outline-none"
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setIsEditing(false);
                  setPinned(false);
                }}
                className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleSaveEdit()}
                className="rounded bg-blue-600 px-2.5 py-0.5 text-[10px] font-medium text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {inspected || isPathParam ? t('common.save') : t('common.create')}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="mb-2 max-h-20 overflow-auto rounded bg-slate-950/90 px-2 py-1.5 font-mono text-[11px] break-all text-slate-200">
              {!isPathParam && !inspected ? (
                <span className="text-amber-300/90">{t('variables.popoverUnresolved')}</span>
              ) : currentDisplayValue ? (
                currentDisplayValue
              ) : (
                <span className="italic text-slate-500">{t('common.emptyStringParens')}</span>
              )}
            </div>

            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1">
                {canReveal && (
                  <button
                    type="button"
                    onClick={() => void handleReveal()}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700"
                  >
                    {revealedValue !== null ? (
                      <EyeOff className="h-3 w-3" />
                    ) : (
                      <Eye className="h-3 w-3" />
                    )}
                    {revealedValue !== null ? t('common.hide') : t('common.reveal')}
                  </button>
                )}
                {(isPathParam || inspected) && (
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700"
                  >
                    {copied ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copied ? t('common.copied') : t('common.copy')}
                  </button>
                )}
              </div>

              {canEdit && (
                <button
                  type="button"
                  onClick={() => void startEdit()}
                  className="inline-flex items-center gap-1 rounded bg-blue-600/90 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-blue-500"
                >
                  {isPathParam || inspected ? (
                    <Pencil className="h-3 w-3" />
                  ) : (
                    <Plus className="h-3 w-3" />
                  )}
                  {isPathParam || inspected ? t('common.edit') : t('common.create')}
                </button>
              )}
            </div>

            {overriddenLayers.length > 0 && (
              <div className="mt-2 border-t border-slate-800 pt-1.5 text-[10px] text-slate-400">
                {t('variables.overrides')}{' '}
                {overriddenLayers
                  .map(
                    (entry) =>
                      `${formatLayer(entry.layer)}: ${entry.isSecret ? '••••••' : entry.previewValue || t('common.emptyParens')}`,
                  )
                  .join(' | ')}
              </div>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

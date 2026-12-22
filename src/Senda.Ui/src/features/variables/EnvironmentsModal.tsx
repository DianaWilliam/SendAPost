import { useEffect, useState } from 'react';
import { Check, Globe, Layers, Plus, Save, Settings2, Trash2, X } from 'lucide-react';
import type { EnvironmentDto, VariableItemDto } from '../../ipc/types';
import { useUiStore, type EnvironmentsModalTab } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { VariableTable } from './VariableTable';
import { useTranslation } from '../../i18n';

function cloneVariables(variables: readonly VariableItemDto[] | undefined): VariableItemDto[] {
  return variables ? structuredClone([...variables]) : [];
}

export function EnvironmentsModal() {
  const { t } = useTranslation();
  const modalTab = useUiStore((s) => s.environmentsModalTab);
  const closeModal = useUiStore((s) => s.closeEnvironmentsModal);

  const workspace = useWorkspaceStore((s) => s.workspace);
  const isSaving = useWorkspaceStore((s) => s.isSaving);
  const saveGlobalConfig = useWorkspaceStore((s) => s.saveGlobalConfig);
  const saveWorkspaceConfig = useWorkspaceStore((s) => s.saveWorkspaceConfig);
  const saveEnvironment = useWorkspaceStore((s) => s.saveEnvironment);
  const deleteEnvironment = useWorkspaceStore((s) => s.deleteEnvironment);
  const setActiveEnvironment = useWorkspaceStore((s) => s.setActiveEnvironment);
  const revealSecret = useWorkspaceStore((s) => s.revealSecret);

  const [activeTab, setActiveTab] = useState<EnvironmentsModalTab>('environments');
  const [selectedEnvPath, setSelectedEnvPath] = useState<string | null>(null);
  const [isCreatingEnv, setIsCreatingEnv] = useState(false);
  const [envDraft, setEnvDraft] = useState<EnvironmentDto | null>(null);
  const [confirmDeleteEnv, setConfirmDeleteEnv] = useState(false);

  const [workspaceVarsDraft, setWorkspaceVarsDraft] = useState<VariableItemDto[]>([]);
  const [globalVarsDraft, setGlobalVarsDraft] = useState<VariableItemDto[]>([]);

  useEffect(() => {
    if (!modalTab) {
      return;
    }

    const { workspace: currentWorkspace, globalConfig: currentGlobal } =
      useWorkspaceStore.getState();
    const nextTab = !currentWorkspace && modalTab !== 'global' ? 'global' : modalTab;
    setActiveTab(nextTab);
    setConfirmDeleteEnv(false);
    setIsCreatingEnv(false);
    setWorkspaceVarsDraft(cloneVariables(currentWorkspace?.config.variables));
    setGlobalVarsDraft(cloneVariables(currentGlobal?.variables));

    if (currentWorkspace && currentWorkspace.environments.length > 0) {
      const preferred =
        currentWorkspace.environments.find(
          (e) => e.environment.id === currentWorkspace.activeEnvironmentId,
        ) ?? currentWorkspace.environments[0];
      setSelectedEnvPath(preferred.relativePath);
      setEnvDraft(structuredClone(preferred.environment));
    } else {
      setSelectedEnvPath(null);
      setEnvDraft(null);
    }
  }, [modalTab]);

  useEffect(() => {
    if (!modalTab) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeModal();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modalTab, closeModal]);

  if (!modalTab) {
    return null;
  }

  const handleSelectEnvironment = (relativePath: string) => {
    if (!workspace) {
      return;
    }

    const found = workspace.environments.find((item) => item.relativePath === relativePath);
    if (!found) {
      return;
    }

    setIsCreatingEnv(false);
    setConfirmDeleteEnv(false);
    setSelectedEnvPath(found.relativePath);
    setEnvDraft(structuredClone(found.environment));
  };

  const handleStartNewEnvironment = () => {
    setIsCreatingEnv(true);
    setConfirmDeleteEnv(false);
    setSelectedEnvPath(null);
    setEnvDraft({
      id: crypto.randomUUID(),
      name: t('variables.newEnvironmentDefaultName'),
      variables: [],
    });
  };

  const handleSaveEnvironment = async () => {
    if (!envDraft || !envDraft.name.trim()) {
      return;
    }

    const cleanDraft: EnvironmentDto = {
      ...envDraft,
      name: envDraft.name.trim(),
      variables: envDraft.variables.filter((v) => v.key.trim().length > 0),
    };

    const saved = await saveEnvironment(cleanDraft, isCreatingEnv ? null : selectedEnvPath);

    if (saved) {
      setIsCreatingEnv(false);
      setSelectedEnvPath(saved.relativePath);
      const persisted = saved.snapshot.environments.find(
        (item) => item.relativePath === saved.relativePath,
      );
      if (persisted) {
        setEnvDraft(structuredClone(persisted.environment));
      }
    }
  };

  const handleDeleteEnvironment = async () => {
    if (!selectedEnvPath || !envDraft) {
      return;
    }

    const deleted = await deleteEnvironment(selectedEnvPath, envDraft.id);
    if (deleted) {
      setConfirmDeleteEnv(false);
      setIsCreatingEnv(false);
      const updatedWorkspace = useWorkspaceStore.getState().workspace;
      const nextEnv = updatedWorkspace?.environments[0] ?? null;
      if (nextEnv) {
        setSelectedEnvPath(nextEnv.relativePath);
        setEnvDraft(structuredClone(nextEnv.environment));
      } else {
        setSelectedEnvPath(null);
        setEnvDraft(null);
      }
    }
  };

  const handleSaveWorkspaceVars = async () => {
    if (!workspace) {
      return;
    }

    const ok = await saveWorkspaceConfig({
      ...workspace.config,
      variables: workspaceVarsDraft.filter((v) => v.key.trim().length > 0),
    });
    if (ok) {
      setWorkspaceVarsDraft(
        cloneVariables(useWorkspaceStore.getState().workspace?.config.variables),
      );
    }
  };

  const handleSaveGlobalVars = async () => {
    const ok = await saveGlobalConfig(globalVarsDraft.filter((v) => v.key.trim().length > 0));
    if (ok) {
      setGlobalVarsDraft(cloneVariables(useWorkspaceStore.getState().globalConfig?.variables));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          closeModal();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('variables.modalAria')}
        className="flex h-[82vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-4">
            <h2 className="text-sm font-semibold text-slate-100">{t('variables.modalTitle')}</h2>
            <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-xs">
              {workspace && (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveTab('environments')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
                      activeTab === 'environments'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    {t('variables.tabEnvironments', { count: workspace.environments.length })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('workspace')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
                      activeTab === 'workspace'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    {t('variables.tabWorkspace')}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setActiveTab('global')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
                  activeTab === 'global'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                {t('variables.tabGlobal')}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={closeModal}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label={t('response.extractCloseAria')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden">
          {activeTab === 'environments' && workspace && (
            <div className="flex h-full">
              <aside className="flex w-60 shrink-0 flex-col border-r border-slate-800 bg-slate-950/50">
                <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {t('variables.environmentsHeading')}
                  </span>
                  <button
                    type="button"
                    onClick={handleStartNewEnvironment}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                  >
                    <Plus className="h-3 w-3" />
                    {t('common.new')}
                  </button>
                </div>

                <div className="flex-1 space-y-1 overflow-y-auto p-2">
                  {workspace.environments.length === 0 && !isCreatingEnv ? (
                    <div className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
                      {t('variables.noEnvironmentsYet')}
                    </div>
                  ) : (
                    workspace.environments.map((item) => {
                      const isSelected = !isCreatingEnv && selectedEnvPath === item.relativePath;
                      const isActive = workspace.activeEnvironmentId === item.environment.id;
                      return (
                        <button
                          key={item.relativePath}
                          type="button"
                          onClick={() => handleSelectEnvironment(item.relativePath)}
                          className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                            isSelected
                              ? 'bg-blue-600/20 text-slate-100 ring-1 ring-blue-500/30'
                              : 'text-slate-300 hover:bg-slate-800/70'
                          }`}
                        >
                          <span className="truncate font-medium">{item.environment.name}</span>
                          {isActive && (
                            <span className="ml-2 shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                              {t('common.active')}
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </aside>

              <div className="flex min-w-0 flex-1 flex-col overflow-auto p-5">
                {envDraft ? (
                  <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <input
                          type="text"
                          value={envDraft.name}
                          onChange={(e) => setEnvDraft({ ...envDraft, name: e.target.value })}
                          placeholder={t('variables.environmentNamePlaceholder')}
                          className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm font-medium text-slate-100 focus:border-blue-500 focus:outline-none"
                        />
                        {!isCreatingEnv && workspace.activeEnvironmentId !== envDraft.id && (
                          <button
                            type="button"
                            onClick={() => void setActiveEnvironment(envDraft.id)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                          >
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            {t('variables.setActive')}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {!isCreatingEnv &&
                          selectedEnvPath &&
                          (confirmDeleteEnv ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => void handleDeleteEnvironment()}
                                className="rounded-md bg-rose-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-rose-500"
                              >
                                {t('common.confirmDelete')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteEnv(false)}
                                className="rounded-md border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs text-slate-300"
                              >
                                {t('common.cancel')}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => setConfirmDeleteEnv(true)}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              {t('common.delete')}
                            </button>
                          ))}

                        <button
                          type="button"
                          disabled={isSaving || !envDraft.name.trim()}
                          onClick={() => void handleSaveEnvironment()}
                          className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {t('variables.saveEnvironment')}
                        </button>
                      </div>
                    </div>

                    {selectedEnvPath && (
                      <div className="font-mono text-[11px] text-slate-500">{selectedEnvPath}</div>
                    )}

                    <VariableTable
                      variables={envDraft.variables}
                      onChange={(nextVars) => setEnvDraft({ ...envDraft, variables: nextVars })}
                      onRevealSecret={
                        isCreatingEnv
                          ? undefined
                          : (key) => revealSecret('environment', key, envDraft.id)
                      }
                      scopeKey={`env:${envDraft.id}:${selectedEnvPath ?? 'new'}`}
                      emptyLabel={t('variables.envEmptyVars')}
                    />
                  </div>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-xs text-slate-400">
                    <p>{t('variables.selectOrCreateEnv')}</p>
                    <button
                      type="button"
                      onClick={handleStartNewEnvironment}
                      className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t('variables.newEnvironmentBtn')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'workspace' && workspace && (
            <div className="flex h-full flex-col gap-4 overflow-auto p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium text-slate-200">
                    {t('variables.workspaceVarsTitle', { name: workspace.config.name })}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {t('variables.workspaceVarsDescPrefix')}{' '}
                    <code className="text-slate-300">workspace.senda.json</code>.{' '}
                    {t('variables.workspaceVarsDescMiddle')}{' '}
                    <code className="text-slate-300">.senda.local/secrets.json</code>.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSaveWorkspaceVars()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {t('variables.saveWorkspaceVars')}
                </button>
              </div>

              <VariableTable
                variables={workspaceVarsDraft}
                onChange={setWorkspaceVarsDraft}
                onRevealSecret={(key) => revealSecret('workspace', key)}
                scopeKey={`workspace:${workspace.config.id}`}
                emptyLabel={t('variables.workspaceEmptyVars')}
              />
            </div>
          )}

          {activeTab === 'global' && (
            <div className="flex h-full flex-col gap-4 overflow-auto p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium text-slate-200">
                    {t('variables.globalVarsTitle')}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">{t('variables.globalVarsDesc')}</p>
                </div>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSaveGlobalVars()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {t('variables.saveGlobalVars')}
                </button>
              </div>

              <VariableTable
                variables={globalVarsDraft}
                onChange={setGlobalVarsDraft}
                onRevealSecret={(key) => revealSecret('global', key)}
                scopeKey="global"
                emptyLabel={t('variables.globalEmptyVars')}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

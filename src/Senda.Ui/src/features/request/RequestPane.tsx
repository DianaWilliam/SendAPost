import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Code2, Eye, EyeOff, Play, Save, Square, X } from 'lucide-react';
import { TemplateInput } from '../../editor/TemplateInput';
import { mergeRequestVariablesIntoMap } from '../../editor/templateVariables';
import { useTranslation } from '../../i18n';
import { sendaClient } from '../../ipc/client';
import type { KeyValueEntryDto, PreviewResolveResultDto, VariableItemDto } from '../../ipc/types';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useUiStore } from '../../state/uiStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { extractErrorMessage } from '../../utils/formatters';
import { buildHeaderSuggestions, getHeaderValueSuggestions } from '../../utils/headerCatalog';
import { buildPathParamMap, syncPathParamsWithUrl } from '../../utils/pathParams';
import { AuthEditor } from './AuthEditor';
import { BodyEditor } from './BodyEditor';
import { KeyValueTable } from './KeyValueTable';
import { MethodCombobox } from './MethodCombobox';

export function RequestPane() {
  const { t } = useTranslation();
  const workspace = useWorkspaceStore((s) => s.workspace);
  const inspectedVariables = useWorkspaceStore((s) => s.inspectedVariables);
  const isSaving = useWorkspaceStore((s) => s.isSaving);
  const saveActiveRequest = useWorkspaceStore((s) => s.saveActiveRequest);
  const createRequest = useWorkspaceStore((s) => s.createRequest);
  const importCurlCommand = useWorkspaceStore((s) => s.importCurlCommand);
  const reloadActiveRequestFromExternal = useWorkspaceStore(
    (s) => s.reloadActiveRequestFromExternal,
  );
  const setShowExportCurlModal = useUiStore((s) => s.setShowExportCurlModal);

  const sourceRelativePath = useRequestEditorStore((s) => s.sourceRelativePath);
  const draft = useRequestEditorStore((s) => s.draft);
  const isDirty = useRequestEditorStore((s) => s.isDirty);
  const isEphemeral = useRequestEditorStore((s) => s.isEphemeral);
  const defaultFolderRelativePath = useRequestEditorStore((s) => s.defaultFolderRelativePath);
  const hasExternalConflict = useRequestEditorStore((s) => s.hasExternalConflict);
  const externalRequest = useRequestEditorStore((s) => s.externalRequest);
  const isExecuting = useRequestEditorStore((s) => s.isExecuting);
  const activeRequestTab = useRequestEditorStore((s) => s.activeRequestTab);
  const updateDraft = useRequestEditorStore((s) => s.updateDraft);
  const setActiveRequestTab = useRequestEditorStore((s) => s.setActiveRequestTab);
  const executeActiveRequest = useRequestEditorStore((s) => s.executeActiveRequest);
  const cancelActiveExecution = useRequestEditorStore((s) => s.cancelActiveExecution);
  const keepLocalChanges = useRequestEditorStore((s) => s.keepLocalChanges);

  const [previewResult, setPreviewResult] = useState<PreviewResolveResultDto | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [revealPreviewSecrets, setRevealPreviewSecrets] = useState(false);
  const requestVarEntriesCacheRef = useRef<WeakMap<VariableItemDto, KeyValueEntryDto>>(
    new WeakMap(),
  );

  const variableMap = useMemo(
    () => mergeRequestVariablesIntoMap(inspectedVariables, draft?.variables),
    [inspectedVariables, draft?.variables],
  );

  const requestVarEntries = useMemo(() => {
    const vars = draft?.variables ?? [];
    const cache = requestVarEntriesCacheRef.current;
    return vars.map((v) => {
      const existing = cache.get(v);
      if (existing) {
        return existing;
      }
      const entry: KeyValueEntryDto = {
        key: v.key,
        value: v.value ?? '',
        enabled: v.enabled !== false,
        description: v.description ?? '',
      };
      cache.set(v, entry);
      return entry;
    });
  }, [draft?.variables]);

  const pathParamMap = useMemo(() => buildPathParamMap(draft?.pathParams), [draft?.pathParams]);

  const headerSuggestions = useMemo(
    () => buildHeaderSuggestions(workspace?.requests ?? [], draft?.headers),
    [workspace?.requests, draft?.headers],
  );

  const handlePasteUrl = (pastedText: string): boolean => {
    const trimmed = pastedText.trim();
    if (/^(?:\$\s+)?(?:.*[/\\])?curl(?:\.exe)?\s+/i.test(trimmed)) {
      void importCurlCommand(trimmed, 'replaceActiveIfEmpty');
      return true;
    }
    return false;
  };

  useEffect(() => {
    setPreviewResult(null);
    setRevealPreviewSecrets(false);
  }, [draft?.id]);

  if (!draft) {
    return (
      <section className="flex h-full flex-col items-center justify-center gap-3 bg-slate-950/60 p-6 text-center">
        <p className="text-sm font-medium text-slate-300">{t('request.noRequestSelected')}</p>
        <p className="max-w-xs text-xs text-slate-500">{t('request.noRequestSelectedDesc')}</p>
        <button
          type="button"
          onClick={() => void createRequest(null)}
          className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
        >
          {t('request.createRequest')}
        </button>
      </section>
    );
  }

  const pathParams = draft.pathParams ?? [];
  const queryParams = draft.queryParams ?? [];
  const headers = draft.headers ?? [];
  const requestVariables = draft.variables ?? [];
  const body = draft.body ?? { type: 'none' };
  const method = (draft.method ?? 'GET').toUpperCase();

  const handleSend = () => {
    void executeActiveRequest(workspace?.activeEnvironmentId ?? null);
  };

  const handlePreviewResolve = async (revealSecrets = false) => {
    const requestId = draft.id;
    setIsPreviewing(true);
    try {
      const result = await sendaClient.request.previewResolve({
        request: draft,
        environmentId: workspace?.activeEnvironmentId ?? null,
        revealSecrets,
      });
      if (useRequestEditorStore.getState().draft?.id === requestId) {
        setPreviewResult(result);
        setRevealPreviewSecrets(revealSecrets);
      }
    } catch (error) {
      if (useRequestEditorStore.getState().draft?.id === requestId) {
        useUiStore.getState().addToast('error', extractErrorMessage(error));
      }
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleClosePreview = () => {
    setPreviewResult(null);
    setRevealPreviewSecrets(false);
  };

  return (
    <section className="flex h-full min-h-0 flex-col bg-slate-950/40">
      {hasExternalConflict && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              {externalRequest ? t('request.externalChanged') : t('request.externalDeleted')}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={reloadActiveRequestFromExternal}
              className="rounded border border-amber-400/40 bg-amber-500/20 px-2 py-0.5 text-[11px] font-medium hover:bg-amber-500/30"
            >
              {externalRequest ? t('request.reloadFromDisk') : t('request.discardDraft')}
            </button>
            <button
              type="button"
              onClick={keepLocalChanges}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-800"
            >
              {t('request.keepMyChanges')}
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <input
            type="text"
            value={draft.name}
            onChange={(e) => updateDraft((curr) => ({ ...curr, name: e.target.value }))}
            placeholder={t('request.namePlaceholder')}
            className="w-full truncate rounded border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold text-slate-100 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
          />
          {sourceRelativePath ? (
            <div className="truncate px-1 font-mono text-[11px] text-slate-500">
              {sourceRelativePath}
            </div>
          ) : isEphemeral ? (
            <div className="truncate px-1 font-mono text-[11px] text-amber-400/80">
              {t('request.unsavedDraftMemory')}
              {defaultFolderRelativePath
                ? ` · ${t('request.willSaveTo', { folder: defaultFolderRelativePath })}`
                : ''}
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {isDirty && (
            <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
              {t('request.unsaved')}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowExportCurlModal(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            title={t('request.curlTitle')}
          >
            <Code2 className="h-3.5 w-3.5" />
            {t('request.curl')}
          </button>
          <button
            type="button"
            disabled={isPreviewing}
            onClick={() => void handlePreviewResolve(false)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            title={t('request.previewTitle')}
          >
            <Eye className="h-3.5 w-3.5" />
            {t('common.preview')}
          </button>
          <button
            type="button"
            disabled={isSaving || (!isDirty && !isEphemeral)}
            onClick={() => void saveActiveRequest()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            title={t('request.saveTitle')}
          >
            <Save className="h-3.5 w-3.5" />
            {t('common.save')}
          </button>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!isExecuting) {
            handleSend();
          }
        }}
        className="flex items-center gap-2 border-b border-slate-800 px-4 py-3"
      >
        <MethodCombobox
          value={method}
          onChange={(nextMethod) => updateDraft((curr) => ({ ...curr, method: nextMethod }))}
        />

        <TemplateInput
          value={draft.urlTemplate}
          onChange={(nextUrl) =>
            updateDraft((curr) => ({
              ...curr,
              urlTemplate: nextUrl,
              pathParams: syncPathParamsWithUrl(nextUrl, curr.pathParams ?? []),
            }))
          }
          onSubmit={() => {
            if (!isExecuting) {
              handleSend();
            }
          }}
          onPasteText={handlePasteUrl}
          variables={variableMap}
          enablePathParams
          pathParams={pathParamMap}
          documentKey={`${draft.id}:url`}
          placeholder={t('request.urlPlaceholder')}
          ariaLabel={t('request.urlAria')}
          className="h-9 flex-1 rounded-md"
        />

        {isExecuting ? (
          <button
            type="button"
            onClick={() => void cancelActiveExecution()}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-500"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            {t('common.cancel')}
          </button>
        ) : (
          <button
            type="submit"
            title={t('request.sendTitle')}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            {t('request.send')}
          </button>
        )}
      </form>

      {previewResult && (
        <div
          className={`border-b px-4 py-3 text-xs ${
            previewResult.isSuccess
              ? 'border-blue-500/30 bg-blue-950/25 text-slate-200'
              : 'border-amber-500/30 bg-amber-950/30 text-amber-100'
          }`}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-semibold">
              {previewResult.isSuccess
                ? t('request.previewResolvedTitle')
                : t('request.previewFailedTitle')}
            </span>
            <div className="flex items-center gap-1.5">
              {(previewResult.hasMaskedSecrets || revealPreviewSecrets) && (
                <button
                  type="button"
                  disabled={isPreviewing}
                  onClick={() => void handlePreviewResolve(!revealPreviewSecrets)}
                  className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900/80 px-1.5 py-0.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-60"
                >
                  {revealPreviewSecrets ? (
                    <>
                      <EyeOff className="h-3 w-3" />
                      {t('request.hideSecrets')}
                    </>
                  ) : (
                    <>
                      <Eye className="h-3 w-3" />
                      {t('request.revealSecrets')}
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={handleClosePreview}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                aria-label={t('request.closePreviewAria')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {previewResult.resolvedUrl && (
            <div className="rounded bg-slate-950/90 px-2.5 py-1.5 font-mono text-[11px] break-all text-slate-200">
              {previewResult.method ? `${previewResult.method} ` : ''}
              {previewResult.resolvedUrl}
            </div>
          )}

          {previewResult.errorMessage && (
            <p className="mt-1.5 text-amber-200">{previewResult.errorMessage}</p>
          )}

          {previewResult.resolvedHeaders.length > 0 && (
            <div className="mt-2 space-y-0.5 font-mono text-[11px] text-slate-400">
              {previewResult.resolvedHeaders.map((h, i) => (
                <div key={`${h.key}-${i}`} className="truncate">
                  <span className="text-slate-300">{h.key}:</span> {h.value}
                </div>
              ))}
            </div>
          )}

          {previewResult.resolutionReport.hasWarnings && (
            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
              {previewResult.resolutionReport.unresolvedVariables.map((name) => (
                <span
                  key={`u-${name}`}
                  className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-amber-200"
                >
                  {t('request.warningUnresolved', { token: `{{${name}}}` })}
                </span>
              ))}
              {previewResult.resolutionReport.cyclicVariables.map((name) => (
                <span
                  key={`c-${name}`}
                  className="rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 font-mono text-rose-200"
                >
                  {t('request.warningCyclic', { token: `{{${name}}}` })}
                </span>
              ))}
              {previewResult.resolutionReport.maxDepthExceededVariables.map((name) => (
                <span
                  key={`d-${name}`}
                  className="rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 font-mono text-rose-200"
                >
                  {t('request.warningMaxDepth', { token: `{{${name}}}` })}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-800 px-4 pt-2">
        <button
          type="button"
          onClick={() => setActiveRequestTab('params')}
          className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
            activeRequestTab === 'params'
              ? 'border-blue-500 text-slate-100'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          {t('request.tabParams')}
          {pathParams.length + queryParams.length > 0
            ? ` (${pathParams.length + queryParams.length})`
            : ''}
        </button>

        <button
          type="button"
          onClick={() => setActiveRequestTab('headers')}
          className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
            activeRequestTab === 'headers'
              ? 'border-blue-500 text-slate-100'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          {t('request.tabHeaders')}
          {headers.length > 0 ? ` (${headers.length})` : ''}
        </button>

        <button
          type="button"
          onClick={() => setActiveRequestTab('body')}
          className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
            activeRequestTab === 'body'
              ? 'border-blue-500 text-slate-100'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          {t('request.tabBody')}
          {body.type && body.type !== 'none' ? ` (${body.type})` : ''}
        </button>

        <button
          type="button"
          onClick={() => setActiveRequestTab('auth')}
          className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
            activeRequestTab === 'auth'
              ? 'border-blue-500 text-slate-100'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          {t('request.tabAuth')}
          {draft.auth?.type && draft.auth.type !== 'inherit' ? ' •' : ''}
        </button>
        <button
          type="button"
          onClick={() => setActiveRequestTab('vars')}
          className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
            activeRequestTab === 'vars'
              ? 'border-blue-500 text-slate-100'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          {t('request.tabVars')}
          {requestVariables.length > 0 ? ` (${requestVariables.length})` : ''}
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-auto p-4">
        {activeRequestTab === 'params' && (
          <div className="space-y-5">
            {pathParams.length > 0 && (
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
                    {t('request.pathParamsTitle')}
                  </span>
                </div>
                <div className="overflow-hidden rounded-lg border border-slate-800">
                  <table className="w-full table-fixed border-collapse text-left text-xs">
                    <thead className="bg-slate-900/90 text-[11px] uppercase tracking-wider text-slate-400">
                      <tr>
                        <th className="w-9 px-2 py-2 text-center">{t('common.on')}</th>
                        <th className="w-[28%] px-2 py-2">{t('request.pathParamCol')}</th>
                        <th className="px-2 py-2">{t('common.value')}</th>
                        <th className="hidden w-[22%] px-2 py-2 sm:table-cell">
                          {t('common.description')}
                        </th>
                        <th className="w-9 px-2 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80 bg-slate-950/50">
                      {pathParams.map((param, index) => (
                        <tr key={param.key} className="hover:bg-slate-900/40">
                          <td className="px-2 py-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={param.enabled !== false}
                              onChange={(e) =>
                                updateDraft((curr) => ({
                                  ...curr,
                                  pathParams: (curr.pathParams ?? []).map((item, i) =>
                                    i === index ? { ...item, enabled: e.target.checked } : item,
                                  ),
                                }))
                              }
                              className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 accent-blue-500"
                              aria-label={t('request.enablePathParamAria', { key: param.key })}
                            />
                          </td>
                          <td className="min-w-0 overflow-hidden px-1.5 py-1.5">
                            <span className="inline-block max-w-full truncate rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 font-mono text-xs text-sky-300">
                              :{param.key}
                            </span>
                          </td>
                          <td className="min-w-0 overflow-hidden px-1.5 py-1.5">
                            <TemplateInput
                              value={param.value}
                              onChange={(nextValue) =>
                                updateDraft((curr) => ({
                                  ...curr,
                                  pathParams: (curr.pathParams ?? []).map((item, i) =>
                                    i === index ? { ...item, value: nextValue } : item,
                                  ),
                                }))
                              }
                              variables={variableMap}
                              documentKey={`${draft.id}:path:${param.key}`}
                              placeholder={t('common.value')}
                              ariaLabel={t('request.pathParamValueAria', { key: param.key })}
                              variant="bare"
                            />
                          </td>
                          <td className="hidden min-w-0 overflow-hidden px-1.5 py-1.5 sm:table-cell">
                            <input
                              type="text"
                              value={param.description ?? ''}
                              onChange={(e) =>
                                updateDraft((curr) => ({
                                  ...curr,
                                  pathParams: (curr.pathParams ?? []).map((item, i) =>
                                    i === index ? { ...item, description: e.target.value } : item,
                                  ),
                                }))
                              }
                              placeholder={t('common.optionalNote')}
                              className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-xs text-slate-400 placeholder:text-slate-600 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                            />
                          </td>
                          <td className="px-1.5 py-1.5" />
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <section className="space-y-2">
              {pathParams.length > 0 && (
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {t('request.queryParamsTitle')}
                </span>
              )}
              <KeyValueTable
                entries={queryParams}
                onChange={(nextParams) =>
                  updateDraft((curr) => ({ ...curr, queryParams: nextParams }))
                }
                variables={variableMap}
                enableTemplateValues
                documentKeyPrefix={`${draft.id}:params`}
                keyPlaceholder={t('request.queryParamCol')}
                valuePlaceholder={t('common.value')}
                emptyLabel={t('request.emptyQueryParams')}
              />
            </section>
          </div>
        )}

        {activeRequestTab === 'headers' && (
          <KeyValueTable
            entries={headers}
            onChange={(nextHeaders) => updateDraft((curr) => ({ ...curr, headers: nextHeaders }))}
            variables={variableMap}
            keySuggestions={headerSuggestions}
            getValueSuggestions={(headerName) =>
              getHeaderValueSuggestions(headerName, headerSuggestions)
            }
            enableTemplateValues
            documentKeyPrefix={`${draft.id}:headers`}
            keyPlaceholder={t('request.headerCol')}
            valuePlaceholder={t('common.value')}
            emptyLabel={t('request.emptyHeaders')}
          />
        )}

        {activeRequestTab === 'body' && (
          <BodyEditor
            body={body}
            onChange={(nextBody) => updateDraft((curr) => ({ ...curr, body: nextBody }))}
            documentKey={draft.id}
            variables={variableMap}
          />
        )}

        {activeRequestTab === 'auth' && (
          <AuthEditor
            value={draft.auth}
            onChange={(nextAuth) =>
              updateDraft((curr) => ({
                ...curr,
                auth: nextAuth,
              }))
            }
            variables={variableMap}
            documentKeyPrefix={draft.id}
            allowInherit
            inheritedSource={previewResult?.effectiveAuthSource ?? null}
            inheritedType={workspace?.config.auth?.type ?? null}
          />
        )}

        {activeRequestTab === 'vars' && (
          <div className="space-y-2.5">
            <p className="rounded-md border border-slate-800 bg-slate-900/60 px-3 py-2 text-[11px] text-slate-400">
              {t('request.requestVarsHelpPrefix')}{' '}
              <code className="text-slate-300">.request.json</code>.{' '}
              {t('request.requestVarsHelpPrecedence')}{' '}
              <span className="font-mono text-slate-300">
                Global &lt; Workspace &lt; Environment &lt;{' '}
                <strong className="text-sky-400">Request</strong> &lt; DataFile &lt; Runtime
              </span>
              . {t('request.requestVarsHelpSuffix')}
            </p>
            <KeyValueTable
              entries={requestVarEntries}
              onChange={(nextEntries) => {
                const cache = requestVarEntriesCacheRef.current;
                const nextVars: VariableItemDto[] = nextEntries.map((entry) => {
                  const nextVar: VariableItemDto = {
                    key: entry.key,
                    value: entry.value,
                    isSecret: false,
                    hasValue: entry.value.length > 0,
                    enabled: entry.enabled !== false,
                    description: entry.description ?? null,
                  };
                  cache.set(nextVar, entry);
                  return nextVar;
                });
                updateDraft((curr) => ({ ...curr, variables: nextVars }));
              }}
              variables={variableMap}
              enableTemplateValues
              documentKeyPrefix={`${draft.id}:reqvars`}
              keyPlaceholder={t('request.varNameCol')}
              valuePlaceholder={t('common.value')}
              emptyLabel={t('request.emptyRequestVars')}
            />
          </div>
        )}
      </div>
    </section>
  );
}

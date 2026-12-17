import { useEffect } from 'react';
import { AlertTriangle, Play, Save, Square } from 'lucide-react';
import { useRequestEditorStore } from '../../state/requestEditorStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { getMethodBadgeClasses } from '../../utils/formatters';
import { BodyEditor } from './BodyEditor';
import { KeyValueTable } from './KeyValueTable';

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

export function RequestPane() {
  const workspace = useWorkspaceStore((s) => s.workspace);
  const isSaving = useWorkspaceStore((s) => s.isSaving);
  const saveActiveRequest = useWorkspaceStore((s) => s.saveActiveRequest);
  const createRequest = useWorkspaceStore((s) => s.createRequest);
  const reloadActiveRequestFromExternal = useWorkspaceStore(
    (s) => s.reloadActiveRequestFromExternal,
  );

  const sourceRelativePath = useRequestEditorStore((s) => s.sourceRelativePath);
  const draft = useRequestEditorStore((s) => s.draft);
  const isDirty = useRequestEditorStore((s) => s.isDirty);
  const hasExternalConflict = useRequestEditorStore((s) => s.hasExternalConflict);
  const externalRequest = useRequestEditorStore((s) => s.externalRequest);
  const isExecuting = useRequestEditorStore((s) => s.isExecuting);
  const activeRequestTab = useRequestEditorStore((s) => s.activeRequestTab);
  const updateDraft = useRequestEditorStore((s) => s.updateDraft);
  const setActiveRequestTab = useRequestEditorStore((s) => s.setActiveRequestTab);
  const executeActiveRequest = useRequestEditorStore((s) => s.executeActiveRequest);
  const cancelActiveExecution = useRequestEditorStore((s) => s.cancelActiveExecution);
  const keepLocalChanges = useRequestEditorStore((s) => s.keepLocalChanges);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        if (!useRequestEditorStore.getState().draft) {
          return;
        }
        event.preventDefault();
        void useWorkspaceStore.getState().saveActiveRequest();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!draft) {
    return (
      <section className="flex h-full flex-col items-center justify-center gap-3 border-b border-slate-800 bg-slate-950/60 p-6 text-center lg:border-r lg:border-b-0">
        <p className="text-sm font-medium text-slate-300">No request selected</p>
        <p className="max-w-xs text-xs text-slate-500">
          Pick a request from the collection sidebar or create a new one to start sending HTTP calls.
        </p>
        <button
          type="button"
          onClick={() => void createRequest(null)}
          className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
        >
          Create Request
        </button>
      </section>
    );
  }

  const queryParams = draft.queryParams ?? [];
  const headers = draft.headers ?? [];
  const body = draft.body ?? { type: 'none' };
  const method = (draft.method ?? 'GET').toUpperCase();
  const methodOptions = HTTP_METHODS.includes(method as (typeof HTTP_METHODS)[number])
    ? [...HTTP_METHODS]
    : [method, ...HTTP_METHODS];

  const handleSend = () => {
    void executeActiveRequest(workspace?.activeEnvironmentId ?? null);
  };

  return (
    <section className="flex h-full min-h-0 flex-col border-b border-slate-800 bg-slate-950/40 lg:border-r lg:border-b-0">
      {hasExternalConflict && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              {externalRequest
                ? 'This request file changed on disk while you have unsaved edits.'
                : 'This request file was deleted on disk while you have unsaved edits.'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={reloadActiveRequestFromExternal}
              className="rounded border border-amber-400/40 bg-amber-500/20 px-2 py-0.5 text-[11px] font-medium hover:bg-amber-500/30"
            >
              {externalRequest ? 'Reload from Disk' : 'Discard Draft'}
            </button>
            <button
              type="button"
              onClick={keepLocalChanges}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-800"
            >
              Keep My Changes
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <input
            type="text"
            value={draft.name}
            onChange={(e) =>
              updateDraft((curr) => ({ ...curr, name: e.target.value }))
            }
            placeholder="Request name"
            className="w-full truncate rounded border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold text-slate-100 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
          />
          {sourceRelativePath && (
            <div className="truncate px-1 font-mono text-[11px] text-slate-500">
              {sourceRelativePath}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isDirty && (
            <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
              Unsaved
            </span>
          )}
          <button
            type="button"
            disabled={isSaving || !isDirty}
            onClick={() => void saveActiveRequest()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            title="Save request (Ctrl+S)"
          >
            <Save className="h-3.5 w-3.5" />
            Save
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
        <select
          aria-label="HTTP Method"
          value={method}
          onChange={(e) =>
            updateDraft((curr) => ({ ...curr, method: e.target.value }))
          }
          className={`rounded-md border px-2.5 py-2 font-mono text-xs font-semibold focus:outline-none ${getMethodBadgeClasses(
            method,
          )}`}
        >
          {methodOptions.map((item) => (
            <option key={item} value={item} className="bg-slate-900 text-slate-100">
              {item}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={draft.urlTemplate}
          onChange={(e) =>
            updateDraft((curr) => ({ ...curr, urlTemplate: e.target.value }))
          }
          placeholder="https://api.example.com/{{version}}/users"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
        />

        {isExecuting ? (
          <button
            type="button"
            onClick={() => void cancelActiveExecution()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            Cancel
          </button>
        ) : (
          <button
            type="submit"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            Send
          </button>
        )}
      </form>

      <div className="flex items-center gap-1 border-b border-slate-800 px-4 pt-2">
        <button
          type="button"
          onClick={() => setActiveRequestTab('params')}
          className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
            activeRequestTab === 'params'
              ? 'border-blue-500 text-slate-100'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          Params{queryParams.length > 0 ? ` (${queryParams.length})` : ''}
        </button>

        <button
          type="button"
          onClick={() => setActiveRequestTab('headers')}
          className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
            activeRequestTab === 'headers'
              ? 'border-blue-500 text-slate-100'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          Headers{headers.length > 0 ? ` (${headers.length})` : ''}
        </button>

        <button
          type="button"
          onClick={() => setActiveRequestTab('body')}
          className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
            activeRequestTab === 'body'
              ? 'border-blue-500 text-slate-100'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          Body{body.type && body.type !== 'none' ? ` (${body.type})` : ''}
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        {activeRequestTab === 'params' && (
          <KeyValueTable
            entries={queryParams}
            onChange={(nextParams) =>
              updateDraft((curr) => ({ ...curr, queryParams: nextParams }))
            }
            keyPlaceholder="Query Param"
            valuePlaceholder="Value"
            emptyLabel="No query parameters configured."
          />
        )}

        {activeRequestTab === 'headers' && (
          <KeyValueTable
            entries={headers}
            onChange={(nextHeaders) =>
              updateDraft((curr) => ({ ...curr, headers: nextHeaders }))
            }
            keyPlaceholder="Header"
            valuePlaceholder="Value"
            emptyLabel="No request headers configured."
          />
        )}

        {activeRequestTab === 'body' && (
          <BodyEditor
            body={body}
            onChange={(nextBody) =>
              updateDraft((curr) => ({ ...curr, body: nextBody }))
            }
          />
        )}
      </div>
    </section>
  );
}

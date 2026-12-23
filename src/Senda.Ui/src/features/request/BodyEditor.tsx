import { Plus, Trash2, Wand2 } from 'lucide-react';
import { CodeEditor, type CodeEditorLanguage } from '../../editor/CodeEditor';
import { useTranslation } from '../../i18n';
import type {
  InspectedVariableDto,
  MultipartFieldDto,
  RequestBodyDto,
  RequestBodyType,
} from '../../ipc/types';
import { KeyValueTable } from './KeyValueTable';

interface BodyEditorProps {
  body: RequestBodyDto;
  onChange: (nextBody: RequestBodyDto) => void;
  documentKey?: string;
  variables?: ReadonlyMap<string, InspectedVariableDto>;
}

function inferRawLanguage(contentType: string | null | undefined): CodeEditorLanguage {
  const lower = (contentType ?? '').toLowerCase();
  if (lower.includes('xml')) {
    return 'xml';
  }
  if (lower.includes('json')) {
    return 'json';
  }
  return 'text';
}

export function BodyEditor({ body, onChange, documentKey = 'body', variables }: BodyEditorProps) {
  const { t } = useTranslation();
  const currentType = (body.type ?? 'none') as RequestBodyType;
  const bodyTypes: Array<{ value: RequestBodyType; label: string }> = [
    { value: 'none', label: t('body.none') },
    { value: 'json', label: t('body.json') },
    { value: 'raw', label: t('body.raw') },
    { value: 'formUrlEncoded', label: t('body.formUrlEncoded') },
    { value: 'multipart', label: t('body.multipart') },
  ];

  const handleTypeChange = (nextType: RequestBodyType) => {
    if (nextType === currentType) {
      return;
    }

    switch (nextType) {
      case 'none':
        onChange({ type: 'none' });
        break;
      case 'json':
        onChange({ type: 'json', content: body.content ?? '{\n  \n}' });
        break;
      case 'raw':
        onChange({
          type: 'raw',
          content: body.content ?? '',
          contentType: body.contentType ?? 'text/plain',
        });
        break;
      case 'formUrlEncoded':
        onChange({
          type: 'formUrlEncoded',
          fields: body.fields ?? [],
        });
        break;
      case 'multipart':
        onChange({
          type: 'multipart',
          parts: body.parts ?? [],
        });
        break;
    }
  };

  const handleFormatJson = () => {
    const raw = body.content ?? '';
    if (!raw.trim()) {
      return;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      onChange({ ...body, type: 'json', content: JSON.stringify(parsed, null, 2) });
    } catch {
      // Leave invalid/templated JSON untouched so user edits are never lost.
    }
  };

  const parts = body.parts ?? [];

  const updatePart = (index: number, patch: Partial<MultipartFieldDto>) => {
    const next = parts.map((part, idx) => (idx === index ? { ...part, ...patch } : part));
    onChange({ ...body, type: 'multipart', parts: next });
  };

  const removePart = (index: number) => {
    onChange({ ...body, type: 'multipart', parts: parts.filter((_, idx) => idx !== index) });
  };

  const addPart = () => {
    onChange({
      ...body,
      type: 'multipart',
      parts: [
        ...parts,
        { kind: 'text', name: '', value: '', filePath: null, fileName: null, enabled: true },
      ],
    });
  };

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/80 p-1">
          {bodyTypes.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => handleTypeChange(option.value)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                currentType === option.value
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        {currentType === 'json' && (
          <button
            type="button"
            onClick={handleFormatJson}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
            title={t('body.formatJsonTitle')}
          >
            <Wand2 className="h-3.5 w-3.5" />
            {t('body.formatJson')}
          </button>
        )}
      </div>

      {currentType === 'none' && (
        <div className="rounded-lg border border-dashed border-slate-800 px-4 py-8 text-center text-xs text-slate-500">
          {t('body.noneHint')}
        </div>
      )}

      {currentType === 'json' && (
        <CodeEditor
          value={body.content ?? ''}
          onChange={(nextContent) => onChange({ ...body, type: 'json', content: nextContent })}
          language="json"
          documentKey={`${documentKey}:json`}
          variables={variables}
          enableVariables
          placeholder={'{\n  "key": "{{value}}"\n}'}
          minHeight="240px"
          className="flex-1"
          ariaLabel={t('body.jsonAria')}
        />
      )}

      {currentType === 'raw' && (
        <div className="flex flex-1 flex-col gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400">{t('body.contentType')}</span>
            <input
              type="text"
              value={body.contentType ?? 'text/plain'}
              onChange={(e) => onChange({ ...body, type: 'raw', contentType: e.target.value })}
              placeholder="text/plain"
              className="w-64 rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1 font-mono text-xs text-slate-100 focus:border-blue-500/70 focus:outline-none"
            />
          </div>
          <CodeEditor
            value={body.content ?? ''}
            onChange={(nextContent) => onChange({ ...body, type: 'raw', content: nextContent })}
            language={inferRawLanguage(body.contentType)}
            documentKey={`${documentKey}:raw`}
            variables={variables}
            enableVariables
            placeholder={t('body.rawPlaceholder')}
            minHeight="210px"
            className="flex-1"
            ariaLabel={t('body.rawAria')}
          />
        </div>
      )}

      {currentType === 'formUrlEncoded' && (
        <KeyValueTable
          entries={body.fields ?? []}
          onChange={(nextFields) =>
            onChange({ ...body, type: 'formUrlEncoded', fields: nextFields })
          }
          variables={variables}
          enableTemplateValues
          documentKeyPrefix={`${documentKey}:form`}
          keyPlaceholder={t('body.formField')}
          valuePlaceholder={t('common.value')}
          emptyLabel={t('body.emptyFormFields')}
        />
      )}

      {currentType === 'multipart' && (
        <div className="flex flex-col gap-2">
          {parts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 px-3 py-5 text-center text-xs text-slate-500">
              {t('body.emptyMultipart')}
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-slate-800">
              <table className="w-full table-fixed border-collapse text-left text-xs">
                <thead className="bg-slate-900/90 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="w-9 px-2 py-2 text-center">{t('common.on')}</th>
                    <th className="w-24 px-2 py-2">{t('body.multipartKind')}</th>
                    <th className="w-[28%] px-2 py-2">{t('body.multipartName')}</th>
                    <th className="px-2 py-2">{t('body.multipartValueOrPath')}</th>
                    <th className="w-9 px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 bg-slate-950/50">
                  {parts.map((part, index) => (
                    <tr key={index}>
                      <td className="px-2 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={part.enabled !== false}
                          onChange={(e) => updatePart(index, { enabled: e.target.checked })}
                          className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 accent-blue-500"
                        />
                      </td>
                      <td className="px-1.5 py-1.5">
                        <select
                          value={part.kind}
                          onChange={(e) => updatePart(index, { kind: e.target.value })}
                          className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-xs text-slate-200 focus:outline-none"
                        >
                          <option value="text">{t('body.multipartText')}</option>
                          <option value="file">{t('body.multipartFile')}</option>
                        </select>
                      </td>
                      <td className="min-w-0 overflow-hidden px-1.5 py-1.5">
                        <input
                          type="text"
                          value={part.name}
                          title={part.name || undefined}
                          onChange={(e) => updatePart(index, { name: e.target.value })}
                          placeholder="field_name"
                          className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs text-slate-100 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                        />
                      </td>
                      <td className="min-w-0 overflow-hidden px-1.5 py-1.5">
                        {part.kind === 'file' ? (
                          <input
                            type="text"
                            value={part.filePath ?? ''}
                            title={part.filePath || undefined}
                            onChange={(e) => updatePart(index, { filePath: e.target.value })}
                            placeholder={t('body.multipartFilePathPlaceholder')}
                            className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs text-slate-100 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                          />
                        ) : (
                          <input
                            type="text"
                            value={part.value ?? ''}
                            title={part.value || undefined}
                            onChange={(e) => updatePart(index, { value: e.target.value })}
                            placeholder={t('body.multipartValuePlaceholder')}
                            className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs text-slate-100 focus:border-slate-700 focus:bg-slate-900 focus:outline-none"
                          />
                        )}
                      </td>
                      <td className="px-1.5 py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => removePart(index)}
                          className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                          aria-label={t('body.removePartAria', { index: index + 1 })}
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
              onClick={addPart}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700/80 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('body.addPart')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

import { useMemo } from 'react';
import { Shield, ShieldOff } from 'lucide-react';
import { TemplateInput } from '../../editor/TemplateInput';
import type { AuthDefinitionDto, AuthTypeDto, InspectedVariableDto } from '../../ipc/types';

export interface AuthEditorProps {
  value: AuthDefinitionDto | null | undefined;
  onChange: (next: AuthDefinitionDto) => void;
  variables: ReadonlyMap<string, InspectedVariableDto>;
  documentKeyPrefix: string;
  allowInherit?: boolean;
  inheritedSource?: string | null;
  inheritedType?: string | null;
}

const AUTH_TYPE_LABELS: Record<AuthTypeDto, string> = {
  inherit: 'Inherit from parent',
  none: 'No Auth',
  bearer: 'Bearer Token',
  basic: 'Basic Auth',
  apiKey: 'API Key',
  oauth2ClientCredentials: 'OAuth 2.0 (Client Credentials)',
};

export function AuthEditor({
  value,
  onChange,
  variables,
  documentKeyPrefix,
  allowInherit = true,
  inheritedSource,
  inheritedType,
}: AuthEditorProps) {
  const current: AuthDefinitionDto = value ?? { type: allowInherit ? 'inherit' : 'none' };
  const activeType: AuthTypeDto = current.type ?? (allowInherit ? 'inherit' : 'none');

  const availableTypes = useMemo<AuthTypeDto[]>(
    () =>
      allowInherit
        ? ['inherit', 'none', 'bearer', 'basic', 'apiKey', 'oauth2ClientCredentials']
        : ['none', 'bearer', 'basic', 'apiKey', 'oauth2ClientCredentials'],
    [allowInherit],
  );

  const handleTypeChange = (nextType: AuthTypeDto) => {
    onChange({
      ...current,
      type: nextType,
      prefix: current.prefix ?? 'Bearer',
      placement: current.placement ?? 'header',
      clientAuthMode: current.clientAuthMode ?? 'body',
    });
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Auth Type
        </label>
        <select
          value={activeType}
          onChange={(e) => handleTypeChange(e.target.value as AuthTypeDto)}
          className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
        >
          {availableTypes.map((t) => (
            <option key={t} value={t}>
              {AUTH_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>

      {activeType === 'inherit' && (
        <div className="flex items-start gap-2 rounded-md border border-slate-800 bg-slate-900/50 p-3 text-slate-300">
          <Shield className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
          <div className="space-y-1">
            <p className="font-medium">
              {inheritedSource && inheritedSource !== 'None'
                ? `Inheriting ${inheritedType ?? 'auth'} from ${inheritedSource}`
                : 'No parent auth configured (effective: None)'}
            </p>
            <p className="text-[11px] text-slate-500">
              Override by selecting a specific authentication type above, or choose &quot;No Auth&quot; to disable inheritance.
            </p>
          </div>
        </div>
      )}

      {activeType === 'none' && (
        <div className="flex items-center gap-2 rounded-md border border-slate-800 bg-slate-900/40 p-3 text-slate-400">
          <ShieldOff className="h-4 w-4 shrink-0 text-slate-500" />
          <span>No authentication header or query parameter will be added automatically.</span>
        </div>
      )}

      {activeType === 'bearer' && (
        <div className="grid gap-3 rounded-md border border-slate-800 bg-slate-900/30 p-3 sm:grid-cols-[160px_1fr]">
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Prefix</span>
            <TemplateInput
              value={current.prefix ?? 'Bearer'}
              onChange={(next) => onChange({ ...current, prefix: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:prefix`}
              placeholder="Bearer"
              ariaLabel="Bearer auth prefix"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Token</span>
            <TemplateInput
              value={current.token ?? ''}
              onChange={(next) => onChange({ ...current, token: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:token`}
              placeholder="{{apiToken}}"
              ariaLabel="Bearer token"
            />
          </label>
        </div>
      )}

      {activeType === 'basic' && (
        <div className="grid gap-3 rounded-md border border-slate-800 bg-slate-900/30 p-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Username</span>
            <TemplateInput
              value={current.username ?? ''}
              onChange={(next) => onChange({ ...current, username: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:username`}
              placeholder="{{username}}"
              ariaLabel="Basic auth username"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Password</span>
            <TemplateInput
              value={current.password ?? ''}
              onChange={(next) => onChange({ ...current, password: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:password`}
              placeholder="{{password}}"
              ariaLabel="Basic auth password"
            />
          </label>
        </div>
      )}

      {activeType === 'apiKey' && (
        <div className="grid gap-3 rounded-md border border-slate-800 bg-slate-900/30 p-3 sm:grid-cols-[1fr_1fr_140px]">
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Key</span>
            <TemplateInput
              value={current.key ?? ''}
              onChange={(next) => onChange({ ...current, key: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:key`}
              placeholder="X-Api-Key"
              ariaLabel="API key name"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Value</span>
            <TemplateInput
              value={current.value ?? ''}
              onChange={(next) => onChange({ ...current, value: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:value`}
              placeholder="{{apiKey}}"
              ariaLabel="API key value"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Add to</span>
            <select
              value={current.placement ?? 'header'}
              onChange={(e) =>
                onChange({ ...current, placement: e.target.value as 'header' | 'query' })
              }
              className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              <option value="header">Header</option>
              <option value="query">Query Param</option>
            </select>
          </label>
        </div>
      )}

      {activeType === 'oauth2ClientCredentials' && (
        <div className="grid gap-3 rounded-md border border-slate-800 bg-slate-900/30 p-3 sm:grid-cols-2">
          <label className="space-y-1 sm:col-span-2">
            <span className="text-[11px] font-medium text-slate-400">Token URL</span>
            <TemplateInput
              value={current.tokenUrl ?? ''}
              onChange={(next) => onChange({ ...current, tokenUrl: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:tokenUrl`}
              placeholder="{{baseUrl}}/oauth/token"
              ariaLabel="OAuth2 token URL"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Client ID</span>
            <TemplateInput
              value={current.clientId ?? ''}
              onChange={(next) => onChange({ ...current, clientId: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:clientId`}
              placeholder="{{clientId}}"
              ariaLabel="OAuth2 client ID"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Client Secret</span>
            <TemplateInput
              value={current.clientSecret ?? ''}
              onChange={(next) => onChange({ ...current, clientSecret: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:clientSecret`}
              placeholder="{{clientSecret}}"
              ariaLabel="OAuth2 client secret"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Scope (optional)</span>
            <TemplateInput
              value={current.scope ?? ''}
              onChange={(next) => onChange({ ...current, scope: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:scope`}
              placeholder="read:items write:items"
              ariaLabel="OAuth2 scope"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">Audience (optional)</span>
            <TemplateInput
              value={current.audience ?? ''}
              onChange={(next) => onChange({ ...current, audience: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:audience`}
              placeholder="https://api.example.com"
              ariaLabel="OAuth2 audience"
            />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="text-[11px] font-medium text-slate-400">Client Authentication</span>
            <select
              value={current.clientAuthMode ?? 'body'}
              onChange={(e) =>
                onChange({ ...current, clientAuthMode: e.target.value as 'body' | 'basicHeader' })
              }
              className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none sm:w-64"
            >
              <option value="body">Send client credentials in body</option>
              <option value="basicHeader">Send as Basic Auth header</option>
            </select>
          </label>
          <p className="text-[11px] text-slate-500 sm:col-span-2">
            Tokens are cached in memory and automatically refreshed when fewer than 30 seconds remain.
          </p>
        </div>
      )}

      <p className="text-[11px] text-slate-500">
        Tip: Use <code className="rounded bg-slate-800 px-1 text-slate-300">{'{{secretVar}}'}</code> for tokens and passwords so secrets stay out of Git. Manual <code className="rounded bg-slate-800 px-1 text-slate-300">Authorization</code> headers always take precedence.
      </p>
    </div>
  );
}

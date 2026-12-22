import { useMemo } from 'react';
import { Shield, ShieldOff } from 'lucide-react';
import { TemplateInput } from '../../editor/TemplateInput';
import { useTranslation } from '../../i18n';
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

export function AuthEditor({
  value,
  onChange,
  variables,
  documentKeyPrefix,
  allowInherit = true,
  inheritedSource,
  inheritedType,
}: AuthEditorProps) {
  const { t } = useTranslation();
  const current: AuthDefinitionDto = value ?? { type: allowInherit ? 'inherit' : 'none' };
  const activeType: AuthTypeDto = current.type ?? (allowInherit ? 'inherit' : 'none');

  const authTypeLabels: Record<AuthTypeDto, string> = {
    inherit: t('auth.typeInherit'),
    none: t('auth.typeNone'),
    bearer: t('auth.typeBearer'),
    basic: t('auth.typeBasic'),
    apiKey: t('auth.typeApiKey'),
    oauth2ClientCredentials: t('auth.typeOauth2ClientCredentials'),
  };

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
          {t('auth.typeLabel')}
        </label>
        <select
          value={activeType}
          onChange={(e) => handleTypeChange(e.target.value as AuthTypeDto)}
          className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
        >
          {availableTypes.map((typeOption) => (
            <option key={typeOption} value={typeOption}>
              {authTypeLabels[typeOption]}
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
                ? t('auth.inheritingFrom', {
                    type: inheritedType ?? 'auth',
                    source: inheritedSource,
                  })
                : t('auth.noParentAuth')}
            </p>
            <p className="text-[11px] text-slate-500">{t('auth.inheritHint')}</p>
          </div>
        </div>
      )}

      {activeType === 'none' && (
        <div className="flex items-center gap-2 rounded-md border border-slate-800 bg-slate-900/40 p-3 text-slate-400">
          <ShieldOff className="h-4 w-4 shrink-0 text-slate-500" />
          <span>{t('auth.noneHint')}</span>
        </div>
      )}

      {activeType === 'bearer' && (
        <div className="grid gap-3 rounded-md border border-slate-800 bg-slate-900/30 p-3 sm:grid-cols-[160px_1fr]">
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">{t('auth.prefix')}</span>
            <TemplateInput
              value={current.prefix ?? 'Bearer'}
              onChange={(next) => onChange({ ...current, prefix: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:prefix`}
              placeholder="Bearer"
              ariaLabel={t('auth.prefixAria')}
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">{t('auth.token')}</span>
            <TemplateInput
              value={current.token ?? ''}
              onChange={(next) => onChange({ ...current, token: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:token`}
              placeholder="{{apiToken}}"
              ariaLabel={t('auth.tokenAria')}
            />
          </label>
        </div>
      )}

      {activeType === 'basic' && (
        <div className="grid gap-3 rounded-md border border-slate-800 bg-slate-900/30 p-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">{t('auth.username')}</span>
            <TemplateInput
              value={current.username ?? ''}
              onChange={(next) => onChange({ ...current, username: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:username`}
              placeholder="{{username}}"
              ariaLabel={t('auth.usernameAria')}
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">{t('auth.password')}</span>
            <TemplateInput
              value={current.password ?? ''}
              onChange={(next) => onChange({ ...current, password: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:password`}
              placeholder="{{password}}"
              ariaLabel={t('auth.passwordAria')}
            />
          </label>
        </div>
      )}

      {activeType === 'apiKey' && (
        <div className="grid gap-3 rounded-md border border-slate-800 bg-slate-900/30 p-3 sm:grid-cols-[1fr_1fr_140px]">
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">{t('auth.key')}</span>
            <TemplateInput
              value={current.key ?? ''}
              onChange={(next) => onChange({ ...current, key: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:key`}
              placeholder="X-Api-Key"
              ariaLabel={t('auth.keyAria')}
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">{t('auth.value')}</span>
            <TemplateInput
              value={current.value ?? ''}
              onChange={(next) => onChange({ ...current, value: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:value`}
              placeholder="{{apiKey}}"
              ariaLabel={t('auth.valueAria')}
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">{t('auth.addTo')}</span>
            <select
              value={current.placement ?? 'header'}
              onChange={(e) =>
                onChange({ ...current, placement: e.target.value as 'header' | 'query' })
              }
              className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              <option value="header">{t('auth.placementHeader')}</option>
              <option value="query">{t('auth.placementQuery')}</option>
            </select>
          </label>
        </div>
      )}

      {activeType === 'oauth2ClientCredentials' && (
        <div className="grid gap-3 rounded-md border border-slate-800 bg-slate-900/30 p-3 sm:grid-cols-2">
          <label className="space-y-1 sm:col-span-2">
            <span className="text-[11px] font-medium text-slate-400">{t('auth.tokenUrl')}</span>
            <TemplateInput
              value={current.tokenUrl ?? ''}
              onChange={(next) => onChange({ ...current, tokenUrl: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:tokenUrl`}
              placeholder="{{baseUrl}}/oauth/token"
              ariaLabel={t('auth.tokenUrlAria')}
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">{t('auth.clientId')}</span>
            <TemplateInput
              value={current.clientId ?? ''}
              onChange={(next) => onChange({ ...current, clientId: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:clientId`}
              placeholder="{{clientId}}"
              ariaLabel={t('auth.clientIdAria')}
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">{t('auth.clientSecret')}</span>
            <TemplateInput
              value={current.clientSecret ?? ''}
              onChange={(next) => onChange({ ...current, clientSecret: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:clientSecret`}
              placeholder="{{clientSecret}}"
              ariaLabel={t('auth.clientSecretAria')}
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">
              {t('auth.scopeOptional')}
            </span>
            <TemplateInput
              value={current.scope ?? ''}
              onChange={(next) => onChange({ ...current, scope: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:scope`}
              placeholder="read:items write:items"
              ariaLabel={t('auth.scopeAria')}
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">
              {t('auth.audienceOptional')}
            </span>
            <TemplateInput
              value={current.audience ?? ''}
              onChange={(next) => onChange({ ...current, audience: next })}
              variables={variables}
              documentKey={`${documentKeyPrefix}:auth:audience`}
              placeholder="https://api.example.com"
              ariaLabel={t('auth.audienceAria')}
            />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="text-[11px] font-medium text-slate-400">{t('auth.clientAuth')}</span>
            <select
              value={current.clientAuthMode ?? 'body'}
              onChange={(e) =>
                onChange({ ...current, clientAuthMode: e.target.value as 'body' | 'basicHeader' })
              }
              className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none sm:w-64"
            >
              <option value="body">{t('auth.clientAuthBody')}</option>
              <option value="basicHeader">{t('auth.clientAuthBasicHeader')}</option>
            </select>
          </label>
          <p className="text-[11px] text-slate-500 sm:col-span-2">{t('auth.oauthCacheHint')}</p>
        </div>
      )}

      <p className="text-[11px] text-slate-500">
        {t('auth.tipPrefix')}{' '}
        <code className="rounded bg-slate-800 px-1 text-slate-300">{'{{secretVar}}'}</code>{' '}
        {t('auth.tipMiddle')}{' '}
        <code className="rounded bg-slate-800 px-1 text-slate-300">Authorization</code>{' '}
        {t('auth.tipSuffix')}
      </p>
    </div>
  );
}

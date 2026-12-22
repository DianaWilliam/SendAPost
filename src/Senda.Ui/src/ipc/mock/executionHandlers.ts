import {
  IpcErrorCodes,
  RpcClientError,
  type AuthDefinitionDto,
  type CancelExecutionParams,
  type DeleteHttpHistoryParams,
  type ExecuteRequestParams,
  type ExecuteRequestResultDto,
  type ExportCurlParams,
  type ExportCurlResultDto,
  type GetHttpHistoryParams,
  type HttpHistoryEntryDto,
  type ImportCurlParams,
  type ImportCurlResultDto,
  type KeyValueEntryDto,
  type ListHttpHistoryParams,
  type PreviewResolveParams,
  type RequestDto,
  type ResolvedVariableInfoDto,
} from '../types';
import type { MockContext, MockHandlerFn } from './mockContext';

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
  'x-auth-token',
]);

function resolveDynamicVariable(key: string): string | null {
  switch (key) {
    case '$guid':
    case '$uuid':
      return crypto.randomUUID();
    case '$timestamp':
      return String(Math.floor(Date.now() / 1000));
    case '$timestampMs':
      return String(Date.now());
    case '$isoTimestamp':
      return new Date().toISOString();
    case '$randomInt':
      return String(Math.floor(Math.random() * 1000));
    case '$randomHex':
      return Array.from({ length: 8 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
    case '$randomEmail':
      return `user${Math.floor(Math.random() * 10000)}@example.com`;
    case '$randomBool':
      return Math.random() >= 0.5 ? 'true' : 'false';
    default:
      return null;
  }
}

function encodeBase64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

function resolveEffectiveAuth(
  ctx: MockContext,
  request: RequestDto,
): { auth: AuthDefinitionDto | null; source: string } {
  if (request.auth && request.auth.type && request.auth.type !== 'inherit') {
    return {
      auth: request.auth,
      source: request.auth.type === 'none' ? 'None' : 'Request',
    };
  }

  const ws = ctx.workspace;
  if (ws) {
    const persisted = ws.requests.find((r) => r.request.id === request.id);
    if (persisted) {
      const parts = persisted.relativePath.replace(/^collections\/?/, '').split('/');
      parts.pop();
      while (parts.length > 0) {
        const folderRel = parts.join('/');
        const folder = ws.folders.find((f) => f.folder.relativePath === folderRel);
        if (folder?.folder.auth && folder.folder.auth.type !== 'inherit') {
          return {
            auth: folder.folder.auth,
            source: folder.folder.auth.type === 'none' ? 'None' : `Folder (${folder.folder.name})`,
          };
        }
        parts.pop();
      }
    }

    if (ws.config.auth && ws.config.auth.type !== 'inherit') {
      return {
        auth: ws.config.auth,
        source: ws.config.auth.type === 'none' ? 'None' : 'Workspace',
      };
    }
  }

  return { auth: null, source: 'None' };
}

function resolveRequestMock(
  ctx: MockContext,
  request: RequestDto,
  environmentId: string | null,
  revealSecrets = false,
) {
  const effectiveEnvId = environmentId ?? ctx.workspace?.activeEnvironmentId ?? null;
  const inspected = ctx.inspectVariables(effectiveEnvId);
  const unresolved = new Set<string>();
  const resolvedVars = new Map<string, ResolvedVariableInfoDto>();
  const secretValues = new Set<string>();

  const getSecretValue = (key: string, layer: string): string | null => {
    const normalizedLayer = layer.toLowerCase();
    if (normalizedLayer === 'runtime') {
      return ctx.runtimeVariables.get(key)?.value ?? null;
    }
    if (normalizedLayer === 'environment' && effectiveEnvId) {
      return ctx.secretStore.get(`${effectiveEnvId}:${key}`) ?? null;
    }
    if (normalizedLayer === 'workspace') {
      return ctx.secretStore.get(`workspace:${key}`) ?? null;
    }
    if (normalizedLayer === 'global') {
      return ctx.secretStore.get(`global:${key}`) ?? null;
    }
    if (effectiveEnvId && ctx.secretStore.has(`${effectiveEnvId}:${key}`)) {
      return ctx.secretStore.get(`${effectiveEnvId}:${key}`) ?? null;
    }
    return ctx.secretStore.get(`workspace:${key}`) ?? ctx.secretStore.get(`global:${key}`) ?? null;
  };

  interface MergedVarEntry {
    key: string;
    effectiveLayer: string;
    isSecret: boolean;
    previewValue: string;
    rawSecretValue: string | null;
  }

  const varMap = new Map<string, MergedVarEntry>();
  for (const v of inspected.variables) {
    const rawSecret = v.isSecret ? getSecretValue(v.key, v.effectiveLayer) : null;
    varMap.set(v.key, {
      key: v.key,
      effectiveLayer: v.effectiveLayer,
      isSecret: v.isSecret,
      previewValue: v.previewValue,
      rawSecretValue: rawSecret,
    });
  }

  for (const rv of request.variables ?? []) {
    if (rv.enabled === false || !rv.key.trim()) {
      continue;
    }
    if (varMap.get(rv.key)?.effectiveLayer === 'Runtime') {
      continue;
    }
    const isSecret = Boolean(rv.isSecret);
    const val = rv.value ?? '';
    varMap.set(rv.key, {
      key: rv.key,
      effectiveLayer: 'Request',
      isSecret,
      previewValue: isSecret ? (val ? '••••••' : '') : val,
      rawSecretValue: isSecret ? val : null,
    });
  }

  for (const [key, entry] of ctx.runtimeVariables.entries()) {
    varMap.set(key, {
      key,
      effectiveLayer: 'Runtime',
      isSecret: entry.isSecret,
      previewValue: entry.isSecret ? (entry.value ? '••••••' : '') : entry.value,
      rawSecretValue: entry.isSecret ? entry.value : null,
    });
  }

  const interpolate = (input: string): string =>
    input.replace(/\{\{\s*([^{}\r\n]+?)\s*\}\}/g, (_match, rawKey: string) => {
      const key = rawKey.trim();
      if (key.startsWith('$')) {
        const dynamicVal = resolveDynamicVariable(key);
        if (dynamicVal !== null) {
          resolvedVars.set(key, {
            key,
            sourceLayer: 'Dynamic',
            isSecret: false,
            preview: dynamicVal,
            isDynamic: true,
          });
          return dynamicVal;
        }
      }

      const found = varMap.get(key);
      if (!found) {
        unresolved.add(key);
        return `{{${key}}}`;
      }

      if (found.isSecret && found.rawSecretValue) {
        secretValues.add(found.rawSecretValue);
      }

      resolvedVars.set(key, {
        key,
        sourceLayer: found.effectiveLayer,
        isSecret: found.isSecret,
        preview: found.previewValue,
      });

      if (!found.isSecret) {
        return found.previewValue;
      }
      if (revealSecrets) {
        return found.rawSecretValue ?? found.previewValue;
      }
      return '***';
    });

  let baseUrl = interpolate(request.urlTemplate ?? '');

  const enabledPathParams = new Map<string, string>();
  for (const pp of request.pathParams ?? []) {
    if (pp.enabled !== false && pp.key.trim()) {
      enabledPathParams.set(pp.key.trim(), interpolate(pp.value));
    }
  }
  if (enabledPathParams.size > 0) {
    baseUrl = baseUrl.replace(/:([a-zA-Z_][a-zA-Z0-9_]*)/g, (full, paramKey: string) => {
      const val = enabledPathParams.get(paramKey);
      return val !== undefined ? encodeURIComponent(val) : full;
    });
  }

  const enabledParams = (request.queryParams ?? []).filter(
    (p) => p.enabled !== false && p.key.trim(),
  );
  const queryPairs: Array<{ key: string; value: string }> = enabledParams.map((p) => ({
    key: interpolate(p.key),
    value: interpolate(p.value),
  }));

  const headers: KeyValueEntryDto[] = (request.headers ?? [])
    .filter((h) => h.enabled !== false && h.key.trim())
    .map((h) => ({
      key: interpolate(h.key),
      value: interpolate(h.value),
      enabled: true,
    }));

  const { auth: effectiveAuth, source: effectiveAuthSource } = resolveEffectiveAuth(ctx, request);
  let hasAuthMaskedSecrets = false;
  let maskedQueryAuthKey: string | null = null;

  if (effectiveAuth && effectiveAuth.type !== 'none' && effectiveAuth.type !== 'inherit') {
    const hasManualAuthHeader = headers.some((h) => h.key.trim().toLowerCase() === 'authorization');

    if (effectiveAuth.type === 'bearer' && !hasManualAuthHeader) {
      const prefix = interpolate(effectiveAuth.prefix?.trim() || 'Bearer');
      const tokenVal = interpolate(effectiveAuth.token ?? '');
      if (effectiveAuth.token) {
        if (revealSecrets) {
          secretValues.add(tokenVal);
          headers.push({
            key: 'Authorization',
            value: `${prefix} ${tokenVal}`.trim(),
            enabled: true,
          });
        } else {
          hasAuthMaskedSecrets = true;
          headers.push({ key: 'Authorization', value: `${prefix} ***`.trim(), enabled: true });
        }
      }
    } else if (effectiveAuth.type === 'basic' && !hasManualAuthHeader) {
      const basicUser = interpolate(effectiveAuth.username ?? '');
      const basicSecret = interpolate(effectiveAuth.password ?? '');
      if (revealSecrets) {
        if (basicSecret) {
          secretValues.add(basicSecret);
        }
        const encoded = encodeBase64Utf8([basicUser, basicSecret].join(':'));
        secretValues.add(encoded);
        headers.push({ key: 'Authorization', value: `Basic ${encoded}`, enabled: true });
      } else {
        hasAuthMaskedSecrets = true;
        headers.push({ key: 'Authorization', value: 'Basic ***', enabled: true });
      }
    } else if (effectiveAuth.type === 'apiKey') {
      const keyName = interpolate(effectiveAuth.key ?? '').trim();
      const rawVal = interpolate(effectiveAuth.value ?? '');
      if (keyName) {
        if (effectiveAuth.placement === 'query') {
          const hasManualQuery = queryPairs.some(
            (q) => q.key.trim().toLowerCase() === keyName.toLowerCase(),
          );
          if (!hasManualQuery) {
            maskedQueryAuthKey = keyName;
            if (revealSecrets) {
              if (rawVal) {
                secretValues.add(rawVal);
              }
              queryPairs.push({ key: keyName, value: rawVal });
            } else {
              hasAuthMaskedSecrets = true;
              queryPairs.push({ key: keyName, value: '***' });
            }
          }
        } else {
          const hasManualHeader = headers.some(
            (h) => h.key.trim().toLowerCase() === keyName.toLowerCase(),
          );
          if (!hasManualHeader) {
            if (revealSecrets) {
              if (rawVal) {
                secretValues.add(rawVal);
              }
              headers.push({ key: keyName, value: rawVal, enabled: true });
            } else {
              hasAuthMaskedSecrets = true;
              headers.push({ key: keyName, value: '***', enabled: true });
            }
          }
        }
      }
    }
  }

  let finalUrl = baseUrl;
  if (queryPairs.length > 0) {
    const qs = queryPairs
      .map((p) => `${encodeURIComponent(p.key)}=${encodeURIComponent(p.value)}`)
      .join('&');
    finalUrl += (finalUrl.includes('?') ? '&' : '?') + qs;
  }

  const resolvedBody = request.body?.content ? interpolate(request.body.content) : null;

  return {
    url: finalUrl,
    headers,
    resolvedBody,
    unresolved: Array.from(unresolved),
    resolvedVars: Array.from(resolvedVars.values()),
    hasAuthMaskedSecrets,
    effectiveAuthSource,
    secretValues: Array.from(secretValues).filter((s) => s.length > 0),
    maskedQueryAuthKey,
  };
}

function tokenizeMockCurl(input: string): string[] {
  const normalized = input.replace(/[\\`^]\r?\n/g, ' ');
  const tokens: string[] = [];
  let current = '';
  let hasToken = false;
  let i = 0;

  while (i < normalized.length) {
    const c = normalized[i];
    if (/\s/.test(c)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      i++;
      continue;
    }
    if (c === "'") {
      hasToken = true;
      i++;
      while (i < normalized.length) {
        if (normalized[i] === "'") {
          if (normalized[i + 1] === "'") {
            current += "'";
            i += 2;
            continue;
          }
          i++;
          break;
        }
        current += normalized[i++];
      }
      continue;
    }
    if (c === '"') {
      hasToken = true;
      i++;
      while (i < normalized.length && normalized[i] !== '"') {
        if ((normalized[i] === '\\' || normalized[i] === '`') && i + 1 < normalized.length) {
          current += normalized[i + 1];
          i += 2;
        } else {
          current += normalized[i++];
        }
      }
      i++;
      continue;
    }
    hasToken = true;
    current += normalized[i++];
  }

  if (hasToken) {
    tokens.push(current);
  }
  return tokens;
}

function importMockCurl(params: ImportCurlParams): ImportCurlResultDto {
  const raw = (params.curlCommand ?? '').trim();
  if (!raw) {
    return {
      isSuccess: false,
      request: null,
      warnings: [],
      errorMessage: 'cURL command cannot be empty.',
    };
  }

  const tokens = tokenizeMockCurl(raw);
  let idx = tokens[0] === '$' && tokens.length > 1 ? 1 : 0;
  if (tokens[idx] && /^(?:.*[/\\])?curl(?:\.exe)?$/i.test(tokens[idx])) {
    idx++;
  }

  let method: string | null = null;
  let url = '';
  let useGet = false;
  let verifySsl = true;
  let followRedirects = false;
  let hasTransportFlag = false;
  const headers: Array<{ key: string; value: string; enabled: boolean }> = [];
  const dataParts: string[] = [];
  const formParts: Array<{
    kind: 'text' | 'file';
    name: string;
    value?: string;
    filePath?: string;
    enabled: boolean;
  }> = [];
  const warnings: string[] = [];

  for (let i = idx; i < tokens.length; i++) {
    const token = tokens[i];
    if ((token === '-X' || token === '--request') && i + 1 < tokens.length) {
      method = tokens[++i].toUpperCase();
    } else if (token === '--url' && i + 1 < tokens.length) {
      url = tokens[++i];
    } else if ((token === '-H' || token === '--header') && i + 1 < tokens.length) {
      const hdr = tokens[++i];
      const colon = hdr.indexOf(':');
      if (colon > 0) {
        headers.push({
          key: hdr.slice(0, colon).trim(),
          value: hdr.slice(colon + 1).trim(),
          enabled: true,
        });
      } else {
        warnings.push(`Ignored malformed header '${hdr}'.`);
      }
    } else if (
      (token === '-d' ||
        token === '--data' ||
        token === '--data-raw' ||
        token === '--data-binary' ||
        token === '--data-ascii' ||
        token === '--data-urlencode') &&
      i + 1 < tokens.length
    ) {
      dataParts.push(tokens[++i]);
    } else if (
      (token === '-F' || token === '--form' || token === '--form-string') &&
      i + 1 < tokens.length
    ) {
      const field = tokens[++i];
      const eq = field.indexOf('=');
      if (eq > 0) {
        const name = field.slice(0, eq).trim();
        const val = field.slice(eq + 1);
        if (token !== '--form-string' && val.startsWith('@')) {
          formParts.push({
            kind: 'file',
            name,
            filePath: val.slice(1).split(';')[0],
            enabled: true,
          });
        } else {
          formParts.push({ kind: 'text', name, value: val, enabled: true });
        }
      }
    } else if ((token === '-u' || token === '--user') && i + 1 < tokens.length) {
      const creds = tokens[++i];
      headers.push({ key: 'Authorization', value: `Basic ${btoa(creds)}`, enabled: true });
    } else if ((token === '-A' || token === '--user-agent') && i + 1 < tokens.length) {
      headers.push({ key: 'User-Agent', value: tokens[++i], enabled: true });
    } else if ((token === '-b' || token === '--cookie') && i + 1 < tokens.length) {
      headers.push({ key: 'Cookie', value: tokens[++i], enabled: true });
    } else if (token === '-G' || token === '--get') {
      useGet = true;
    } else if (token === '-k' || token === '--insecure') {
      hasTransportFlag = true;
      verifySsl = false;
    } else if (token === '-L' || token === '--location') {
      hasTransportFlag = true;
      followRedirects = true;
    } else if (
      token === '--compressed' ||
      token === '-s' ||
      token === '--silent' ||
      token === '-S' ||
      token === '-i' ||
      token === '-v'
    ) {
      // Ignored flags
    } else if (!token.startsWith('-') && !url) {
      url = token;
    }
  }

  if (!url) {
    return {
      isSuccess: false,
      request: null,
      warnings,
      errorMessage: 'No URL found in cURL command.',
    };
  }

  if (!url.includes('://') && !url.startsWith('{{')) {
    url = `https://${url}`;
  }

  const qIdx = url.indexOf('?');
  let baseUrl = url;
  const queryParams: Array<{ key: string; value: string; enabled: boolean }> = [];
  if (qIdx >= 0) {
    baseUrl = url.slice(0, qIdx);
    const qs = url.slice(qIdx + 1).split('#')[0];
    for (const pair of qs.split('&').filter(Boolean)) {
      const eq = pair.indexOf('=');
      if (eq >= 0) {
        queryParams.push({
          key: decodeURIComponent(pair.slice(0, eq).replace(/\+/g, ' ')),
          value: decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' ')),
          enabled: true,
        });
      } else {
        queryParams.push({ key: decodeURIComponent(pair), value: '', enabled: true });
      }
    }
  }

  let body: RequestDto['body'] = { type: 'none' };
  if (formParts.length > 0) {
    body = { type: 'multipart', parts: formParts };
  } else if (useGet && dataParts.length > 0) {
    for (const part of dataParts.join('&').split('&').filter(Boolean)) {
      const eq = part.indexOf('=');
      if (eq >= 0) {
        queryParams.push({ key: part.slice(0, eq), value: part.slice(eq + 1), enabled: true });
      }
    }
  } else if (dataParts.length > 0) {
    const combined = dataParts.join('&');
    const ct = headers.find((h) => h.key.toLowerCase() === 'content-type')?.value ?? '';
    if (ct.includes('x-www-form-urlencoded')) {
      body = {
        type: 'formUrlEncoded',
        fields: combined
          .split('&')
          .filter(Boolean)
          .map((p) => {
            const eq = p.indexOf('=');
            return {
              key: eq >= 0 ? p.slice(0, eq) : p,
              value: eq >= 0 ? p.slice(eq + 1) : '',
              enabled: true,
            };
          }),
      };
    } else {
      try {
        const parsed = JSON.parse(combined);
        body = { type: 'json', content: JSON.stringify(parsed, null, 2) };
      } catch {
        body = ct.includes('json')
          ? { type: 'json', content: combined }
          : {
              type: 'raw',
              content: combined,
              contentType: ct.split(';')[0].trim() || 'text/plain',
            };
      }
    }
  }

  const finalMethod = method ?? (body.type !== 'none' ? 'POST' : 'GET');
  const pathPart =
    baseUrl
      .replace(/^https?:\/\/[^/]+/, '')
      .split('/')
      .filter(Boolean)
      .pop() ?? baseUrl;

  return {
    isSuccess: true,
    request: {
      id: crypto.randomUUID(),
      name: `${finalMethod} ${pathPart}`.slice(0, 80),
      method: finalMethod,
      urlTemplate: baseUrl,
      queryParams,
      headers,
      body,
      transport: hasTransportFlag ? { verifySsl, followRedirects } : null,
    },
    warnings,
    errorMessage: null,
  };
}

function exportMockCurl(ctx: MockContext, params: ExportCurlParams): ExportCurlResultDto {
  const req = params.request;
  const mode = params.mode === 'template' ? 'template' : 'resolved';
  const format = params.format === 'powershell' ? 'powershell' : 'bash';
  const revealSecrets = Boolean(params.revealSecrets);
  const envId = params.environmentId ?? ctx.workspace?.activeEnvironmentId ?? null;

  const inspected = ctx.inspectVariables(envId);
  const varMap = new Map(inspected.variables.map((v) => [v.key, v]));
  const unresolved = new Set<string>();
  const resolvedVars = new Map<
    string,
    { key: string; sourceLayer: string; isSecret: boolean; preview: string | null }
  >();

  const lookupSecretValue = (key: string): string => {
    const runtime = ctx.runtimeVariables.get(key);
    if (runtime?.isSecret) {
      return runtime.value;
    }
    if (envId && ctx.secretStore.has(`${envId}:${key}`)) {
      return ctx.secretStore.get(`${envId}:${key}`) ?? '';
    }
    if (ctx.secretStore.has(`workspace:${key}`)) {
      return ctx.secretStore.get(`workspace:${key}`) ?? '';
    }
    if (ctx.secretStore.has(`global:${key}`)) {
      return ctx.secretStore.get(`global:${key}`) ?? '';
    }
    return '***';
  };

  const resolveStr = (input: string): string => {
    if (mode === 'template') {
      return input;
    }
    return input.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_m, rawKey: string) => {
      const key = rawKey.trim();
      const found = varMap.get(key);
      if (!found) {
        unresolved.add(key);
        return `{{${key}}}`;
      }
      resolvedVars.set(key, {
        key,
        sourceLayer: found.effectiveLayer,
        isSecret: found.isSecret,
        preview: found.previewValue,
      });
      if (found.isSecret) {
        return revealSecrets ? lookupSecretValue(key) : '***';
      }
      return found.previewValue;
    });
  };

  const quote = (val: string) =>
    format === 'powershell' ? `'${val.replace(/'/g, "''")}'` : `'${val.replace(/'/g, "'\\''")}'`;

  const method = (req.method ?? 'GET').toUpperCase();
  const lines: string[] = [];
  if (method !== 'GET' || (req.body?.type && req.body.type !== 'none')) {
    lines.push(`-X ${method}`);
  }
  if (req.transport?.verifySsl === false) {
    lines.push('-k');
  }
  if (req.transport?.followRedirects === true) {
    lines.push('-L');
  }

  let hasContentType = false;
  for (const h of req.headers ?? []) {
    if (h.enabled === false) {
      continue;
    }
    const k = resolveStr(h.key);
    const v = resolveStr(h.value);
    if (k.toLowerCase() === 'content-type') {
      hasContentType = true;
    }
    lines.push(`-H ${quote(`${k}: ${v}`)}`);
  }

  const bodyType = req.body?.type ?? 'none';
  if (bodyType === 'json') {
    if (!hasContentType) {
      lines.push(`-H ${quote('Content-Type: application/json')}`);
    }
    lines.push(`--data-raw ${quote(resolveStr(req.body?.content ?? ''))}`);
  } else if (bodyType === 'raw') {
    if (!hasContentType && req.body?.contentType) {
      lines.push(`-H ${quote(`Content-Type: ${resolveStr(req.body.contentType)}`)}`);
    }
    lines.push(`--data-raw ${quote(resolveStr(req.body?.content ?? ''))}`);
  } else if (bodyType === 'formUrlEncoded') {
    for (const f of req.body?.fields ?? []) {
      if (f.enabled === false) {
        continue;
      }
      lines.push(`--data-urlencode ${quote(`${resolveStr(f.key)}=${resolveStr(f.value)}`)}`);
    }
  } else if (bodyType === 'multipart') {
    for (const part of req.body?.parts ?? []) {
      if (part.enabled === false) {
        continue;
      }
      if (part.kind === 'file') {
        lines.push(`-F ${quote(`${resolveStr(part.name)}=@${resolveStr(part.filePath ?? '')}`)}`);
      } else {
        lines.push(`-F ${quote(`${resolveStr(part.name)}=${resolveStr(part.value ?? '')}`)}`);
      }
    }
  }

  let fullUrl = resolveStr(req.urlTemplate ?? '');
  const enabledParams = (req.queryParams ?? []).filter((p) => p.enabled !== false);
  if (enabledParams.length > 0) {
    const qs = enabledParams
      .map((p) => {
        const k = resolveStr(p.key);
        const v = resolveStr(p.value);
        return mode === 'resolved'
          ? `${encodeURIComponent(k)}=${encodeURIComponent(v)}`
          : `${k}=${v}`;
      })
      .join('&');
    fullUrl += (fullUrl.includes('?') ? '&' : '?') + qs;
  }

  lines.push(quote(fullUrl));

  const exe = format === 'powershell' ? 'curl.exe' : 'curl';
  const cont = format === 'powershell' ? ' `' : ' \\';
  const command =
    lines.length === 1
      ? `${exe} ${lines[0]}`
      : `${exe}${cont}\n${lines.map((l, i) => `  ${l}${i < lines.length - 1 ? cont : ''}`).join('\n')}`;

  const warnings: string[] = [];
  if (!fullUrl.trim()) {
    warnings.push('Request URL is empty.');
  }
  if (unresolved.size > 0) {
    warnings.push(
      `Unresolved variables: ${Array.from(unresolved)
        .map((v) => `{{${v}}}`)
        .join(', ')}`,
    );
  }

  return {
    command,
    resolutionReport: {
      resolvedVariables: Array.from(resolvedVars.values()),
      unresolvedVariables: Array.from(unresolved),
      cyclicVariables: [],
      maxDepthExceededVariables: [],
      hasWarnings: unresolved.size > 0,
    },
    warnings,
  };
}

function maskSecretsInText(text: string, secretValues: string[]): string {
  let masked = text;
  for (const secret of secretValues) {
    if (secret) {
      masked = masked.split(secret).join('***');
    }
  }
  return masked;
}

function buildMaskedHistoryHeaders(
  headers: KeyValueEntryDto[],
  secretValues: string[],
): KeyValueEntryDto[] {
  return headers.map((h) => {
    const isSensitiveName = SENSITIVE_HEADER_NAMES.has(h.key.trim().toLowerCase());
    return {
      key: h.key,
      value: isSensitiveName ? '***' : maskSecretsInText(h.value, secretValues),
      enabled: h.enabled,
    };
  });
}

function recordHttpHistoryEntry(ctx: MockContext, entry: HttpHistoryEntryDto): void {
  ctx.httpHistory = [entry, ...ctx.httpHistory].slice(0, 500);
}

function executeMockRequest(
  ctx: MockContext,
  params: ExecuteRequestParams,
): Promise<ExecuteRequestResultDto> {
  const executionId = params.executionId?.trim() || crypto.randomUUID();
  const effectiveEnvId = params.environmentId ?? ctx.workspace?.activeEnvironmentId ?? null;
  const resolved = resolveRequestMock(ctx, params.request, effectiveEnvId, true);
  const envName =
    ctx.workspace?.environments.find((e) => e.environment.id === effectiveEnvId)?.environment
      .name ?? null;

  const maskUrl = (url: string): string => {
    let masked = maskSecretsInText(url, resolved.secretValues);
    if (resolved.maskedQueryAuthKey) {
      const escapedKey = encodeURIComponent(resolved.maskedQueryAuthKey).replace(
        /[.*+?^${}()|[\]\\]/g,
        '\\$&',
      );
      masked = masked.replace(new RegExp(`([?&]${escapedKey}=)[^&]*`, 'gi'), '$1***');
    }
    return masked;
  };

  const maskedRequestHeaders = buildMaskedHistoryHeaders(resolved.headers, resolved.secretValues);
  const maskedBodyPreview = resolved.resolvedBody
    ? maskSecretsInText(resolved.resolvedBody, resolved.secretValues).slice(0, 4096)
    : null;

  if (resolved.unresolved.length > 0 || !resolved.url.trim()) {
    const resolutionError = !resolved.url.trim()
      ? 'Request URL cannot be empty.'
      : `Unresolved variables: ${resolved.unresolved.join(', ')}`;
    recordHttpHistoryEntry(ctx, {
      id: executionId,
      timestampUtc: new Date().toISOString(),
      requestId: params.request.id || null,
      requestName: params.request.name || 'Untitled',
      environmentName: envName,
      method: (params.request.method ?? 'GET').toUpperCase(),
      resolvedUrl: maskUrl(resolved.url),
      statusCode: null,
      statusReason: null,
      durationMs: 0,
      responseBytes: 0,
      errorMessage: resolutionError,
      maskedRequestHeaders,
      requestBodyPreview: maskedBodyPreview,
      responseHeaders: [],
      responseBodyPreview: null,
    });
    return Promise.resolve({
      executionId,
      outcome: 'resolutionFailure',
      resolutionError,
      resolvedUrlAttempt: resolved.url,
      resolutionReport: {
        resolvedVariables: resolved.resolvedVars,
        unresolvedVariables: resolved.unresolved,
        cyclicVariables: [],
        maxDepthExceededVariables: [],
        hasWarnings: true,
      },
    });
  }

  return new Promise((resolve) => {
    const timerId = setTimeout(() => {
      ctx.activeExecutions.delete(executionId);
      const responseId = `mock-res-${ctx.responseSeq++}`;
      const responseHeaders: KeyValueEntryDto[] = [
        { key: 'content-type', value: 'application/json; charset=utf-8' },
        { key: 'x-senda-mock', value: 'true' },
      ];
      const payload = {
        mock: true,
        method: params.request.method ?? 'GET',
        url: resolved.url,
        headers: resolved.headers,
        timestamp: new Date().toISOString(),
        data: [
          {
            id: 1,
            name: 'Ada Lovelace',
            role: 'Architect',
            active: true,
            profile: { department: 'Core Engine', level: 5 },
            tags: ['founder', 'math'],
          },
          {
            id: 2,
            name: 'Grace Hopper',
            role: 'Compiler Lead',
            active: true,
            profile: { department: 'Compilers', level: 5 },
            tags: ['cobol', 'systems'],
          },
          {
            id: 3,
            name: 'Margaret Hamilton',
            role: 'Flight Director',
            active: false,
            profile: { department: 'Reliability', level: 4 },
            tags: ['apollo'],
          },
        ],
      };
      const bodyText = JSON.stringify(payload, null, 2);
      ctx.responseBodies.set(responseId, bodyText);

      recordHttpHistoryEntry(ctx, {
        id: executionId,
        timestampUtc: new Date().toISOString(),
        requestId: params.request.id || null,
        requestName: params.request.name || 'Untitled',
        environmentName: envName,
        method: (params.request.method ?? 'GET').toUpperCase(),
        resolvedUrl: maskUrl(resolved.url),
        statusCode: 200,
        statusReason: 'OK',
        durationMs: 148.9,
        responseBytes: bodyText.length,
        errorMessage: null,
        maskedRequestHeaders,
        requestBodyPreview: maskedBodyPreview,
        responseHeaders,
        responseBodyPreview: maskSecretsInText(bodyText, resolved.secretValues).slice(0, 4096),
      });

      resolve({
        executionId,
        outcome: 'success',
        response: {
          responseId,
          statusCode: 200,
          reasonPhrase: 'OK',
          httpVersion: '1.1',
          headers: responseHeaders,
          contentType: 'application/json; charset=utf-8',
          mediaType: 'application/json',
          charset: 'utf-8',
          isBinary: false,
          bodyTruncated: false,
          bodyOmitted: false,
          bodyText,
          metrics: {
            startedAtUtc: new Date().toISOString(),
            timeToFirstByteMs: 112.4,
            totalDurationMs: 148.9,
            bodySizeBytes: bodyText.length,
            headersSizeBytes: 84,
          },
        },
        resolutionReport: {
          resolvedVariables: resolved.resolvedVars,
          unresolvedVariables: [],
          cyclicVariables: [],
          maxDepthExceededVariables: [],
          hasWarnings: false,
        },
      });
    }, 220);

    ctx.activeExecutions.set(executionId, () => {
      clearTimeout(timerId);
      ctx.activeExecutions.delete(executionId);
      resolve({
        executionId,
        outcome: 'transportFailure',
        failure: {
          kind: 'Canceled',
          message: 'Request execution was canceled.',
          detail: null,
        },
        resolutionReport: {
          resolvedVariables: resolved.resolvedVars,
          unresolvedVariables: [],
          cyclicVariables: [],
          maxDepthExceededVariables: [],
          hasWarnings: false,
        },
      });
    });
  });
}

export function createExecutionHandlers(ctx: MockContext): Record<string, MockHandlerFn> {
  return {
    'request.previewResolve': (params) => {
      const input = params as PreviewResolveParams;
      const revealSecrets = Boolean(input.revealSecrets);
      const resolved = resolveRequestMock(
        ctx,
        input.request,
        input.environmentId ?? null,
        revealSecrets,
      );
      const hasMaskedSecrets =
        !revealSecrets &&
        (resolved.hasAuthMaskedSecrets || resolved.resolvedVars.some((v) => v.isSecret));
      return {
        isSuccess: resolved.unresolved.length === 0 && Boolean(resolved.url),
        method: input.request.method ?? 'GET',
        resolvedUrl: resolved.url,
        resolvedHeaders: resolved.headers,
        errorMessage:
          resolved.unresolved.length > 0
            ? `Unresolved variables: ${resolved.unresolved.join(', ')}`
            : null,
        resolutionReport: {
          resolvedVariables: resolved.resolvedVars,
          unresolvedVariables: resolved.unresolved,
          cyclicVariables: [],
          maxDepthExceededVariables: [],
          hasWarnings: resolved.unresolved.length > 0,
        },
        hasMaskedSecrets,
        effectiveAuthSource: resolved.effectiveAuthSource,
      };
    },

    'request.execute': (params) => executeMockRequest(ctx, params as ExecuteRequestParams),

    'request.cancel': (params) => {
      const input = params as CancelExecutionParams;
      const cancel = ctx.activeExecutions.get(input.executionId);
      if (!cancel) {
        return { canceled: false };
      }
      cancel();
      return { canceled: true };
    },

    'request.importCurl': (params) => importMockCurl(params as ImportCurlParams),

    'request.exportCurl': (params) => exportMockCurl(ctx, params as ExportCurlParams),

    'response.getBody': (params) => {
      const input = params as { responseId: string; offset?: number; maxLength?: number | null };
      const full = ctx.responseBodies.get(input.responseId);
      if (full === undefined) {
        throw new RpcClientError(
          IpcErrorCodes.NotFound,
          `Response '${input.responseId}' was not found.`,
        );
      }
      const offset = input.offset ?? 0;
      const maxLength = input.maxLength ?? 262144;
      const slice = full.slice(offset, offset + maxLength);
      return {
        responseId: input.responseId,
        isBinary: false,
        totalBytes: full.length,
        totalLength: full.length,
        offset,
        returnedLength: slice.length,
        hasMore: offset + slice.length < full.length,
        textContent: slice,
        base64Content: null,
      };
    },

    'history.list': (params) => {
      const input = (params ?? {}) as ListHttpHistoryParams;
      const search = input.search?.trim().toLowerCase() ?? '';
      const method = input.method?.trim().toUpperCase() ?? '';
      const statusGroup = input.statusGroup ?? null;
      const limit = Math.max(1, input.limit ?? 200);

      const entries = ctx.httpHistory
        .filter((entry) => {
          if (method && entry.method.toUpperCase() !== method) {
            return false;
          }
          if (statusGroup !== null && statusGroup !== undefined) {
            if (entry.statusCode === null || entry.statusCode === undefined) {
              return false;
            }
            if (Math.floor(entry.statusCode / 100) !== statusGroup) {
              return false;
            }
          }
          if (search) {
            const hay = `${entry.requestName} ${entry.resolvedUrl} ${entry.method}`.toLowerCase();
            if (!hay.includes(search)) {
              return false;
            }
          }
          return true;
        })
        .slice(0, limit);

      return { entries };
    },

    'history.get': (params) => {
      const input = params as GetHttpHistoryParams;
      return ctx.httpHistory.find((entry) => entry.id === input.id) ?? null;
    },

    'history.delete': (params) => {
      const input = params as DeleteHttpHistoryParams;
      const before = ctx.httpHistory.length;
      ctx.httpHistory = ctx.httpHistory.filter((entry) => entry.id !== input.id);
      return { deleted: ctx.httpHistory.length < before };
    },

    'history.clear': () => {
      ctx.httpHistory = [];
      return { cleared: true };
    },
  };
}

import {
  IpcErrorCodes,
  RpcClientError,
  type AppLanguageDto,
  type AppSettingsDto,
  type ApplyImportParams,
  type ApplyImportResultDto,
  type AuthDefinitionDto,
  type BootstrapDto,
  type DeleteEnvironmentParams,
  type DeleteRequestParams,
  type ImportedFolderSummaryDto,
  type ImportedRequestSummaryDto,
  type ImportWarningDto,
  type InitializeWorkspaceParams,
  type InspectVariablesParams,
  type KeyValueEntryDto,
  type MoveOrRenameRequestParams,
  type OpenInExplorerParams,
  type OpenWorkspaceParams,
  type PersistedEnvironmentDto,
  type PersistedFolderDto,
  type PersistedRequestDto,
  type PickDirectoryParams,
  type PreviewImportParams,
  type PreviewImportResultDto,
  type RemoveRecentWorkspaceParams,
  type RemoveRuntimeVariableParams,
  type RequestBodyDto,
  type RequestDto,
  type RevealSecretParams,
  type SaveAppSettingsParams,
  type SaveEnvironmentParams,
  type SaveFolderParams,
  type SaveGlobalConfigParams,
  type SaveRequestParams,
  type SaveWorkspaceConfigParams,
  type SetActiveEnvironmentParams,
  type SetRuntimeVariableParams,
  type VariableItemDto,
  type WorkspaceSnapshotDto,
} from '../types';
import type { MockContext, MockHandlerFn } from './mockContext';
import {
  cloneValue,
  createDemoWorkspace,
  createInitialGlobalConfig,
  slugify,
} from './mockSeedData';

function normalizeMockLanguage(value: string | null | undefined): AppLanguageDto {
  const normalized = value?.trim().toLowerCase();
  if (normalized === 'pt-br' || normalized === 'pt_br') {
    return 'pt-BR';
  }
  return 'en';
}

function normalizeMockSettings(settings: AppSettingsDto | null | undefined): AppSettingsDto {
  const fallback = createInitialGlobalConfig().settings!;
  if (!settings) {
    return fallback;
  }
  return {
    ...fallback,
    ...cloneValue(settings),
    language: normalizeMockLanguage(settings.language),
    appearance: {
      ...fallback.appearance,
      ...(settings.appearance ? cloneValue(settings.appearance) : {}),
    },
    general: {
      ...fallback.general,
      ...(settings.general ? cloneValue(settings.general) : {}),
    },
    httpDefaults: {
      ...fallback.httpDefaults,
      ...(settings.httpDefaults ? cloneValue(settings.httpDefaults) : {}),
    },
    editor: {
      ...fallback.editor,
      ...(settings.editor ? cloneValue(settings.editor) : {}),
    },
    loadTest: {
      ...fallback.loadTest,
      ...(settings.loadTest ? cloneValue(settings.loadTest) : {}),
    },
  };
}

interface ParsedImportFolder {
  name: string;
  relativePath: string;
  auth: AuthDefinitionDto | null;
}

interface ParsedImportRequest {
  request: RequestDto;
  folderRelativePath: string;
}

interface ParsedImportPlan {
  detectedFormat: string;
  sourceName: string;
  folders: ParsedImportFolder[];
  requests: ParsedImportRequest[];
  variables: VariableItemDto[];
  warnings: ImportWarningDto[];
}

function normalizeTargetFolderPrefix(raw: string | null | undefined): string {
  if (!raw) {
    return '';
  }
  return raw
    .trim()
    .replace(/^collections\/?/, '')
    .replace(/^\/+|\/+$/g, '');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function getString(obj: Record<string, unknown> | null, key: string): string {
  const val = obj?.[key];
  return typeof val === 'string' ? val : '';
}

function parsePostmanAuth(rawAuth: unknown): AuthDefinitionDto | null {
  const authObj = asRecord(rawAuth);
  if (!authObj) {
    return null;
  }
  const type = getString(authObj, 'type').toLowerCase();
  if (!type) {
    return null;
  }
  if (type === 'noauth') {
    return { type: 'none' };
  }

  const readAttr = (listKey: string): Record<string, string> => {
    const out: Record<string, string> = {};
    const list = authObj[listKey];
    if (Array.isArray(list)) {
      for (const entry of list) {
        const rec = asRecord(entry);
        const k = getString(rec, 'key');
        if (k) {
          out[k] = String(rec?.value ?? '');
        }
      }
    }
    return out;
  };

  if (type === 'bearer') {
    const attrs = readAttr('bearer');
    return {
      type: 'bearer',
      token: attrs.token ?? '',
      prefix: 'Bearer',
    };
  }
  if (type === 'basic') {
    const attrs = readAttr('basic');
    return {
      type: 'basic',
      username: attrs.username ?? '',
      password: attrs.password ?? '',
    };
  }
  if (type === 'apikey') {
    const attrs = readAttr('apikey');
    return {
      type: 'apiKey',
      key: attrs.key ?? 'X-Api-Key',
      value: attrs.value ?? '',
      placement: attrs.in === 'query' ? 'query' : 'header',
    };
  }
  return null;
}

function splitUrlAndQuery(rawUrl: string): { baseUrl: string; queryParams: KeyValueEntryDto[] } {
  const trimmed = rawUrl.trim();
  const qIdx = trimmed.indexOf('?');
  if (qIdx < 0) {
    return { baseUrl: trimmed, queryParams: [] };
  }
  const baseUrl = trimmed.slice(0, qIdx);
  const qs = trimmed.slice(qIdx + 1).split('#')[0];
  const queryParams: KeyValueEntryDto[] = [];
  for (const part of qs.split('&').filter(Boolean)) {
    const eq = part.indexOf('=');
    if (eq >= 0) {
      queryParams.push({
        key: part.slice(0, eq),
        value: part.slice(eq + 1),
        enabled: true,
      });
    } else {
      queryParams.push({ key: part, value: '', enabled: true });
    }
  }
  return { baseUrl, queryParams };
}

function parsePostmanUrl(rawUrl: unknown): {
  urlTemplate: string;
  queryParams: KeyValueEntryDto[];
} {
  if (typeof rawUrl === 'string') {
    const split = splitUrlAndQuery(rawUrl);
    return { urlTemplate: split.baseUrl, queryParams: split.queryParams };
  }
  const obj = asRecord(rawUrl);
  if (!obj) {
    return { urlTemplate: '', queryParams: [] };
  }
  const raw = getString(obj, 'raw');
  const queryArr = Array.isArray(obj.query) ? obj.query : [];
  const explicitQuery: KeyValueEntryDto[] = [];
  for (const item of queryArr) {
    const q = asRecord(item);
    if (!q) {
      continue;
    }
    const key = getString(q, 'key');
    if (!key) {
      continue;
    }
    explicitQuery.push({
      key,
      value: String(q.value ?? ''),
      enabled: q.disabled !== true,
      description: getString(q, 'description') || null,
    });
  }

  if (raw) {
    const split = splitUrlAndQuery(raw);
    return {
      urlTemplate: split.baseUrl,
      queryParams: explicitQuery.length > 0 ? explicitQuery : split.queryParams,
    };
  }

  const protocol = getString(obj, 'protocol');
  const host = Array.isArray(obj.host) ? obj.host.map(String).join('.') : getString(obj, 'host');
  const path = Array.isArray(obj.path) ? obj.path.map(String).join('/') : getString(obj, 'path');
  const prefix = protocol ? `${protocol}://` : '';
  const urlTemplate = `${prefix}${host}${path ? `/${path.replace(/^\/+/, '')}` : ''}`;
  return { urlTemplate, queryParams: explicitQuery };
}

function parsePostmanBody(rawBody: unknown): RequestBodyDto {
  const body = asRecord(rawBody);
  if (!body) {
    return { type: 'none' };
  }
  const mode = getString(body, 'mode');
  if (mode === 'raw') {
    const content = getString(body, 'raw');
    const options = asRecord(body.options);
    const rawOpts = asRecord(options?.raw);
    const lang = getString(rawOpts, 'language').toLowerCase();
    if (lang === 'json') {
      return { type: 'json', content };
    }
    try {
      if (content.trim().startsWith('{') || content.trim().startsWith('[')) {
        JSON.parse(content);
        return { type: 'json', content };
      }
    } catch {
      // keep raw
    }
    return { type: 'raw', content, contentType: 'text/plain' };
  }
  if (mode === 'urlencoded' && Array.isArray(body.urlencoded)) {
    return {
      type: 'formUrlEncoded',
      fields: body.urlencoded
        .map((item) => asRecord(item))
        .filter((item): item is Record<string, unknown> => Boolean(item))
        .map((item) => ({
          key: getString(item, 'key'),
          value: String(item.value ?? ''),
          enabled: item.disabled !== true,
          description: getString(item, 'description') || null,
        })),
    };
  }
  if (mode === 'formdata' && Array.isArray(body.formdata)) {
    return {
      type: 'multipart',
      parts: body.formdata
        .map((item) => asRecord(item))
        .filter((item): item is Record<string, unknown> => Boolean(item))
        .map((item) => ({
          kind: getString(item, 'type') === 'file' ? 'file' : 'text',
          name: getString(item, 'key'),
          value: getString(item, 'type') === 'file' ? null : String(item.value ?? ''),
          filePath: getString(item, 'type') === 'file' ? String(item.src ?? '') : null,
          enabled: item.disabled !== true,
        })),
    };
  }
  return { type: 'none' };
}

function parsePostmanCollection(
  root: Record<string, unknown>,
  targetPrefix: string,
): ParsedImportPlan {
  const info = asRecord(root.info);
  const sourceName = getString(info, 'name') || getString(root, 'name') || 'Postman Collection';
  const folders: ParsedImportFolder[] = [];
  const requests: ParsedImportRequest[] = [];
  const warnings: ImportWarningDto[] = [];
  const variables: VariableItemDto[] = [];

  const rawVars = Array.isArray(root.variable)
    ? root.variable
    : Array.isArray(root.values)
      ? root.values
      : [];
  for (const v of rawVars) {
    const rec = asRecord(v);
    const key = getString(rec, 'key');
    if (!key) {
      continue;
    }
    const isSecret = getString(rec, 'type') === 'secret';
    const val = rec?.value !== undefined && rec.value !== null ? String(rec.value) : '';
    variables.push({
      key,
      value: isSecret ? null : val,
      isSecret,
      hasValue: Boolean(val),
      enabled: rec?.enabled !== false && rec?.disabled !== true,
    });
  }

  if (targetPrefix) {
    folders.push({
      name: targetPrefix.split('/').pop() || targetPrefix,
      relativePath: targetPrefix,
      auth: null,
    });
  }

  const walkItems = (items: unknown[], currentFolderPath: string) => {
    for (const rawItem of items) {
      const item = asRecord(rawItem);
      if (!item) {
        continue;
      }
      if (Array.isArray(item.item) && !item.request) {
        const folderName = getString(item, 'name') || 'Folder';
        const folderRel = currentFolderPath
          ? `${currentFolderPath}/${slugify(folderName)}`
          : slugify(folderName);
        folders.push({
          name: folderName,
          relativePath: folderRel,
          auth: parsePostmanAuth(item.auth),
        });
        walkItems(item.item, folderRel);
        continue;
      }

      const reqObj = asRecord(item.request);
      if (!reqObj) {
        continue;
      }
      const reqName = getString(item, 'name') || 'Imported Request';
      const method = (getString(reqObj, 'method') || 'GET').toUpperCase();
      const { urlTemplate, queryParams } = parsePostmanUrl(reqObj.url);
      const headers: KeyValueEntryDto[] = Array.isArray(reqObj.header)
        ? reqObj.header
            .map((h) => asRecord(h))
            .filter((h): h is Record<string, unknown> => Boolean(h && getString(h, 'key')))
            .map((h) => ({
              key: getString(h, 'key'),
              value: String(h.value ?? ''),
              enabled: h.disabled !== true,
              description: getString(h, 'description') || null,
            }))
        : [];
      const body = parsePostmanBody(reqObj.body);
      const auth = parsePostmanAuth(reqObj.auth);

      requests.push({
        folderRelativePath: currentFolderPath,
        request: {
          id: crypto.randomUUID(),
          name: reqName,
          method,
          urlTemplate,
          queryParams,
          headers,
          body,
          auth,
        },
      });
    }
  };

  if (Array.isArray(root.item)) {
    walkItems(root.item, targetPrefix);
  }

  return {
    detectedFormat:
      Array.isArray(root.values) && !Array.isArray(root.item)
        ? 'PostmanEnvironmentV21'
        : 'PostmanV21',
    sourceName,
    folders,
    requests,
    variables,
    warnings,
  };
}

function buildSchemaSample(schemaRaw: unknown, depth = 0): unknown {
  if (depth > 3) {
    return {};
  }
  const schema = asRecord(schemaRaw);
  if (!schema) {
    return {};
  }
  if ('example' in schema) {
    return schema.example;
  }
  const type = getString(schema, 'type');
  if (type === 'object' || schema.properties) {
    const props = asRecord(schema.properties) ?? {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(props)) {
      out[k] = buildSchemaSample(v, depth + 1);
    }
    return out;
  }
  if (type === 'array') {
    return [buildSchemaSample(schema.items, depth + 1)];
  }
  if (type === 'integer' || type === 'number') {
    return 0;
  }
  if (type === 'boolean') {
    return true;
  }
  return 'string';
}

function parseOpenApi3Json(root: Record<string, unknown>, targetPrefix: string): ParsedImportPlan {
  const info = asRecord(root.info);
  const sourceName = getString(info, 'title') || 'OpenAPI 3.x API';
  const folders: ParsedImportFolder[] = [];
  const folderMap = new Map<string, ParsedImportFolder>();
  const requests: ParsedImportRequest[] = [];
  const warnings: ImportWarningDto[] = [];
  const variables: VariableItemDto[] = [];

  const ensureFolder = (folderName: string, relPath: string) => {
    if (!relPath || folderMap.has(relPath)) {
      return;
    }
    const created: ParsedImportFolder = { name: folderName, relativePath: relPath, auth: null };
    folderMap.set(relPath, created);
    folders.push(created);
  };

  if (targetPrefix) {
    ensureFolder(targetPrefix.split('/').pop() || targetPrefix, targetPrefix);
  }

  const servers = Array.isArray(root.servers) ? root.servers : [];
  const firstServer = asRecord(servers[0]);
  const serverUrl = getString(firstServer, 'url').replace(/\/+$/, '');
  if (serverUrl) {
    variables.push({
      key: 'baseUrl',
      value: serverUrl,
      isSecret: false,
      hasValue: true,
      enabled: true,
    });
  }

  const paths = asRecord(root.paths) ?? {};
  const httpMethods = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

  for (const [pathKey, rawPathItem] of Object.entries(paths)) {
    const pathItem = asRecord(rawPathItem);
    if (!pathItem) {
      continue;
    }
    const pathParamsShared = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];

    for (const methodKey of httpMethods) {
      const op = asRecord(pathItem[methodKey]);
      if (!op) {
        continue;
      }

      const tags = Array.isArray(op.tags) ? op.tags.map(String).filter(Boolean) : [];
      const tagName = tags[0] ?? '';
      let folderRel = targetPrefix;
      if (tagName) {
        folderRel = targetPrefix ? `${targetPrefix}/${slugify(tagName)}` : slugify(tagName);
        ensureFolder(tagName, folderRel);
      }

      const convertedPath = pathKey.replace(/\{([^}]+)\}/g, ':$1');
      const urlTemplate = serverUrl ? `{{baseUrl}}${convertedPath}` : convertedPath;

      const opParams = [
        ...pathParamsShared,
        ...(Array.isArray(op.parameters) ? op.parameters : []),
      ];
      const queryParams: KeyValueEntryDto[] = [];
      const headers: KeyValueEntryDto[] = [];
      const pathParams: KeyValueEntryDto[] = [];

      for (const rawParam of opParams) {
        const param = asRecord(rawParam);
        if (!param) {
          continue;
        }
        const name = getString(param, 'name');
        const loc = getString(param, 'in');
        if (!name) {
          continue;
        }
        const exampleVal = param.example !== undefined ? String(param.example) : '';
        if (loc === 'query') {
          queryParams.push({ key: name, value: exampleVal, enabled: Boolean(param.required) });
        } else if (loc === 'header') {
          headers.push({ key: name, value: exampleVal, enabled: true });
        } else if (loc === 'path') {
          pathParams.push({ key: name, value: exampleVal || name, enabled: true });
        }
      }

      let body: RequestBodyDto = { type: 'none' };
      const reqBody = asRecord(op.requestBody);
      const content = asRecord(reqBody?.content);
      if (content) {
        const jsonMedia = asRecord(content['application/json']);
        const formMedia = asRecord(content['application/x-www-form-urlencoded']);
        const textMedia = asRecord(content['text/plain']);
        if (jsonMedia) {
          const sample =
            'example' in jsonMedia ? jsonMedia.example : buildSchemaSample(jsonMedia.schema);
          body = { type: 'json', content: JSON.stringify(sample, null, 2) };
        } else if (formMedia) {
          const schema = asRecord(formMedia.schema);
          const props = asRecord(schema?.properties) ?? {};
          body = {
            type: 'formUrlEncoded',
            fields: Object.keys(props).map((k) => ({ key: k, value: '', enabled: true })),
          };
        } else if (textMedia) {
          body = {
            type: 'raw',
            content: typeof textMedia.example === 'string' ? textMedia.example : '',
            contentType: 'text/plain',
          };
        }
      }

      const name =
        getString(op, 'summary') ||
        getString(op, 'operationId') ||
        `${methodKey.toUpperCase()} ${pathKey}`;

      requests.push({
        folderRelativePath: folderRel,
        request: {
          id: crypto.randomUUID(),
          name,
          method: methodKey.toUpperCase(),
          urlTemplate,
          pathParams,
          queryParams,
          headers,
          body,
        },
      });
    }
  }

  return {
    detectedFormat: 'OpenApi3Json',
    sourceName,
    folders,
    requests,
    variables,
    warnings,
  };
}

function buildImportPlan(params: PreviewImportParams): ParsedImportPlan | { error: string } {
  const raw = params.content?.trim() ?? '';
  if (!raw) {
    return { error: 'Import content cannot be empty.' };
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch (err) {
    return { error: err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON.' };
  }

  const root = asRecord(parsedJson);
  if (!root) {
    return { error: 'Imported JSON root must be an object.' };
  }

  const targetPrefix = normalizeTargetFolderPrefix(params.targetFolderRelativePath);
  const requestedFormat = (params.format ?? 'auto').trim();
  const isOpenApi =
    requestedFormat === 'openApi3Json' ||
    (requestedFormat === 'auto' &&
      (typeof root.openapi === 'string' || Boolean(asRecord(root.paths))));

  if (isOpenApi) {
    return parseOpenApi3Json(root, targetPrefix);
  }

  return parsePostmanCollection(root, targetPrefix);
}

export function createWorkspaceHandlers(ctx: MockContext): Record<string, MockHandlerFn> {
  return {
    'app.getBootstrap': () => {
      if (!ctx.workspace && ctx.globalConfig.lastActiveWorkspacePath) {
        ctx.workspace = createDemoWorkspace(ctx.globalConfig.lastActiveWorkspacePath);
      }
      const bootstrap: BootstrapDto = {
        platform: 'browser-mock',
        globalConfig: ctx.globalConfig,
        activeWorkspace: ctx.workspace,
      };
      return bootstrap;
    },

    'global.saveConfig': (params) => {
      const input = params as SaveGlobalConfigParams;
      const normalizedVars = ctx.preserveSecretValues(
        input.config.variables,
        ctx.globalConfig.variables,
        'global',
      );
      ctx.globalConfig = {
        variables: normalizedVars,
        recentWorkspaces: input.replaceRecentWorkspaces
          ? input.config.recentWorkspaces
          : ctx.globalConfig.recentWorkspaces,
        lastActiveWorkspacePath: ctx.globalConfig.lastActiveWorkspacePath,
        settings: normalizeMockSettings(input.config.settings ?? ctx.globalConfig.settings),
      };
      return cloneValue(ctx.globalConfig);
    },

    'workspace.pickDirectory': (params) => {
      const input = (params ?? {}) as PickDirectoryParams;
      return {
        selectedPath: input.defaultPath?.trim() || '/mock/senda-demo',
      };
    },

    'workspace.init': (params) => {
      const input = params as InitializeWorkspaceParams;
      const fresh: WorkspaceSnapshotDto = {
        rootPath: input.rootPath.trim(),
        config: {
          id: crypto.randomUUID(),
          name: input.workspaceName.trim(),
          variables: [],
        },
        activeEnvironmentId: null,
        environments: [],
        folders: [],
        requests: [],
        diagnostics: [],
      };
      ctx.workspace = fresh;
      ctx.recordRecent(fresh.config.name, fresh.rootPath);
      return fresh;
    },

    'workspace.open': (params) => {
      const input = params as OpenWorkspaceParams;
      const rootPath = input.rootPath.trim();
      ctx.workspace = createDemoWorkspace(rootPath);
      ctx.recordRecent(ctx.workspace.config.name, rootPath);
      return ctx.workspace;
    },

    'workspace.getSnapshot': () => ctx.workspace,

    'workspace.close': () => {
      ctx.workspace = null;
      ctx.globalConfig.lastActiveWorkspacePath = null;
      ctx.runtimeVariables.clear();
      if (ctx.activeMockRun) {
        ctx.activeMockRun.cancel();
      }
      if (ctx.activeMockTerminal) {
        ctx.activeMockTerminal.cancel();
      }
      return { closed: true };
    },

    'workspace.saveConfig': (params) => {
      const ws = ctx.requireWorkspace();
      const input = params as SaveWorkspaceConfigParams;
      const normalizedVars = ctx.preserveSecretValues(
        input.config.variables,
        ws.config.variables,
        'workspace',
      );
      ws.config = {
        ...cloneValue(input.config),
        variables: normalizedVars,
      };
      return ws;
    },

    'workspace.removeRecent': (params) => {
      const input = params as RemoveRecentWorkspaceParams;
      const target = input.rootPath.trim().toLowerCase();
      ctx.globalConfig.recentWorkspaces = ctx.globalConfig.recentWorkspaces.filter(
        (entry) => entry.rootPath.trim().toLowerCase() !== target,
      );
      return cloneValue(ctx.globalConfig);
    },

    'workspace.clearRecent': () => {
      ctx.globalConfig.recentWorkspaces = [];
      return cloneValue(ctx.globalConfig);
    },

    'workspace.openInExplorer': (params) => {
      const input = (params as OpenInExplorerParams | undefined) ?? {};
      const targetPath = input.rootPath ?? ctx.workspace?.rootPath ?? '';
      return { opened: Boolean(targetPath), path: targetPath };
    },

    'settings.save': (params) => {
      const input = params as SaveAppSettingsParams;
      ctx.globalConfig.settings = normalizeMockSettings(input.settings);
      return cloneValue(ctx.globalConfig);
    },

    'environment.save': (params) => {
      const ws = ctx.requireWorkspace();
      const input = params as SaveEnvironmentParams;
      const existingIndex = ws.environments.findIndex(
        (item) =>
          item.relativePath === input.existingRelativePath ||
          item.environment.id === input.environment.id,
      );

      const normalizedVars = ctx.preserveSecretValues(
        input.environment.variables,
        existingIndex >= 0 ? ws.environments[existingIndex].environment.variables : undefined,
        input.environment.id,
      );

      const relativePath =
        input.existingRelativePath ||
        (existingIndex >= 0
          ? ws.environments[existingIndex].relativePath
          : `environments/${slugify(input.environment.name)}.env.json`);

      const persisted: PersistedEnvironmentDto = {
        relativePath,
        environment: {
          ...cloneValue(input.environment),
          variables: normalizedVars,
        },
      };

      if (existingIndex >= 0) {
        ws.environments[existingIndex] = persisted;
      } else {
        ws.environments.push(persisted);
      }

      return { relativePath, snapshot: ws };
    },

    'environment.delete': (params) => {
      const ws = ctx.requireWorkspace();
      const input = params as DeleteEnvironmentParams;
      ws.environments = ws.environments.filter((item) => item.relativePath !== input.relativePath);
      if (
        ws.activeEnvironmentId &&
        !ws.environments.some((e) => e.environment.id === ws.activeEnvironmentId)
      ) {
        ws.activeEnvironmentId = null;
      }
      return { deleted: true, snapshot: ws };
    },

    'environment.setActive': (params) => {
      const ws = ctx.requireWorkspace();
      const input = params as SetActiveEnvironmentParams;
      if (input.environmentId) {
        const exists = ws.environments.some((e) => e.environment.id === input.environmentId);
        if (!exists) {
          throw new RpcClientError(
            IpcErrorCodes.NotFound,
            `Environment '${input.environmentId}' was not found.`,
          );
        }
      }
      ws.activeEnvironmentId = input.environmentId ?? null;
      return { activeEnvironmentId: ws.activeEnvironmentId };
    },

    'request.save': (params) => {
      const ws = ctx.requireWorkspace();
      const input = params as SaveRequestParams;
      const folderPrefix = input.folderRelativePath
        ?.trim()
        .replace(/^collections\/?/, '')
        .replace(/^\/+|\/+$/g, '');
      const existingIndex = ws.requests.findIndex(
        (item) =>
          (input.existingRelativePath && item.relativePath === input.existingRelativePath) ||
          item.request.id === input.request.id,
      );

      const relativePath =
        input.existingRelativePath ||
        (existingIndex >= 0
          ? ws.requests[existingIndex].relativePath
          : folderPrefix
            ? `collections/${folderPrefix}/${slugify(input.request.name)}.request.json`
            : `collections/${slugify(input.request.name)}.request.json`);

      const persisted: PersistedRequestDto = {
        relativePath,
        request: cloneValue(input.request),
      };

      if (existingIndex >= 0) {
        ws.requests[existingIndex] = persisted;
      } else {
        ws.requests.push(persisted);
      }

      return { relativePath, snapshot: ws };
    },

    'request.delete': (params) => {
      const ws = ctx.requireWorkspace();
      const input = params as DeleteRequestParams;
      ws.requests = ws.requests.filter((item) => item.relativePath !== input.relativePath);
      return { deleted: true, snapshot: ws };
    },

    'request.moveOrRename': (params) => {
      const ws = ctx.requireWorkspace();
      const input = params as MoveOrRenameRequestParams;
      const item = ws.requests.find((r) => r.relativePath === input.currentRelativePath);
      if (!item) {
        throw new RpcClientError(
          IpcErrorCodes.NotFound,
          `Request '${input.currentRelativePath}' was not found.`,
        );
      }

      const folder = input.targetFolderRelativePath
        ?.trim()
        .replace(/^collections\/?/, '')
        .replace(/^\/+|\/+$/g, '');
      const fileName = `${slugify(input.newFileBaseName)}.request.json`;
      const nextPath = folder ? `collections/${folder}/${fileName}` : `collections/${fileName}`;
      item.relativePath = nextPath;
      return { relativePath: nextPath, snapshot: ws };
    },

    'folder.save': (params) => {
      const ws = ctx.requireWorkspace();
      const input = params as SaveFolderParams;
      const normalizedRel = input.folder.relativePath
        .trim()
        .replace(/^collections\/?/, '')
        .replace(/^\/+|\/+$/g, '');

      const persistedPath = normalizedRel
        ? `collections/${normalizedRel}/_folder.json`
        : 'collections/_folder.json';

      const persisted: PersistedFolderDto = {
        relativePath: persistedPath,
        folder: {
          ...cloneValue(input.folder),
          relativePath: normalizedRel,
        },
      };

      const idx = ws.folders.findIndex(
        (f) => f.relativePath === persistedPath || f.folder.id === input.folder.id,
      );
      if (idx >= 0) {
        ws.folders[idx] = persisted;
      } else {
        ws.folders.push(persisted);
      }

      return { relativePath: persistedPath, snapshot: ws };
    },

    'variables.inspect': (params) => {
      const input = (params ?? {}) as InspectVariablesParams;
      return ctx.inspectVariables(
        input.environmentId ?? ctx.workspace?.activeEnvironmentId ?? null,
      );
    },

    'variables.setRuntime': (params) => {
      const input = params as SetRuntimeVariableParams;
      ctx.runtimeVariables.set(input.key, {
        value: input.value,
        isSecret: Boolean(input.isSecret),
      });
      return { updated: true };
    },

    'variables.removeRuntime': (params) => {
      const input = params as RemoveRuntimeVariableParams;
      return { removed: ctx.runtimeVariables.delete(input.key) };
    },

    'variables.clearRuntime': () => {
      ctx.runtimeVariables.clear();
      return { cleared: true };
    },

    'secrets.reveal': (params) => {
      const input = params as RevealSecretParams;
      const scopeKey =
        input.scope === 'environment'
          ? `${input.environmentId ?? ''}:${input.key}`
          : `${input.scope}:${input.key}`;
      return { value: ctx.secretStore.get(scopeKey) ?? null };
    },

    'workspace.previewImport': (params): PreviewImportResultDto => {
      const input = (params ?? {}) as PreviewImportParams;
      const plan = buildImportPlan(input);
      if ('error' in plan) {
        return {
          isSuccess: false,
          detectedFormat: 'Unknown',
          sourceName: '',
          folderCount: 0,
          requestCount: 0,
          variableCount: 0,
          folders: [],
          requests: [],
          warnings: [],
          slugCollisions: [],
          errorMessage: plan.error,
        };
      }

      const existingRequestPaths = new Set(
        (ctx.workspace?.requests ?? []).map((r) => r.relativePath.toLowerCase()),
      );
      const slugCollisions: string[] = [];
      const folderSummaries: ImportedFolderSummaryDto[] = plan.folders.map((f) => ({
        name: f.name,
        relativePath: f.relativePath,
        authType: f.auth?.type ?? null,
      }));
      const requestSummaries: ImportedRequestSummaryDto[] = [];
      const plannedPaths = new Set<string>();

      for (const item of plan.requests) {
        const slug = slugify(item.request.name);
        const rel = item.folderRelativePath
          ? `collections/${item.folderRelativePath}/${slug}.request.json`
          : `collections/${slug}.request.json`;
        const lower = rel.toLowerCase();
        if (existingRequestPaths.has(lower) || plannedPaths.has(lower)) {
          slugCollisions.push(rel);
        }
        plannedPaths.add(lower);
        requestSummaries.push({
          name: item.request.name,
          method: item.request.method ?? 'GET',
          urlTemplate: item.request.urlTemplate,
          folderRelativePath: item.folderRelativePath,
        });
      }

      return {
        isSuccess: true,
        detectedFormat: plan.detectedFormat,
        sourceName: plan.sourceName,
        folderCount: folderSummaries.length,
        requestCount: requestSummaries.length,
        variableCount: plan.variables.length,
        folders: folderSummaries,
        requests: requestSummaries,
        warnings: plan.warnings,
        slugCollisions,
        errorMessage: null,
      };
    },

    'workspace.applyImport': (params): ApplyImportResultDto => {
      const ws = ctx.requireWorkspace();
      const input = (params ?? {}) as ApplyImportParams;
      const plan = buildImportPlan(input);
      if ('error' in plan) {
        return {
          isSuccess: false,
          createdFolders: 0,
          createdRequests: 0,
          createdEnvironmentName: null,
          warnings: [],
          snapshot: null,
          errorMessage: plan.error,
        };
      }

      const changedPaths: string[] = [];
      let createdFolders = 0;
      let createdRequests = 0;

      for (const f of plan.folders) {
        const persistedPath = `collections/${f.relativePath}/_folder.json`;
        const exists = ws.folders.some(
          (existing) =>
            existing.relativePath.toLowerCase() === persistedPath.toLowerCase() ||
            existing.folder.relativePath.toLowerCase() === f.relativePath.toLowerCase(),
        );
        if (!exists) {
          ws.folders.push({
            relativePath: persistedPath,
            folder: {
              id: crypto.randomUUID(),
              name: f.name,
              relativePath: f.relativePath,
              itemOrder: [],
              auth: f.auth,
            },
          });
          changedPaths.push(persistedPath);
          createdFolders++;
        }
      }

      const usedRequestPaths = new Set(ws.requests.map((r) => r.relativePath.toLowerCase()));
      for (const item of plan.requests) {
        const baseSlug = slugify(item.request.name);
        const prefix = item.folderRelativePath
          ? `collections/${item.folderRelativePath}/`
          : 'collections/';
        let candidate = `${prefix}${baseSlug}.request.json`;
        let suffix = 2;
        while (usedRequestPaths.has(candidate.toLowerCase())) {
          candidate = `${prefix}${baseSlug}-${suffix}.request.json`;
          suffix++;
        }
        usedRequestPaths.add(candidate.toLowerCase());

        ws.requests.push({
          relativePath: candidate,
          request: cloneValue(item.request),
        });

        if (item.folderRelativePath) {
          const parentFolder = ws.folders.find(
            (fl) => fl.folder.relativePath === item.folderRelativePath,
          );
          if (parentFolder) {
            const fileName = candidate.split('/').pop() ?? '';
            if (fileName && !parentFolder.folder.itemOrder.includes(fileName)) {
              parentFolder.folder.itemOrder.push(fileName);
            }
          }
        }

        changedPaths.push(candidate);
        createdRequests++;
      }

      let createdEnvironmentName: string | null = null;
      if (input.importVariablesAsEnvironment && plan.variables.length > 0) {
        const desiredName = input.environmentName?.trim() || plan.sourceName || 'Imported Env';
        const envId = `env-${slugify(desiredName)}-${crypto.randomUUID().slice(0, 6)}`;
        const usedEnvPaths = new Set(ws.environments.map((e) => e.relativePath.toLowerCase()));
        let envRel = `environments/${slugify(desiredName)}.env.json`;
        let suffix = 2;
        while (usedEnvPaths.has(envRel.toLowerCase())) {
          envRel = `environments/${slugify(desiredName)}-${suffix}.env.json`;
          suffix++;
        }

        const normalizedVars = ctx.preserveSecretValues(plan.variables, undefined, envId);
        ws.environments.push({
          relativePath: envRel,
          environment: {
            id: envId,
            name: desiredName,
            variables: normalizedVars,
          },
        });
        createdEnvironmentName = desiredName;
        changedPaths.push(envRel);
      }

      ctx.emitWorkspaceChanged(changedPaths);
      return {
        isSuccess: true,
        createdFolders,
        createdRequests,
        createdEnvironmentName,
        warnings: plan.warnings,
        snapshot: cloneValue(ws),
        errorMessage: null,
      };
    },
  };
}

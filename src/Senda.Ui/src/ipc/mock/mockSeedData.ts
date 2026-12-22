import type { GlobalConfigDto, WorkspaceSnapshotDto } from '../types';

export function cloneValue<T>(value: T): T {
  return structuredClone(value);
}

export function slugify(value: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'item';
}

export const MOCK_RUNNER_DATA_ROWS: Array<Record<string, string>> = [
  { userId: '101', email: 'alice@senda.local', role: 'admin' },
  { userId: '102', email: 'bob@senda.local', role: 'editor' },
  { userId: '103', email: 'carol@senda.local', role: 'viewer' },
];

export function createInitialGlobalConfig(): GlobalConfigDto {
  return {
    variables: [
      {
        key: 'globalUserAgent',
        value: 'SendAPost-Mock/0.1',
        isSecret: false,
        hasValue: true,
        enabled: true,
      },
    ],
    recentWorkspaces: [
      {
        name: 'Demo API Workspace',
        rootPath: '/mock/senda-demo',
        lastOpenedAtUtc: new Date().toISOString(),
      },
      {
        name: 'Billing Service',
        rootPath: '/mock/billing-api',
        lastOpenedAtUtc: new Date(Date.now() - 86_400_000).toISOString(),
      },
    ],
    lastActiveWorkspacePath: '/mock/senda-demo',
    settings: {
      language: 'en',
      appearance: {
        activeThemeId: 'postman-dark',
        uiFontFamily: 'inter',
        uiFontSize: 15,
        editorFontFamily: 'system-mono',
        editorFontSize: 12,
        customThemes: [],
      },
      general: {
        reopenLastWorkspace: true,
        confirmUnsavedTabClose: true,
      },
      httpDefaults: {
        verifySsl: true,
        followRedirects: true,
        maxRedirects: 10,
        timeoutMs: 30_000,
        proxyUri: null,
        useCookies: false,
      },
      editor: {
        wordWrap: true,
        tabSize: 2,
        autoFormatResponseJson: true,
      },
      loadTest: {
        vuWarningThreshold: 100,
        rpsWarningThreshold: 1000,
        maxHistoryEntries: 50,
      },
    },
  };
}

export function createDemoWorkspace(rootPath = '/mock/senda-demo'): WorkspaceSnapshotDto {
  return {
    rootPath,
    config: {
      id: 'ws-demo',
      name: 'Demo API Workspace',
      variables: [
        { key: 'apiVersion', value: 'v1', isSecret: false, hasValue: true, enabled: true },
        { key: 'appName', value: 'SendAPost Mock', isSecret: false, hasValue: true, enabled: true },
      ],
    },
    activeEnvironmentId: 'env-dev',
    environments: [
      {
        relativePath: 'environments/development.env.json',
        environment: {
          id: 'env-dev',
          name: 'Development',
          variables: [
            {
              key: 'baseUrl',
              value: 'https://api.dev.senda.local',
              isSecret: false,
              hasValue: true,
              enabled: true,
            },
            { key: 'apiToken', value: null, isSecret: true, hasValue: true, enabled: true },
          ],
        },
      },
      {
        relativePath: 'environments/production.env.json',
        environment: {
          id: 'env-prod',
          name: 'Production',
          variables: [
            {
              key: 'baseUrl',
              value: 'https://api.senda.local',
              isSecret: false,
              hasValue: true,
              enabled: true,
            },
            { key: 'apiToken', value: null, isSecret: true, hasValue: true, enabled: true },
          ],
        },
      },
    ],
    folders: [
      {
        relativePath: 'collections/auth/_folder.json',
        folder: {
          id: 'folder-auth',
          name: 'Auth',
          relativePath: 'auth',
          itemOrder: ['login.request.json'],
        },
      },
      {
        relativePath: 'collections/users/_folder.json',
        folder: {
          id: 'folder-users',
          name: 'Users',
          relativePath: 'users',
          itemOrder: ['list-users.request.json'],
        },
      },
    ],
    requests: [
      {
        relativePath: 'collections/auth/login.request.json',
        request: {
          id: 'req-login',
          name: 'Login',
          method: 'POST',
          urlTemplate: '{{baseUrl}}/{{apiVersion}}/auth/login',
          queryParams: [],
          headers: [
            { key: 'Content-Type', value: 'application/json', enabled: true },
            { key: 'X-App', value: '{{appName}}', enabled: true },
          ],
          body: {
            type: 'json',
            content: '{\n  "email": "dev@senda.local",\n  "password": "secret"\n}',
          },
        },
      },
      {
        relativePath: 'collections/users/list-users.request.json',
        request: {
          id: 'req-list-users',
          name: 'List Users',
          method: 'GET',
          urlTemplate: '{{baseUrl}}/{{apiVersion}}/users',
          queryParams: [
            { key: 'page', value: '1', enabled: true },
            { key: 'limit', value: '20', enabled: true },
          ],
          headers: [{ key: 'Authorization', value: 'Bearer {{apiToken}}', enabled: true }],
          body: { type: 'none' },
        },
      },
      {
        relativePath: 'collections/get-health.request.json',
        request: {
          id: 'req-health',
          name: 'Get Health',
          method: 'GET',
          urlTemplate: '{{baseUrl}}/health',
          queryParams: [],
          headers: [],
          body: { type: 'none' },
        },
      },
    ],
    loadScenarios: [],
    diagnostics: [],
  };
}

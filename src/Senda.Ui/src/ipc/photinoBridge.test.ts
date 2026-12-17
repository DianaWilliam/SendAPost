import { describe, expect, it, vi } from 'vitest';
import { PhotinoBackendBridge, type PhotinoExternalApi } from './photinoBridge';
import { IpcErrorCodes, RpcClientError } from './types';

function createFakeExternal() {
  let receiver: ((raw: string) => void) | null = null;
  const sent: string[] = [];
  let sendBehavior: ((raw: string) => void) | null = null;

  const api: PhotinoExternalApi = {
    sendMessage(message: string) {
      sent.push(message);
      sendBehavior?.(message);
    },
    receiveMessage(callback: (message: string) => void) {
      receiver = callback;
    },
  };

  return {
    api,
    sent,
    setSendBehavior(fn: (raw: string) => void) {
      sendBehavior = fn;
    },
    emitIncoming(raw: string) {
      receiver?.(raw);
    },
  };
}

describe('PhotinoBackendBridge', () => {
  it('dispatches concurrent requests and resolves each promise by id', async () => {
    const fake = createFakeExternal();
    const bridge = new PhotinoBackendBridge(fake.api);

    const p1 = bridge.invoke('app.getBootstrap');
    const p2 = bridge.invoke('variables.inspect', { environmentId: 'env-1' });

    expect(fake.sent).toHaveLength(2);
    const req1 = JSON.parse(fake.sent[0]) as { id: string; method: string };
    const req2 = JSON.parse(fake.sent[1]) as { id: string; method: string; params: unknown };

    expect(req1.method).toBe('app.getBootstrap');
    expect(req2.method).toBe('variables.inspect');
    expect(req2.params).toEqual({ environmentId: 'env-1' });

    // Resolve out-of-order
    fake.emitIncoming(
      JSON.stringify({
        id: req2.id,
        result: { activeEnvironmentId: 'env-1', variables: [] },
      }),
    );
    fake.emitIncoming(
      JSON.stringify({
        id: req1.id,
        result: {
          platform: 'windows',
          globalConfig: { variables: [], recentWorkspaces: [] },
          activeWorkspace: null,
        },
      }),
    );

    const [res1, res2] = await Promise.all([p1, p2]);
    expect(res1.platform).toBe('windows');
    expect(res2.activeEnvironmentId).toBe('env-1');

    bridge.dispose();
  });

  it('rejects with RpcClientError preserving code and details', async () => {
    const fake = createFakeExternal();
    const bridge = new PhotinoBackendBridge(fake.api);

    const promise = bridge.invoke('workspace.open', { rootPath: 'C:/missing' });
    const req = JSON.parse(fake.sent[0]) as { id: string };

    fake.emitIncoming(
      JSON.stringify({
        id: req.id,
        error: {
          code: IpcErrorCodes.NotFound,
          message: 'Workspace not found',
          details: { path: 'C:/missing' },
        },
      }),
    );

    await expect(promise).rejects.toMatchObject({
      name: 'RpcClientError',
      code: IpcErrorCodes.NotFound,
      message: 'Workspace not found',
      details: { path: 'C:/missing' },
    });

    bridge.dispose();
  });

  it('cleans up pending request when sendMessage throws synchronously', async () => {
    const fake = createFakeExternal();
    fake.setSendBehavior(() => {
      throw new Error('WebView channel disconnected');
    });

    const bridge = new PhotinoBackendBridge(fake.api);

    await expect(bridge.invoke('app.getBootstrap')).rejects.toBeInstanceOf(RpcClientError);
    await expect(bridge.invoke('app.getBootstrap')).rejects.toMatchObject({
      code: IpcErrorCodes.TransportError,
    });

    bridge.dispose();
  });

  it('delivers push notifications and stops delivering after unsubscribe', () => {
    const fake = createFakeExternal();
    const bridge = new PhotinoBackendBridge(fake.api);

    const received: string[] = [];
    const unsubscribe = bridge.subscribe('workspace.changed', (payload) => {
      received.push(payload.rootPath);
    });

    fake.emitIncoming(
      JSON.stringify({
        event: 'workspace.changed',
        payload: {
          rootPath: 'E:/demo',
          requiresFullReload: false,
          changedPaths: [],
          snapshot: {
            rootPath: 'E:/demo',
            config: { id: 'ws-1', name: 'Demo', variables: [] },
            environments: [],
            folders: [],
            requests: [],
            diagnostics: [],
          },
        },
      }),
    );

    unsubscribe();

    fake.emitIncoming(
      JSON.stringify({
        event: 'workspace.changed',
        payload: {
          rootPath: 'E:/demo-2',
          requiresFullReload: false,
          changedPaths: [],
          snapshot: {
            rootPath: 'E:/demo-2',
            config: { id: 'ws-1', name: 'Demo', variables: [] },
            environments: [],
            folders: [],
            requests: [],
            diagnostics: [],
          },
        },
      }),
    );

    expect(received).toEqual(['E:/demo']);
    bridge.dispose();
  });

  it('ignores malformed JSON without breaking subsequent responses', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fake = createFakeExternal();
    const bridge = new PhotinoBackendBridge(fake.api);

    fake.emitIncoming('{not-valid-json');

    const promise = bridge.invoke('workspace.close');
    const req = JSON.parse(fake.sent[0]) as { id: string };
    fake.emitIncoming(JSON.stringify({ id: req.id, result: { closed: true } }));

    await expect(promise).resolves.toEqual({ closed: true });
    expect(warnSpy).toHaveBeenCalledTimes(1);

    warnSpy.mockRestore();
    bridge.dispose();
  });
});

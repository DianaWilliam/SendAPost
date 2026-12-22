import { describe, expect, it, vi } from 'vitest';
import { LazyMockBackendBridge } from './bridge';
import type { IBackendBridge } from './photinoBridge';
import { IpcEventNames } from './types';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('LazyMockBackendBridge', () => {
  it('loads the underlying bridge only once across concurrent invoke calls', async () => {
    const deferred = createDeferred<IBackendBridge>();
    const invoke = vi.fn().mockResolvedValue({ cleared: true });
    const inner: IBackendBridge = {
      mode: 'mock',
      invoke,
      subscribe: vi.fn(() => () => {}),
      dispose: vi.fn(),
    };

    const loader = vi.fn(() => deferred.promise);
    const bridge = new LazyMockBackendBridge(loader);

    expect(bridge.mode).toBe('mock');
    expect(loader).not.toHaveBeenCalled();

    const p1 = bridge.invoke('variables.clearRuntime');
    const p2 = bridge.invoke('variables.clearRuntime');
    expect(loader).toHaveBeenCalledTimes(1);

    deferred.resolve(inner);
    const [r1, r2] = await Promise.all([p1, p2]);

    expect(r1).toEqual({ cleared: true });
    expect(r2).toEqual({ cleared: true });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('queues subscriptions before load and respects unsubscribe before resolution', async () => {
    const deferred = createDeferred<IBackendBridge>();
    const subscribe = vi.fn(() => vi.fn());
    const inner: IBackendBridge = {
      mode: 'mock',
      invoke: vi.fn(),
      subscribe,
      dispose: vi.fn(),
    };

    const bridge = new LazyMockBackendBridge(() => deferred.promise);
    const keptListener = vi.fn();
    const removedListener = vi.fn();

    bridge.subscribe(IpcEventNames.RunnerCompleted, keptListener);
    const unsubscribeRemoved = bridge.subscribe(IpcEventNames.RunnerBatch, removedListener);
    unsubscribeRemoved();

    expect(subscribe).not.toHaveBeenCalled();

    deferred.resolve(inner);
    await deferred.promise;
    await Promise.resolve();

    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledWith(IpcEventNames.RunnerCompleted, keptListener);
  });

  it('handles dispose safely before and after resolution', async () => {
    const deferred = createDeferred<IBackendBridge>();
    const innerDispose = vi.fn();
    const innerSubscribe = vi.fn(() => vi.fn());
    const inner: IBackendBridge = {
      mode: 'mock',
      invoke: vi.fn(),
      subscribe: innerSubscribe,
      dispose: innerDispose,
    };

    const bridge = new LazyMockBackendBridge(() => deferred.promise);
    bridge.subscribe(IpcEventNames.WorkspaceChanged, vi.fn());
    bridge.dispose();

    deferred.resolve(inner);
    await deferred.promise;
    await Promise.resolve();

    expect(innerSubscribe).not.toHaveBeenCalled();
    expect(innerDispose).toHaveBeenCalledTimes(1);
    await expect(bridge.invoke('variables.clearRuntime')).rejects.toThrow(/disposed/i);
  });
});

import {
  PhotinoBackendBridge,
  type IBackendBridge,
  type InvokeOptions,
  type PhotinoExternalApi,
} from './photinoBridge';
import type { IpcEventMap, IpcEventName, RpcMethod, RpcMethodMap } from './types';

interface PendingSubscription {
  eventName: IpcEventName;
  listener: (payload: unknown) => void;
  active: boolean;
  unsubscribeReal: (() => void) | null;
}

export class LazyMockBackendBridge implements IBackendBridge {
  readonly mode = 'mock' as const;

  private readonly _loader: () => Promise<IBackendBridge>;
  private _instance: IBackendBridge | null = null;
  private _loadPromise: Promise<IBackendBridge> | null = null;
  private _disposed = false;
  private readonly _pendingSubscriptions = new Set<PendingSubscription>();

  constructor(
    loader: () => Promise<IBackendBridge> = async () => {
      const { MockBackendBridge } = await import('./mockBridge');
      return new MockBackendBridge();
    },
  ) {
    this._loader = loader;
  }

  private ensureLoaded(): Promise<IBackendBridge> {
    if (this._instance) {
      return Promise.resolve(this._instance);
    }

    if (this._loadPromise) {
      return this._loadPromise;
    }

    this._loadPromise = this._loader().then((bridge) => {
      if (this._disposed) {
        this._pendingSubscriptions.clear();
        bridge.dispose();
        return bridge;
      }

      this._instance = bridge;
      for (const entry of this._pendingSubscriptions) {
        if (!entry.active) {
          continue;
        }
        entry.unsubscribeReal = bridge.subscribe(
          entry.eventName,
          entry.listener as (payload: IpcEventMap[typeof entry.eventName]) => void,
        );
      }
      this._pendingSubscriptions.clear();
      return bridge;
    });

    return this._loadPromise;
  }

  async invoke<M extends RpcMethod>(
    method: M,
    params?: RpcMethodMap[M]['params'],
    options?: InvokeOptions,
  ): Promise<RpcMethodMap[M]['result']> {
    if (this._disposed) {
      throw new Error('Mock backend bridge has been disposed.');
    }

    const bridge = await this.ensureLoaded();
    if (this._disposed) {
      throw new Error('Mock backend bridge has been disposed.');
    }

    return bridge.invoke(method, params, options);
  }

  subscribe<E extends IpcEventName>(
    eventName: E,
    listener: (payload: IpcEventMap[E]) => void,
  ): () => void {
    if (this._disposed) {
      return () => {};
    }

    if (this._instance) {
      return this._instance.subscribe(eventName, listener);
    }

    const entry: PendingSubscription = {
      eventName,
      listener: listener as (payload: unknown) => void,
      active: true,
      unsubscribeReal: null,
    };
    this._pendingSubscriptions.add(entry);
    void this.ensureLoaded();

    return () => {
      if (!entry.active) {
        return;
      }
      entry.active = false;
      this._pendingSubscriptions.delete(entry);
      if (entry.unsubscribeReal) {
        entry.unsubscribeReal();
        entry.unsubscribeReal = null;
      }
    };
  }

  dispose(): void {
    if (this._disposed) {
      return;
    }

    this._disposed = true;
    for (const entry of this._pendingSubscriptions) {
      entry.active = false;
      entry.unsubscribeReal?.();
      entry.unsubscribeReal = null;
    }
    this._pendingSubscriptions.clear();

    if (this._instance) {
      this._instance.dispose();
      this._instance = null;
    }
  }
}

function getPhotinoExternal(): Partial<PhotinoExternalApi> | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }

  return window.external as (External & Partial<PhotinoExternalApi>) | undefined;
}

export function isPhotinoEnvironment(): boolean {
  const external = getPhotinoExternal();
  return (
    external !== undefined &&
    typeof external.sendMessage === 'function' &&
    typeof external.receiveMessage === 'function'
  );
}

export function createBackendBridge(): IBackendBridge {
  const external = getPhotinoExternal();
  if (
    external &&
    typeof external.sendMessage === 'function' &&
    typeof external.receiveMessage === 'function'
  ) {
    const sendMessage = external.sendMessage.bind(external);
    const receiveMessage = external.receiveMessage.bind(external);
    return new PhotinoBackendBridge({
      sendMessage,
      receiveMessage,
    });
  }

  return new LazyMockBackendBridge();
}

export type { IBackendBridge, InvokeOptions, PhotinoExternalApi } from './photinoBridge';

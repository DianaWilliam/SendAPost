import {
  IpcErrorCodes,
  RpcClientError,
  type IpcEventMap,
  type IpcEventName,
  type IpcNotification,
  type IpcRequest,
  type IpcResponse,
  type RpcMethod,
  type RpcMethodMap,
} from './types';

export interface InvokeOptions {
  timeoutMs?: number;
}

export interface PhotinoExternalApi {
  sendMessage: (message: string) => void;
  receiveMessage: (callback: (message: string) => void) => void;
}

export interface IBackendBridge {
  readonly mode: 'photino' | 'mock';
  invoke<M extends RpcMethod>(
    method: M,
    ...args: undefined extends RpcMethodMap[M]['params']
      ? [params?: RpcMethodMap[M]['params'], options?: InvokeOptions]
      : [params: RpcMethodMap[M]['params'], options?: InvokeOptions]
  ): Promise<RpcMethodMap[M]['result']>;
  subscribe<E extends IpcEventName>(
    event: E,
    listener: (payload: IpcEventMap[E]) => void,
  ): () => void;
  dispose(): void;
}

interface PendingRpcCall {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  timerId?: ReturnType<typeof setTimeout>;
}

export class PhotinoBackendBridge implements IBackendBridge {
  readonly mode = 'photino' as const;

  private readonly external: PhotinoExternalApi;
  private readonly pending = new Map<string, PendingRpcCall>();
  private readonly listeners = new Map<string, Set<(payload: unknown) => void>>();
  private nextId = 1;
  private disposed = false;

  constructor(external: PhotinoExternalApi) {
    this.external = external;
    this.external.receiveMessage((rawMessage) => {
      this.handleIncoming(rawMessage);
    });
  }

  invoke<M extends RpcMethod>(
    method: M,
    params?: RpcMethodMap[M]['params'],
    options?: InvokeOptions,
  ): Promise<RpcMethodMap[M]['result']> {
    if (this.disposed) {
      return Promise.reject(
        new RpcClientError(IpcErrorCodes.Canceled, 'IPC bridge has been disposed.'),
      );
    }

    const id = `rpc-${this.nextId++}`;
    const request: IpcRequest = params === undefined ? { id, method } : { id, method, params };
    const serialized = JSON.stringify(request);

    return new Promise<RpcMethodMap[M]['result']>((resolve, reject) => {
      let timerId: ReturnType<typeof setTimeout> | undefined;
      if (options?.timeoutMs !== undefined && options.timeoutMs > 0) {
        timerId = setTimeout(() => {
          const entry = this.pending.get(id);
          if (!entry) {
            return;
          }

          this.pending.delete(id);
          entry.reject(
            new RpcClientError(
              IpcErrorCodes.Timeout,
              `IPC request '${method}' timed out after ${options.timeoutMs} ms.`,
            ),
          );
        }, options.timeoutMs);
      }

      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timerId,
      });

      try {
        this.external.sendMessage(serialized);
      } catch (error) {
        const entry = this.pending.get(id);
        if (entry?.timerId !== undefined) {
          clearTimeout(entry.timerId);
        }
        this.pending.delete(id);

        const message = error instanceof Error ? error.message : String(error);
        reject(
          new RpcClientError(
            IpcErrorCodes.TransportError,
            `Failed to send IPC message: ${message}`,
          ),
        );
      }
    });
  }

  subscribe<E extends IpcEventName>(
    event: E,
    listener: (payload: IpcEventMap[E]) => void,
  ): () => void {
    let eventListeners = this.listeners.get(event);
    if (!eventListeners) {
      eventListeners = new Set();
      this.listeners.set(event, eventListeners);
    }

    const wrapped = listener as (payload: unknown) => void;
    eventListeners.add(wrapped);

    return () => {
      const current = this.listeners.get(event);
      if (!current) {
        return;
      }

      current.delete(wrapped);
      if (current.size === 0) {
        this.listeners.delete(event);
      }
    };
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    for (const [id, entry] of this.pending.entries()) {
      if (entry.timerId !== undefined) {
        clearTimeout(entry.timerId);
      }
      entry.reject(new RpcClientError(IpcErrorCodes.Canceled, 'IPC bridge has been disposed.'));
      this.pending.delete(id);
    }

    this.listeners.clear();
  }

  private handleIncoming(rawMessage: string): void {
    if (this.disposed || !rawMessage) {
      return;
    }

    let parsed: (IpcResponse & IpcNotification) | null = null;
    try {
      parsed = JSON.parse(rawMessage) as IpcResponse & IpcNotification;
    } catch (error) {
      console.warn('[PhotinoBackendBridge] Failed to parse incoming IPC message:', error);
      return;
    }

    if (!parsed || typeof parsed !== 'object') {
      return;
    }

    if (typeof parsed.id === 'string' && this.pending.has(parsed.id)) {
      const entry = this.pending.get(parsed.id)!;
      this.pending.delete(parsed.id);
      if (entry.timerId !== undefined) {
        clearTimeout(entry.timerId);
      }

      if (parsed.error) {
        entry.reject(
          new RpcClientError(parsed.error.code, parsed.error.message, parsed.error.details),
        );
      } else {
        entry.resolve(parsed.result);
      }
      return;
    }

    if (typeof parsed.event === 'string') {
      const eventListeners = this.listeners.get(parsed.event);
      if (!eventListeners || eventListeners.size === 0) {
        return;
      }

      for (const listener of [...eventListeners]) {
        try {
          listener(parsed.payload);
        } catch (error) {
          console.error(
            `[PhotinoBackendBridge] Listener failed for event '${parsed.event}':`,
            error,
          );
        }
      }
    }
  }
}

import type { IBackendBridge, InvokeOptions } from './photinoBridge';
import {
  IpcErrorCodes,
  RpcClientError,
  type IpcEventMap,
  type IpcEventName,
  type RpcMethod,
  type RpcMethodMap,
} from './types';
import { createExecutionHandlers } from './mock/executionHandlers';
import { createInspectionHandlers } from './mock/inspectionHandlers';
import { createLoadTestHandlers } from './mock/loadTestHandlers';
import { MockContext, type MockHandlerFn } from './mock/mockContext';
import { cloneValue } from './mock/mockSeedData';
import { createRunnerHandlers } from './mock/runnerHandlers';
import { createTerminalHandlers } from './mock/terminalHandlers';
import { createWorkspaceHandlers } from './mock/workspaceHandlers';

export class MockBackendBridge implements IBackendBridge {
  readonly mode = 'mock' as const;

  private readonly ctx = new MockContext();
  private readonly handlers: Record<string, MockHandlerFn>;

  constructor() {
    this.handlers = {
      ...createWorkspaceHandlers(this.ctx),
      ...createExecutionHandlers(this.ctx),
      ...createInspectionHandlers(this.ctx),
      ...createRunnerHandlers(this.ctx),
      ...createLoadTestHandlers(this.ctx),
      ...createTerminalHandlers(this.ctx),
    };
  }

  async invoke<M extends RpcMethod>(
    method: M,
    params?: RpcMethodMap[M]['params'],
    _options?: InvokeOptions,
  ): Promise<RpcMethodMap[M]['result']> {
    const handler = this.handlers[method];
    if (!handler) {
      throw new RpcClientError(
        IpcErrorCodes.MethodNotFound,
        `Unknown mock method '${String(method)}'.`,
      );
    }

    const result = await handler(params);
    return cloneValue(result) as RpcMethodMap[M]['result'];
  }

  subscribe<E extends IpcEventName>(
    event: E,
    listener: (payload: IpcEventMap[E]) => void,
  ): () => void {
    let set = this.ctx.listeners.get(event);
    if (!set) {
      set = new Set();
      this.ctx.listeners.set(event, set);
    }

    const wrapped = listener as (payload: unknown) => void;
    set.add(wrapped);
    return () => {
      this.ctx.listeners.get(event)?.delete(wrapped);
    };
  }

  dispose(): void {
    for (const cancel of this.ctx.activeExecutions.values()) {
      cancel();
    }
    this.ctx.activeExecutions.clear();
    if (this.ctx.activeMockRun) {
      this.ctx.activeMockRun.cancel();
      this.ctx.activeMockRun = null;
    }
    if (this.ctx.activeMockTerminal) {
      this.ctx.activeMockTerminal.cancel();
      this.ctx.activeMockTerminal = null;
    }
    this.ctx.listeners.clear();
  }

  emitWorkspaceChanged(changedPaths: string[] = []): void {
    this.ctx.emitWorkspaceChanged(changedPaths);
  }
}

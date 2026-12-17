import { MockBackendBridge } from './mockBridge';
import {
  PhotinoBackendBridge,
  type IBackendBridge,
  type PhotinoExternalApi,
} from './photinoBridge';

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

  return new MockBackendBridge();
}

export type { IBackendBridge, InvokeOptions, PhotinoExternalApi } from './photinoBridge';

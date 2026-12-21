import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useVariableHoverStore, type VariableHoverTarget } from './variableHoverStore';

const urlTarget: VariableHoverTarget = {
  kind: 'variable',
  key: 'url',
  anchorRect: { left: 10, right: 60, top: 40, bottom: 60 },
};

const apiIdTarget: VariableHoverTarget = {
  kind: 'pathParam',
  key: 'api-id',
  anchorRect: { left: 180, right: 240, top: 40, bottom: 60 },
};

describe('useVariableHoverStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useVariableHoverStore.getState().closeImmediately();
  });

  afterEach(() => {
    useVariableHoverStore.getState().closeImmediately();
    vi.useRealTimers();
  });

  it('opens immediately when no popover is active', () => {
    useVariableHoverStore.getState().openHover(urlTarget);
    expect(useVariableHoverStore.getState().target?.key).toBe('url');
  });

  it('does not switch immediately when passing over another token and cancels if pointer enters popover', () => {
    const store = useVariableHoverStore.getState();
    store.openHover(urlTarget);

    store.openHover(apiIdTarget);
    expect(useVariableHoverStore.getState().target?.key).toBe('url');

    vi.advanceTimersByTime(100);
    store.setPointerInsidePopover(true);
    vi.advanceTimersByTime(200);

    expect(useVariableHoverStore.getState().target?.key).toBe('url');
  });

  it('switches to another token after the hover switch delay', () => {
    const store = useVariableHoverStore.getState();
    store.openHover(urlTarget);

    store.openHover(apiIdTarget);
    expect(useVariableHoverStore.getState().target?.key).toBe('url');

    vi.advanceTimersByTime(150);
    expect(useVariableHoverStore.getState().target?.key).toBe('api-id');
  });

  it('ignores openHover for another token while pointer is inside popover or pinned', () => {
    const store = useVariableHoverStore.getState();
    store.openHover(urlTarget);
    store.setPointerInsidePopover(true);

    store.openHover(apiIdTarget);
    vi.advanceTimersByTime(300);
    expect(useVariableHoverStore.getState().target?.key).toBe('url');

    store.setPointerInsidePopover(false);
    store.setPinned(true);
    store.openHover(apiIdTarget);
    vi.advanceTimersByTime(300);
    expect(useVariableHoverStore.getState().target?.key).toBe('url');
  });

  it('cancels pending switch when scheduleClose is triggered', () => {
    const store = useVariableHoverStore.getState();
    store.openHover(urlTarget);
    store.openHover(apiIdTarget);
    store.scheduleClose();

    vi.advanceTimersByTime(179);
    expect(useVariableHoverStore.getState().target?.key).toBe('url');

    vi.advanceTimersByTime(1);
    expect(useVariableHoverStore.getState().target).toBeNull();
  });
});

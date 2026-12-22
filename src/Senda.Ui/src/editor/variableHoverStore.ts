import { create } from 'zustand';

export type HoverTargetKind = 'variable' | 'pathParam';

export interface HoverAnchorRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface VariableHoverTarget {
  kind: HoverTargetKind;
  key: string;
  anchorRect: HoverAnchorRect;
}

interface VariableHoverState {
  target: VariableHoverTarget | null;
  isPinned: boolean;
  isPointerInsidePopover: boolean;

  openHover: (target: VariableHoverTarget) => void;
  scheduleClose: () => void;
  cancelClose: () => void;
  setPointerInsidePopover: (inside: boolean) => void;
  setPinned: (pinned: boolean) => void;
  closeImmediately: () => void;
}

let closeTimer: ReturnType<typeof setTimeout> | null = null;
let switchTimer: ReturnType<typeof setTimeout> | null = null;
let pendingTarget: VariableHoverTarget | null = null;

function clearPendingClose(): void {
  if (closeTimer !== null) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
}

function clearPendingSwitch(): void {
  if (switchTimer !== null) {
    clearTimeout(switchTimer);
    switchTimer = null;
  }
  pendingTarget = null;
}

function isSameTarget(a: VariableHoverTarget | null, b: VariableHoverTarget | null): boolean {
  if (!a || !b) {
    return false;
  }
  return a.kind === b.kind && a.key === b.key;
}

export const useVariableHoverStore = create<VariableHoverState>((set, get) => ({
  target: null,
  isPinned: false,
  isPointerInsidePopover: false,

  openHover: (target) => {
    const state = get();
    if (state.isPinned || state.isPointerInsidePopover) {
      return;
    }
    clearPendingClose();

    if (!state.target || isSameTarget(state.target, target)) {
      clearPendingSwitch();
      if (!state.target) {
        set({ target });
      }
      return;
    }

    if (isSameTarget(pendingTarget, target)) {
      return;
    }

    clearPendingSwitch();
    pendingTarget = target;
    switchTimer = setTimeout(() => {
      const latest = get();
      if (
        !latest.isPinned &&
        !latest.isPointerInsidePopover &&
        isSameTarget(pendingTarget, target)
      ) {
        set({ target });
      }
      switchTimer = null;
      pendingTarget = null;
    }, 150);
  },

  scheduleClose: () => {
    clearPendingSwitch();
    const state = get();
    if (state.isPinned || state.isPointerInsidePopover) {
      return;
    }
    clearPendingClose();
    closeTimer = setTimeout(() => {
      const latest = get();
      if (!latest.isPinned && !latest.isPointerInsidePopover) {
        set({ target: null });
      }
      closeTimer = null;
    }, 180);
  },

  cancelClose: () => {
    clearPendingClose();
  },

  setPointerInsidePopover: (inside) => {
    set({ isPointerInsidePopover: inside });
    if (inside) {
      clearPendingClose();
      clearPendingSwitch();
    } else if (!get().isPinned) {
      get().scheduleClose();
    }
  },

  setPinned: (pinned) => {
    if (pinned) {
      clearPendingClose();
      clearPendingSwitch();
    }
    set({ isPinned: pinned });
  },

  closeImmediately: () => {
    clearPendingClose();
    clearPendingSwitch();
    set({ target: null, isPinned: false, isPointerInsidePopover: false });
  },
}));

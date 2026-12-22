import { create } from 'zustand';
import { translate } from '../i18n/translator';
import { sendaClient } from '../ipc/client';
import type {
  GitStatusResultDto,
  TerminalCompletedEventDto,
  TerminalOutputEventDto,
} from '../ipc/types';
import { extractErrorMessage } from '../utils/formatters';
import { useSettingsStore } from './settingsStore';

export type TerminalLineKind = 'command' | 'stdout' | 'stderr' | 'meta';

export interface TerminalEntry {
  id: string;
  kind: TerminalLineKind;
  text: string;
  timestamp: string;
  isSuccess?: boolean;
}

const MAX_TERMINAL_LINES = 2000;
const MAX_COMMAND_HISTORY = 100;
const GIT_REFRESH_DEBOUNCE_MS = 350;

let outputUnsubscribe: (() => void) | null = null;
let completedUnsubscribe: (() => void) | null = null;
let gitRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let entrySeq = 1;

const pendingOutputByCommandId = new Map<string, TerminalOutputEventDto[]>();
const pendingCompletedByCommandId = new Map<string, TerminalCompletedEventDto>();

function nextEntryId(): string {
  return `term-line-${entrySeq++}`;
}

function appendEntries(existing: TerminalEntry[], incoming: TerminalEntry[]): TerminalEntry[] {
  const combined = existing.concat(incoming);
  if (combined.length <= MAX_TERMINAL_LINES) {
    return combined;
  }
  return combined.slice(combined.length - MAX_TERMINAL_LINES);
}

function formatCompletionLine(event: TerminalCompletedEventDto): TerminalEntry {
  const language = useSettingsStore.getState().settings.language;
  const durationSec = (event.durationMs / 1000).toFixed(2);
  let text: string;
  let isSuccess = false;
  if (event.canceled) {
    text = translate(language, 'terminal.commandCanceled', { sec: durationSec });
  } else if (event.timedOut) {
    text = translate(language, 'terminal.commandTimedOut', { sec: durationSec });
  } else if (event.errorMessage) {
    text = translate(language, 'terminal.commandError', {
      message: event.errorMessage,
      sec: durationSec,
    });
  } else {
    const code = event.exitCode ?? 0;
    isSuccess = code === 0;
    text = translate(language, 'terminal.commandExited', { code, sec: durationSec });
  }
  return {
    id: nextEntryId(),
    kind: 'meta',
    text,
    timestamp: new Date().toISOString(),
    isSuccess,
  };
}

function mapOutputEventToEntries(event: TerminalOutputEventDto): TerminalEntry[] {
  return event.lines.map((line) => ({
    id: nextEntryId(),
    kind: line.stream === 'stderr' ? 'stderr' : 'stdout',
    text: line.text,
    timestamp: line.timestampUtc || new Date().toISOString(),
  }));
}

export function resetTerminalSubscriptionsForTests(): void {
  if (outputUnsubscribe) {
    outputUnsubscribe();
    outputUnsubscribe = null;
  }
  if (completedUnsubscribe) {
    completedUnsubscribe();
    completedUnsubscribe = null;
  }
  if (gitRefreshTimer) {
    clearTimeout(gitRefreshTimer);
    gitRefreshTimer = null;
  }
  pendingOutputByCommandId.clear();
  pendingCompletedByCommandId.clear();
}

interface TerminalState {
  workspaceRootPath: string | null;
  lines: TerminalEntry[];
  activeCommandId: string | null;
  activeShell: string | null;
  isRunning: boolean;
  lastExitCode: number | null;
  commandHistory: string[];
  gitStatus: GitStatusResultDto | null;
  isRefreshingGit: boolean;

  resetForWorkspace: (rootPath: string | null) => void;
  executeCommand: (rawCommand: string) => Promise<void>;
  cancelCommand: () => Promise<void>;
  clearOutput: () => void;
  refreshGitStatus: () => Promise<void>;
  scheduleGitRefresh: () => void;
  applyOutputEvent: (event: TerminalOutputEventDto) => void;
  applyCompletedEvent: (event: TerminalCompletedEventDto) => void;
}

export const useTerminalStore = create<TerminalState>((set, get) => ({
  workspaceRootPath: null,
  lines: [],
  activeCommandId: null,
  activeShell: null,
  isRunning: false,
  lastExitCode: null,
  commandHistory: [],
  gitStatus: null,
  isRefreshingGit: false,

  resetForWorkspace: (rootPath) => {
    if (gitRefreshTimer) {
      clearTimeout(gitRefreshTimer);
      gitRefreshTimer = null;
    }
    pendingOutputByCommandId.clear();
    pendingCompletedByCommandId.clear();

    set({
      workspaceRootPath: rootPath,
      lines: [],
      activeCommandId: null,
      activeShell: null,
      isRunning: false,
      lastExitCode: null,
      gitStatus: null,
      isRefreshingGit: false,
    });

    if (rootPath) {
      void get().refreshGitStatus();
    }
  },

  executeCommand: async (rawCommand) => {
    const trimmed = rawCommand.trim();
    if (!trimmed) {
      return;
    }

    const lower = trimmed.toLowerCase();
    if (lower === 'clear' || lower === 'cls') {
      get().clearOutput();
      return;
    }

    if (get().isRunning) {
      return;
    }

    const workspaceRoot = get().workspaceRootPath;
    if (!workspaceRoot) {
      const language = useSettingsStore.getState().settings.language;
      set((state) => ({
        lines: appendEntries(state.lines, [
          {
            id: nextEntryId(),
            kind: 'stderr',
            text: translate(language, 'terminal.noWorkspaceOpen'),
            timestamp: new Date().toISOString(),
          },
        ]),
      }));
      return;
    }

    const prevHistory = get().commandHistory;
    const nextHistory = [trimmed, ...prevHistory.filter((entry) => entry !== trimmed)].slice(
      0,
      MAX_COMMAND_HISTORY,
    );

    const commandEntry: TerminalEntry = {
      id: nextEntryId(),
      kind: 'command',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };

    set((state) => ({
      lines: appendEntries(state.lines, [commandEntry]),
      commandHistory: nextHistory,
      isRunning: true,
      lastExitCode: null,
    }));

    try {
      const started = await sendaClient.terminal.execute({ command: trimmed });
      if (get().workspaceRootPath !== workspaceRoot) {
        return;
      }

      const bufferedOutputs = pendingOutputByCommandId.get(started.commandId) ?? [];
      pendingOutputByCommandId.delete(started.commandId);
      const bufferedCompleted = pendingCompletedByCommandId.get(started.commandId);
      pendingCompletedByCommandId.delete(started.commandId);

      set((state) => {
        const extraLines: TerminalEntry[] = [];
        for (const outEvent of bufferedOutputs) {
          extraLines.push(...mapOutputEventToEntries(outEvent));
        }

        if (bufferedCompleted) {
          extraLines.push(formatCompletionLine(bufferedCompleted));
          return {
            lines: appendEntries(state.lines, extraLines),
            activeCommandId: null,
            activeShell: started.shell,
            isRunning: false,
            lastExitCode: bufferedCompleted.exitCode,
          };
        }

        return {
          lines: extraLines.length > 0 ? appendEntries(state.lines, extraLines) : state.lines,
          activeCommandId: started.commandId,
          activeShell: started.shell,
          isRunning: true,
        };
      });

      if (bufferedCompleted) {
        void get().refreshGitStatus();
      }
    } catch (error) {
      set((state) => ({
        lines: appendEntries(state.lines, [
          {
            id: nextEntryId(),
            kind: 'stderr',
            text: extractErrorMessage(error),
            timestamp: new Date().toISOString(),
          },
        ]),
        activeCommandId: null,
        isRunning: false,
      }));
    }
  },

  cancelCommand: async () => {
    const commandId = get().activeCommandId;
    if (!commandId) {
      return;
    }

    try {
      await sendaClient.terminal.cancel({ commandId });
    } catch (error) {
      set((state) => ({
        lines: appendEntries(state.lines, [
          {
            id: nextEntryId(),
            kind: 'stderr',
            text: extractErrorMessage(error),
            timestamp: new Date().toISOString(),
          },
        ]),
      }));
    }
  },

  clearOutput: () => {
    set({ lines: [] });
  },

  refreshGitStatus: async () => {
    const rootPath = get().workspaceRootPath;
    if (!rootPath) {
      set({ gitStatus: null, isRefreshingGit: false });
      return;
    }

    set({ isRefreshingGit: true });
    try {
      const status = await sendaClient.terminal.getGitStatus();
      if (get().workspaceRootPath === rootPath) {
        set({ gitStatus: status, isRefreshingGit: false });
      }
    } catch {
      if (get().workspaceRootPath === rootPath) {
        set({ gitStatus: null, isRefreshingGit: false });
      }
    }
  },

  scheduleGitRefresh: () => {
    if (!get().workspaceRootPath) {
      return;
    }
    if (gitRefreshTimer) {
      clearTimeout(gitRefreshTimer);
    }
    gitRefreshTimer = setTimeout(() => {
      gitRefreshTimer = null;
      void get().refreshGitStatus();
    }, GIT_REFRESH_DEBOUNCE_MS);
  },

  applyOutputEvent: (event) => {
    const activeId = get().activeCommandId;
    if (!activeId || activeId !== event.commandId) {
      if (get().isRunning && !activeId) {
        const list = pendingOutputByCommandId.get(event.commandId) ?? [];
        list.push(event);
        pendingOutputByCommandId.set(event.commandId, list);
      }
      return;
    }

    const incoming = mapOutputEventToEntries(event);
    if (incoming.length === 0) {
      return;
    }

    set((state) => ({
      lines: appendEntries(state.lines, incoming),
    }));
  },

  applyCompletedEvent: (event) => {
    const activeId = get().activeCommandId;
    if (!activeId || activeId !== event.commandId) {
      if (get().isRunning && !activeId) {
        pendingCompletedByCommandId.set(event.commandId, event);
      }
      return;
    }

    const metaLine = formatCompletionLine(event);
    set((state) => ({
      lines: appendEntries(state.lines, [metaLine]),
      activeCommandId: null,
      isRunning: false,
      lastExitCode: event.exitCode,
    }));

    void get().refreshGitStatus();
  },
}));

export function attachTerminalSubscriptions(): void {
  if (!outputUnsubscribe) {
    outputUnsubscribe = sendaClient.subscribeTerminalOutput((event) => {
      useTerminalStore.getState().applyOutputEvent(event);
    });
  }

  if (!completedUnsubscribe) {
    completedUnsubscribe = sendaClient.subscribeTerminalCompleted((event) => {
      useTerminalStore.getState().applyCompletedEvent(event);
    });
  }
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendaClient } from '../ipc/client';
import { resetTerminalSubscriptionsForTests, useTerminalStore } from './terminalStore';

describe('terminalStore', () => {
  beforeEach(() => {
    resetTerminalSubscriptionsForTests();
    vi.spyOn(sendaClient.terminal, 'getGitStatus').mockResolvedValue({
      isGitRepository: true,
      branch: 'main',
      ahead: 0,
      behind: 0,
      stagedCount: 0,
      unstagedCount: 0,
      untrackedCount: 0,
      isDetached: false,
    });
    useTerminalStore.setState({
      workspaceRootPath: null,
      lines: [],
      activeCommandId: null,
      activeShell: null,
      isRunning: false,
      lastExitCode: null,
      commandHistory: [],
      gitStatus: null,
      isRefreshingGit: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetTerminalSubscriptionsForTests();
  });

  it('buffers output and completion events arriving before execute RPC resolves', async () => {
    let resolveExecute!: (value: {
      commandId: string;
      workingDirectory: string;
      shell: string;
    }) => void;
    vi.spyOn(sendaClient.terminal, 'execute').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveExecute = resolve;
        }),
    );

    useTerminalStore.getState().resetForWorkspace('/repo/demo');
    const execPromise = useTerminalStore.getState().executeCommand('git status');

    // Simulate fast command pushing events before execute() promise settles.
    useTerminalStore.getState().applyOutputEvent({
      commandId: 'cmd-fast-1',
      lines: [{ stream: 'stdout', text: 'On branch main', timestampUtc: '2026-01-01T00:00:00Z' }],
      truncated: false,
    });
    useTerminalStore.getState().applyCompletedEvent({
      commandId: 'cmd-fast-1',
      exitCode: 0,
      canceled: false,
      timedOut: false,
      durationMs: 15,
    });

    resolveExecute({ commandId: 'cmd-fast-1', workingDirectory: '/repo/demo', shell: 'pwsh' });
    await execPromise;

    const state = useTerminalStore.getState();
    expect(state.isRunning).toBe(false);
    expect(state.activeCommandId).toBeNull();
    expect(state.lastExitCode).toBe(0);
    expect(state.activeShell).toBe('pwsh');
    expect(state.lines.some((l) => l.text === 'On branch main')).toBe(true);
    expect(state.lines.some((l) => l.text.startsWith('Exited with code 0'))).toBe(true);
    expect(state.commandHistory).toEqual(['git status']);
  });

  it('handles clear and cls locally without invoking IPC', async () => {
    const execSpy = vi.spyOn(sendaClient.terminal, 'execute');
    useTerminalStore.getState().resetForWorkspace('/repo/demo');
    useTerminalStore.setState({
      lines: [{ id: '1', kind: 'stdout', text: 'old output', timestamp: '' }],
    });

    await useTerminalStore.getState().executeCommand('clear');
    expect(useTerminalStore.getState().lines).toHaveLength(0);
    expect(execSpy).not.toHaveBeenCalled();

    useTerminalStore.setState({
      lines: [{ id: '2', kind: 'stdout', text: 'more output', timestamp: '' }],
    });
    await useTerminalStore.getState().executeCommand('CLS');
    expect(useTerminalStore.getState().lines).toHaveLength(0);
    expect(execSpy).not.toHaveBeenCalled();
  });
});

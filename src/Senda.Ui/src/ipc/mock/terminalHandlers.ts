import {
  IpcErrorCodes,
  IpcEventNames,
  RpcClientError,
  type CancelTerminalCommandParams,
  type ExecuteTerminalCommandParams,
  type GitStatusResultDto,
} from '../types';
import type { MockContext, MockHandlerFn } from './mockContext';

export function createTerminalHandlers(ctx: MockContext): Record<string, MockHandlerFn> {
  return {
    'terminal.execute': (params) => {
      const input = params as ExecuteTerminalCommandParams;
      const ws = ctx.requireWorkspace();
      const command = input?.command?.trim();
      if (!command) {
        throw new RpcClientError(IpcErrorCodes.InvalidParams, "Parameter 'command' is required.");
      }
      if (ctx.activeMockTerminal) {
        throw new RpcClientError(IpcErrorCodes.Conflict, 'A terminal command is already running.');
      }

      const commandId = `term-${crypto.randomUUID()}`;
      const startedAt = Date.now();
      let canceled = false;

      const timer = setTimeout(() => {
        if (canceled) {
          return;
        }

        const lower = command.toLowerCase();
        let lines: Array<{ stream: 'stdout' | 'stderr'; text: string }>;
        if (lower.startsWith('git status')) {
          lines = [
            { stream: 'stdout', text: 'On branch main' },
            { stream: 'stdout', text: "Your branch is ahead of 'origin/main' by 1 commit." },
            { stream: 'stdout', text: 'Changes not staged for commit:' },
            { stream: 'stdout', text: '\tmodified:   collections/users/list-users.request.json' },
            { stream: 'stdout', text: '\tmodified:   workspace.senda.json' },
            { stream: 'stdout', text: 'Untracked files:' },
            { stream: 'stdout', text: '\tcollections/get-health.request.json' },
          ];
        } else if (lower.startsWith('git log')) {
          lines = [
            { stream: 'stdout', text: 'a1b2c3d feat: add user list endpoint' },
            { stream: 'stdout', text: 'd4e5f6a chore: initialize senda workspace' },
          ];
        } else if (lower.startsWith('git diff')) {
          lines = [
            { stream: 'stdout', text: 'diff --git a/workspace.senda.json b/workspace.senda.json' },
            { stream: 'stdout', text: '--- a/workspace.senda.json' },
            { stream: 'stdout', text: '+++ b/workspace.senda.json' },
            { stream: 'stdout', text: '@@ -1,3 +1,3 @@' },
            { stream: 'stdout', text: '-  "name": "Demo API"' },
            { stream: 'stdout', text: '+  "name": "Demo API Workspace"' },
          ];
        } else if (lower.startsWith('git branch')) {
          lines = [{ stream: 'stdout', text: '* main' }];
        } else if (lower.startsWith('echo ')) {
          lines = [{ stream: 'stdout', text: command.slice(5).replace(/^['"]|['"]$/g, '') }];
        } else {
          lines = [
            { stream: 'stdout', text: `[mock shell] Executed "${command}" in ${ws.rootPath}` },
          ];
        }

        const now = new Date().toISOString();
        ctx.emitEvent(IpcEventNames.TerminalOutput, {
          commandId,
          lines: lines.map((line) => ({ ...line, timestampUtc: now })),
          truncated: false,
        });

        ctx.activeMockTerminal = null;
        ctx.emitEvent(IpcEventNames.TerminalCompleted, {
          commandId,
          exitCode: 0,
          canceled: false,
          timedOut: false,
          durationMs: Math.max(1, Date.now() - startedAt),
        });
      }, 60);

      ctx.activeMockTerminal = {
        commandId,
        cancel: () => {
          if (canceled) {
            return;
          }
          canceled = true;
          clearTimeout(timer);
          ctx.activeMockTerminal = null;
          ctx.emitEvent(IpcEventNames.TerminalCompleted, {
            commandId,
            exitCode: null,
            canceled: true,
            timedOut: false,
            durationMs: Math.max(1, Date.now() - startedAt),
          });
        },
      };

      return {
        commandId,
        workingDirectory: ws.rootPath,
        shell: 'mock-shell',
      };
    },

    'terminal.cancel': (params) => {
      const input = params as CancelTerminalCommandParams;
      if (ctx.activeMockTerminal?.commandId === input.commandId) {
        ctx.activeMockTerminal.cancel();
        return { canceled: true };
      }
      return { canceled: false };
    },

    'terminal.getGitStatus': () => {
      ctx.requireWorkspace();
      return {
        isGitRepository: true,
        branch: 'main',
        ahead: 1,
        behind: 0,
        stagedCount: 0,
        unstagedCount: 2,
        untrackedCount: 1,
        isDetached: false,
      } satisfies GitStatusResultDto;
    },
  };
}

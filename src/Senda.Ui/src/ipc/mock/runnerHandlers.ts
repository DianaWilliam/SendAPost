import {
  IpcErrorCodes,
  IpcEventNames,
  RpcClientError,
  type CancelRunParams,
  type ExportRunReportParams,
  type GetRunSnapshotParams,
  type GetRunSnapshotResultDto,
  type PreviewDataFileParams,
  type PreviewDataFileResultDto,
  type RequestDto,
  type RunnerAssertionResultDto,
  type RunnerAssertionRuleDto,
  type RunnerEventItemDto,
  type RunnerExtractionResultDto,
  type RunnerExtractionRuleDto,
  type RunnerRunStatus,
  type RunnerStepOutcomeDto,
  type RunnerSummaryDto,
  type StartRunParams,
} from '../types';
import { evaluateMockJsonPath } from './inspectionHandlers';
import type { MockContext, MockHandlerFn, MockRunState } from './mockContext';
import { cloneValue, MOCK_RUNNER_DATA_ROWS } from './mockSeedData';

function resolveMockTemplateUrl(
  template: string,
  row: Record<string, string>,
  runtime: Map<string, string>,
): string {
  return template.replace(/\{\{\s*([^}\s]+)\s*\}\}/g, (match, key: string) => {
    if (runtime.has(key)) {
      return runtime.get(key) ?? '';
    }
    if (key in row) {
      return row[key];
    }
    if (key === 'baseUrl') {
      return 'https://api.dev.senda.local';
    }
    if (key === 'apiVersion') {
      return 'v1';
    }
    return match;
  });
}

function evaluateMockAssertion(
  rule: RunnerAssertionRuleDto,
  statusCode: number,
  durationMs: number,
  bodyText: string,
  bodyObj: Record<string, unknown>,
): RunnerAssertionResultDto {
  const label =
    rule.name?.trim() ||
    `${rule.kind} ${rule.target ?? rule.expectedValue ?? rule.expectedInt ?? ''}`.trim();
  const ignoreCase = Boolean(rule.ignoreCase);
  switch (rule.kind) {
    case 'statusCodeEquals': {
      const expected = rule.expectedInt ?? Number(rule.expectedValue);
      const passed = statusCode === expected;
      return {
        label,
        kind: rule.kind,
        passed,
        expected: String(expected),
        actual: String(statusCode),
        errorMessage: passed ? null : `Expected status ${expected}, got ${statusCode}.`,
      };
    }
    case 'statusCodeRange': {
      const min = rule.minInt ?? 200;
      const max = rule.maxInt ?? 299;
      const passed = statusCode >= min && statusCode <= max;
      return {
        label,
        kind: rule.kind,
        passed,
        expected: `${min}..${max}`,
        actual: String(statusCode),
        errorMessage: passed ? null : `Expected status in ${min}..${max}, got ${statusCode}.`,
      };
    }
    case 'maxDurationMs': {
      const maxMs = rule.maxDurationMs ?? Number(rule.expectedValue);
      const passed = durationMs <= maxMs;
      return {
        label,
        kind: rule.kind,
        passed,
        expected: `<= ${maxMs} ms`,
        actual: `${durationMs} ms`,
        errorMessage: passed ? null : `Expected duration <= ${maxMs} ms, got ${durationMs} ms.`,
      };
    }
    case 'bodyContains': {
      const expected = rule.expectedValue ?? '';
      const passed = ignoreCase
        ? bodyText.toLowerCase().includes(expected.toLowerCase())
        : bodyText.includes(expected);
      return {
        label,
        kind: rule.kind,
        passed,
        expected,
        actual: passed ? expected : null,
        errorMessage: passed ? null : `Response body does not contain '${expected}'.`,
      };
    }
    case 'jsonPathExists':
    case 'jsonPathEquals':
    case 'jsonPathContains': {
      const res = evaluateMockJsonPath(bodyObj, rule.target ?? '');
      if (!res.isSuccess || res.matches.length === 0) {
        return {
          label,
          kind: rule.kind,
          passed: false,
          expected: rule.kind === 'jsonPathExists' ? 'exists' : (rule.expectedValue ?? null),
          actual: null,
          errorMessage: res.isSuccess
            ? `JSONPath '${rule.target}' did not match any value.`
            : res.errorMessage,
        };
      }
      const actual = String(res.matches[0].value ?? '');
      const expected = rule.expectedValue ?? '';
      if (rule.kind === 'jsonPathExists') {
        return {
          label,
          kind: rule.kind,
          passed: true,
          expected: 'exists',
          actual,
          errorMessage: null,
        };
      }
      const passed =
        rule.kind === 'jsonPathEquals'
          ? ignoreCase
            ? actual.toLowerCase() === expected.toLowerCase()
            : actual === expected
          : ignoreCase
            ? actual.toLowerCase().includes(expected.toLowerCase())
            : actual.includes(expected);
      return {
        label,
        kind: rule.kind,
        passed,
        expected,
        actual,
        errorMessage: passed
          ? null
          : `Expected '${rule.target}' to match '${expected}', got '${actual}'.`,
      };
    }
    default:
      return {
        label,
        kind: rule.kind,
        passed: true,
        expected: null,
        actual: null,
        errorMessage: null,
      };
  }
}

export function createRunnerHandlers(ctx: MockContext): Record<string, MockHandlerFn> {
  return {
    'runner.pickDataFile': () => ({ selectedPath: '/mock/data/users.json' }),

    'runner.previewDataFile': (params): PreviewDataFileResultDto => {
      const input = params as PreviewDataFileParams;
      const filePath = input?.filePath?.trim();
      if (!filePath) {
        throw new RpcClientError(IpcErrorCodes.InvalidParams, "Parameter 'filePath' is required.");
      }
      if (filePath.toLowerCase().includes('missing')) {
        throw new RpcClientError(IpcErrorCodes.NotFound, `Data file was not found: '${filePath}'.`);
      }
      if (filePath.toLowerCase().includes('invalid')) {
        throw new RpcClientError(
          IpcErrorCodes.InvalidParams,
          'Data file root element must be a JSON array of objects.',
        );
      }

      const sampleRows = MOCK_RUNNER_DATA_ROWS.slice(0, Math.max(1, input.maxRows ?? 50));
      return {
        filePath,
        totalRows: MOCK_RUNNER_DATA_ROWS.length,
        columns: ['userId', 'email', 'role'],
        sampleRows,
      };
    },

    'runner.start': (params) => {
      const input = params as StartRunParams;
      if (ctx.activeMockRun) {
        throw new RpcClientError(
          IpcErrorCodes.Conflict,
          'A collection run is already in progress.',
        );
      }

      const hasDataFile = Boolean(input.dataFilePath?.trim());
      if (hasDataFile && (input.iterations ?? 1) > 1) {
        throw new RpcClientError(
          IpcErrorCodes.InvalidParams,
          "Parameter 'iterations' greater than 1 cannot be combined with 'dataFilePath'.",
        );
      }

      const stepInputs: Array<{
        request: RequestDto;
        assertions: RunnerAssertionRuleDto[];
        extractions: RunnerExtractionRuleDto[];
      }> = [];

      if (input.steps && input.steps.length > 0) {
        for (let i = 0; i < input.steps.length; i++) {
          const s = input.steps[i];
          let request = s.request ?? null;
          if (!request && s.requestId) {
            const ws = ctx.requireWorkspace();
            const found = ws.requests.find((r) => r.request.id === s.requestId);
            if (!found) {
              throw new RpcClientError(
                IpcErrorCodes.NotFound,
                `Request '${s.requestId}' was not found in the active workspace.`,
              );
            }
            request = cloneValue(found.request);
          }
          if (!request) {
            throw new RpcClientError(
              IpcErrorCodes.InvalidParams,
              `Step ${i} must specify either 'request' or 'requestId'.`,
            );
          }
          stepInputs.push({
            request,
            assertions: s.assertions ?? [],
            extractions: s.extractions ?? [],
          });
        }
      } else if (input.requestIds && input.requestIds.length > 0) {
        const ws = ctx.requireWorkspace();
        for (const reqId of input.requestIds) {
          const found = ws.requests.find((r) => r.request.id === reqId);
          if (!found) {
            throw new RpcClientError(
              IpcErrorCodes.NotFound,
              `Request '${reqId}' was not found in the active workspace.`,
            );
          }
          stepInputs.push({ request: cloneValue(found.request), assertions: [], extractions: [] });
        }
      } else {
        throw new RpcClientError(
          IpcErrorCodes.InvalidParams,
          "Either 'steps' or 'requestIds' must contain at least one request.",
        );
      }

      const rows: Array<Record<string, string>> = hasDataFile
        ? MOCK_RUNNER_DATA_ROWS
        : Array.from({ length: Math.max(1, input.iterations ?? 1) }, () => ({}));

      const runId = `mock-run-${ctx.runSeq++}`;
      const totalIterations = rows.length;
      const totalSteps = totalIterations * stepInputs.length;
      const startedAtUtc = new Date().toISOString();
      const startMs = performance.now();

      const state: MockRunState = {
        runId,
        status: 'running',
        progress: {
          completedSteps: 0,
          totalSteps,
          passedSteps: 0,
          failedSteps: 0,
          skippedSteps: 0,
          canceledSteps: 0,
          completedIterations: 0,
          totalIterations,
          elapsedMs: 0,
        },
        summary: null,
        outcomes: [],
        outcomesTruncated: false,
      };
      ctx.mockRuns.set(runId, state);

      let canceled = false;
      let cancelTimer: (() => void) | null = null;
      ctx.activeMockRun = {
        runId,
        cancel: () => {
          canceled = true;
          cancelTimer?.();
        },
      };

      const failurePolicy = input.failurePolicy ?? 'continueAll';
      const captureSnippet = Boolean(input.captureResponseSnippet);

      const delay = (ms: number) =>
        new Promise<void>((resolve) => {
          const id = setTimeout(() => {
            cancelTimer = null;
            resolve();
          }, ms);
          cancelTimer = () => {
            clearTimeout(id);
            cancelTimer = null;
            resolve();
          };
        });

      void (async () => {
        const durations: number[] = [];
        let totalAssertions = 0;
        let passedAssertions = 0;
        let failedAssertions = 0;
        let passedIterations = 0;
        let failedIterations = 0;
        let stopRun = false;

        for (let iterIdx = 0; iterIdx < totalIterations; iterIdx++) {
          if (canceled || stopRun) {
            break;
          }

          const iterRuntime = new Map<string, string>();
          const rowData = rows[iterIdx];
          const iterStart = performance.now();
          let iterPassed = true;
          const batchEvents: RunnerEventItemDto[] = [
            {
              type: 'iterationStarted',
              timestampUtc: new Date().toISOString(),
              iterationIndex: iterIdx,
            },
          ];

          for (let stepIdx = 0; stepIdx < stepInputs.length; stepIdx++) {
            if (canceled || stopRun) {
              break;
            }

            await delay(15);
            if (canceled) {
              break;
            }

            const step = stepInputs[stepIdx];
            const url = resolveMockTemplateUrl(step.request.urlTemplate, rowData, iterRuntime);
            const bodyObj = {
              ok: true,
              iteration: iterIdx,
              step: stepIdx,
              token: `tok-${iterIdx}-${stepIdx}`,
              userId: rowData.userId ?? String(iterIdx + 1),
              email: rowData.email ?? `user${iterIdx + 1}@senda.local`,
            };
            const bodyText = JSON.stringify(bodyObj);
            const durationMs = 18 + ((iterIdx * 7 + stepIdx * 11) % 35);
            durations.push(durationMs);

            const extractions: RunnerExtractionResultDto[] = step.extractions.map((rule) => {
              const evalRes = evaluateMockJsonPath(bodyObj, rule.jsonPath);
              if (!evalRes.isSuccess || evalRes.matches.length === 0) {
                return {
                  variableKey: rule.variableKey,
                  jsonPath: rule.jsonPath,
                  succeeded: false,
                  isSecret: Boolean(rule.isSecret),
                  valuePreview: null,
                  errorMessage: evalRes.isSuccess
                    ? `JSONPath '${rule.jsonPath}' did not match any value.`
                    : evalRes.errorMessage,
                };
              }
              const raw = String(evalRes.matches[0].value ?? '');
              iterRuntime.set(rule.variableKey, raw);
              return {
                variableKey: rule.variableKey,
                jsonPath: rule.jsonPath,
                succeeded: true,
                isSecret: Boolean(rule.isSecret),
                valuePreview: rule.isSecret ? '***' : raw,
                errorMessage: null,
              };
            });

            const assertions: RunnerAssertionResultDto[] = step.assertions.map((rule) => {
              totalAssertions++;
              const result = evaluateMockAssertion(rule, 200, durationMs, bodyText, bodyObj);
              if (result.passed) {
                passedAssertions++;
              } else {
                failedAssertions++;
              }
              return result;
            });

            const failedRequiredExtract = step.extractions.some(
              (r, idx) => r.failIfMissing && !extractions[idx].succeeded,
            );
            const stepPassed = assertions.every((a) => a.passed) && !failedRequiredExtract;

            const outcome: RunnerStepOutcomeDto = {
              iterationIndex: iterIdx,
              stepIndex: stepIdx,
              requestId: step.request.id,
              requestName: step.request.name,
              method: step.request.method ?? 'GET',
              resolvedUrl: url,
              status: stepPassed ? 'passed' : 'failed',
              statusCode: 200,
              reasonPhrase: 'OK',
              startedAtUtc: new Date().toISOString(),
              timeToFirstByteMs: Math.round(durationMs * 0.6),
              totalDurationMs: durationMs,
              bodySizeBytes: bodyText.length,
              headersSizeBytes: 128,
              errorMessage: stepPassed
                ? null
                : (assertions.find((a) => !a.passed)?.errorMessage ?? 'Step failed.'),
              assertions,
              extractions,
              responseSnippet: !stepPassed || captureSnippet ? bodyText : null,
              unresolvedVariables: [],
            };

            state.outcomes.push(outcome);
            state.progress.completedSteps++;
            if (stepPassed) {
              state.progress.passedSteps++;
            } else {
              state.progress.failedSteps++;
              iterPassed = false;
            }
            state.progress.elapsedMs = performance.now() - startMs;

            batchEvents.push({
              type: 'stepCompleted',
              timestampUtc: new Date().toISOString(),
              iterationIndex: iterIdx,
              outcome,
            });

            if (!stepPassed) {
              if (failurePolicy === 'stopIterationOnFailure') {
                for (let skipIdx = stepIdx + 1; skipIdx < stepInputs.length; skipIdx++) {
                  const skipStep = stepInputs[skipIdx];
                  const skipOutcome: RunnerStepOutcomeDto = {
                    iterationIndex: iterIdx,
                    stepIndex: skipIdx,
                    requestId: skipStep.request.id,
                    requestName: skipStep.request.name,
                    method: skipStep.request.method ?? 'GET',
                    status: 'skipped',
                    startedAtUtc: new Date().toISOString(),
                    timeToFirstByteMs: 0,
                    totalDurationMs: 0,
                    bodySizeBytes: 0,
                    headersSizeBytes: 0,
                    assertions: [],
                    extractions: [],
                    unresolvedVariables: [],
                  };
                  state.outcomes.push(skipOutcome);
                  state.progress.completedSteps++;
                  state.progress.skippedSteps++;
                  batchEvents.push({
                    type: 'stepCompleted',
                    timestampUtc: new Date().toISOString(),
                    iterationIndex: iterIdx,
                    outcome: skipOutcome,
                  });
                }
                break;
              }
              if (failurePolicy === 'stopRunOnFailure') {
                stopRun = true;
                break;
              }
            }
          }

          if (!canceled) {
            state.progress.completedIterations++;
            if (iterPassed) {
              passedIterations++;
            } else {
              failedIterations++;
            }
            batchEvents.push({
              type: 'iterationCompleted',
              timestampUtc: new Date().toISOString(),
              iterationIndex: iterIdx,
              iterationPassed: iterPassed,
              iterationDurationMs: performance.now() - iterStart,
            });
          }

          ctx.emitEvent(IpcEventNames.RunnerBatch, {
            runId,
            events: batchEvents,
            progress: cloneValue(state.progress),
          });
        }

        durations.sort((a, b) => a - b);
        const minMs = durations[0] ?? 0;
        const maxMs = durations[durations.length - 1] ?? 0;
        const avgMs =
          durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : 0;
        const p95Idx =
          durations.length > 0
            ? Math.min(durations.length - 1, Math.max(0, Math.ceil(0.95 * durations.length) - 1))
            : 0;
        const p95Ms = durations[p95Idx] ?? 0;

        const finalStatus: RunnerRunStatus = canceled ? 'canceled' : 'completed';
        const summary: RunnerSummaryDto = {
          runId,
          status: finalStatus,
          startedAtUtc,
          finishedAtUtc: new Date().toISOString(),
          totalDurationMs: performance.now() - startMs,
          totalIterations,
          completedIterations: state.progress.completedIterations,
          passedIterations,
          failedIterations,
          totalSteps,
          completedSteps: state.progress.completedSteps,
          passedSteps: state.progress.passedSteps,
          failedSteps: state.progress.failedSteps,
          skippedSteps: state.progress.skippedSteps,
          canceledSteps: state.progress.canceledSteps,
          totalAssertions,
          passedAssertions,
          failedAssertions,
          minStepDurationMs: minMs,
          avgStepDurationMs: avgMs,
          p95StepDurationMs: p95Ms,
          maxStepDurationMs: maxMs,
        };

        state.status = finalStatus;
        state.summary = summary;
        if (ctx.activeMockRun?.runId === runId) {
          ctx.activeMockRun = null;
        }

        ctx.emitEvent(IpcEventNames.RunnerCompleted, {
          runId,
          status: finalStatus,
          summary,
        });
      })();

      return { runId, totalIterations, totalSteps };
    },

    'runner.cancel': (params) => {
      const input = params as CancelRunParams;
      if (ctx.activeMockRun?.runId === input.runId) {
        ctx.activeMockRun.cancel();
        return { canceled: true };
      }
      return { canceled: false };
    },

    'runner.getRunSnapshot': (params): GetRunSnapshotResultDto => {
      const input = params as GetRunSnapshotParams;
      const state = ctx.mockRuns.get(input.runId);
      if (!state) {
        throw new RpcClientError(IpcErrorCodes.NotFound, `Run '${input.runId}' was not found.`);
      }
      const offset = Math.max(0, input.offset ?? 0);
      const limit = Math.min(1000, Math.max(1, input.limit ?? 200));
      return {
        runId: state.runId,
        status: state.status,
        progress: state.progress,
        summary: state.summary,
        totalOutcomes: state.outcomes.length,
        outcomesTruncated: state.outcomesTruncated,
        offset,
        limit,
        outcomes: state.outcomes.slice(offset, offset + limit),
      };
    },

    'runner.exportReport': (params) => {
      const input = params as ExportRunReportParams;
      const state = ctx.mockRuns.get(input.runId);
      if (!state) {
        throw new RpcClientError(IpcErrorCodes.NotFound, `Run '${input.runId}' was not found.`);
      }
      if (state.status === 'running') {
        throw new RpcClientError(
          IpcErrorCodes.Conflict,
          'Cannot export report while the run is still in progress.',
        );
      }
      const format = (input.format ?? 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
      return {
        exported: true,
        filePath: input.outputPath ?? `/mock/exports/senda-run.${format}`,
        format,
      };
    },
  };
}

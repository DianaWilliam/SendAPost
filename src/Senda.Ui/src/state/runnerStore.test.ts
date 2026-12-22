import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendaClient } from '../ipc/client';
import {
  IpcErrorCodes,
  RpcClientError,
  type RunnerBatchEventDto,
  type RunnerCompletedEventDto,
  type StartRunResultDto,
} from '../ipc/types';
import { resetRunnerSubscriptionsForTests, useRunnerStore } from './runnerStore';

function buildSummary(runId: string, status: 'completed' | 'canceled' | 'failed' = 'completed') {
  return {
    runId,
    status,
    startedAtUtc: '2026-12-20T00:00:00Z',
    finishedAtUtc: '2026-12-20T00:00:01Z',
    totalDurationMs: 120,
    totalIterations: 1,
    completedIterations: 1,
    passedIterations: status === 'completed' ? 1 : 0,
    failedIterations: status === 'completed' ? 0 : 1,
    totalSteps: 1,
    completedSteps: 1,
    passedSteps: status === 'completed' ? 1 : 0,
    failedSteps: status === 'completed' ? 0 : 1,
    skippedSteps: 0,
    canceledSteps: 0,
    totalAssertions: 1,
    passedAssertions: status === 'completed' ? 1 : 0,
    failedAssertions: status === 'completed' ? 0 : 1,
    minStepDurationMs: 40,
    avgStepDurationMs: 40,
    p95StepDurationMs: 40,
    maxStepDurationMs: 40,
  };
}

describe('runnerStore', () => {
  beforeEach(() => {
    resetRunnerSubscriptionsForTests();
    useRunnerStore.getState().resetAll();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('buffers fast batch/completed events arriving before runner.start resolves', async () => {
    let resolveStart!: (value: StartRunResultDto) => void;
    vi.spyOn(sendaClient.runner, 'start').mockImplementation(
      () =>
        new Promise<StartRunResultDto>((resolve) => {
          resolveStart = resolve;
        }),
    );

    useRunnerStore.getState().addRequestStep('req-1');
    const startPromise = useRunnerStore.getState().startRun();
    expect(useRunnerStore.getState().status).toBe('starting');

    const batch: RunnerBatchEventDto = {
      runId: 'fast-run-1',
      events: [
        {
          type: 'stepCompleted',
          timestampUtc: '2026-12-20T00:00:00Z',
          iterationIndex: 0,
          outcome: {
            iterationIndex: 0,
            stepIndex: 0,
            requestId: 'req-1',
            requestName: 'Ping',
            method: 'GET',
            resolvedUrl: 'https://api.test/ping',
            status: 'passed',
            statusCode: 200,
            reasonPhrase: 'OK',
            startedAtUtc: '2026-12-20T00:00:00Z',
            timeToFirstByteMs: 10,
            totalDurationMs: 40,
            bodySizeBytes: 12,
            headersSizeBytes: 20,
            assertions: [],
            extractions: [],
            unresolvedVariables: [],
          },
        },
      ],
      progress: {
        completedSteps: 1,
        totalSteps: 1,
        passedSteps: 1,
        failedSteps: 0,
        skippedSteps: 0,
        canceledSteps: 0,
        completedIterations: 1,
        totalIterations: 1,
        elapsedMs: 40,
      },
    };

    const completed: RunnerCompletedEventDto = {
      runId: 'fast-run-1',
      status: 'completed',
      summary: buildSummary('fast-run-1'),
    };

    // Simulate events arriving BEFORE start() promise resolves.
    useRunnerStore.getState().applyBatch(batch);
    useRunnerStore.getState().applyCompleted(completed);
    expect(useRunnerStore.getState().outcomes).toHaveLength(0);

    resolveStart({ runId: 'fast-run-1', totalIterations: 1, totalSteps: 1 });
    await startPromise;

    const finalState = useRunnerStore.getState();
    expect(finalState.runId).toBe('fast-run-1');
    expect(finalState.status).toBe('completed');
    expect(finalState.outcomes).toHaveLength(1);
    expect(finalState.summary?.passedSteps).toBe(1);
  });

  it('handles start conflict, step reordering, cancel, and resetAll', async () => {
    const store = useRunnerStore.getState();
    store.addRequestStep('req-a');
    store.addRequestStep('req-b');
    const firstId = useRunnerStore.getState().steps[0].draftId;
    store.moveStep(firstId, 'down');
    expect(useRunnerStore.getState().steps.map((s) => s.requestId)).toEqual(['req-b', 'req-a']);

    vi.spyOn(sendaClient.runner, 'start').mockRejectedValueOnce(
      new RpcClientError(IpcErrorCodes.Conflict, 'A collection run is already in progress.'),
    );

    await useRunnerStore.getState().startRun();
    expect(useRunnerStore.getState().status).toBe('failed');
    expect(useRunnerStore.getState().runError).toContain('already in progress');

    const cancelSpy = vi
      .spyOn(sendaClient.runner, 'cancel')
      .mockResolvedValueOnce({ canceled: true });
    useRunnerStore.setState({ runId: 'r-active', status: 'running' });
    await useRunnerStore.getState().cancelRun();
    expect(cancelSpy).toHaveBeenCalledWith({ runId: 'r-active' });

    useRunnerStore.getState().resetAll();
    expect(useRunnerStore.getState().steps).toHaveLength(0);
    expect(useRunnerStore.getState().runId).toBeNull();
    expect(useRunnerStore.getState().status).toBe('idle');
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import {
  resetLoadTestSubscriptionsForTests,
  useLoadTestStore,
} from './loadTestStore';
import type { LoadTestCompletedEventDto, LoadTestTickEventDto } from '../ipc/types';

describe('loadTestStore', () => {
  beforeEach(() => {
    resetLoadTestSubscriptionsForTests();
    useLoadTestStore.getState().resetAll();
  });

  it('buffers ticks received before runId is set and applies them on match', () => {
    const tick: LoadTestTickEventDto = {
      runId: 'run-1',
      timestampUtc: '2026-12-21T00:00:01Z',
      elapsedSeconds: 1,
      totalDurationSeconds: 10,
      activeVus: 5,
      targetVus: 5,
      latestPoint: {
        elapsedSeconds: 1,
        timestampUtc: '2026-12-21T00:00:01Z',
        activeVus: 5,
        targetVus: 5,
        requestsPerSec: 25,
        errorsPerSec: 0,
        bytesPerSec: 1024,
        latencyP50Ms: 12,
        latencyP95Ms: 25,
        latencyP99Ms: 40,
        latencyAvgMs: 15,
        droppedIterationsPerSec: 0,
      },
      liveSnapshot: {
        totalRequests: 25,
        totalIterations: 25,
        droppedIterations: 0,
        passedRequests: 25,
        failedRequests: 0,
        errorRatePct: 0,
        totalAssertions: 0,
        passedAssertions: 0,
        failedAssertions: 0,
        checksPassRatePct: 100,
        avgRps: 25,
        peakRps: 25,
        totalBytesReceived: 1024,
        throughputBytesPerSec: 1024,
        minMs: 5,
        avgMs: 15,
        p50Ms: 12,
        p90Ms: 22,
        p95Ms: 25,
        p99Ms: 40,
        maxMs: 45,
        avgTtfbMs: 10,
        peakVus: 5,
        statusCodes: { '200': 25 },
        steps: [],
        thresholds: [],
        recentErrors: [],
      },
    };

    useLoadTestStore.getState().applyTick(tick);
    expect(useLoadTestStore.getState().timeSeries).toHaveLength(0);

    useLoadTestStore.setState({ runId: 'run-1', status: 'running' });
    useLoadTestStore.getState().applyTick(tick);
    expect(useLoadTestStore.getState().timeSeries).toHaveLength(1);
    expect(useLoadTestStore.getState().liveSnapshot?.totalRequests).toBe(25);
  });

  it('applies completed event and prepends history entry', () => {
    useLoadTestStore.setState({ runId: 'run-2', status: 'running' });
    const completed: LoadTestCompletedEventDto = {
      runId: 'run-2',
      status: 'completed',
      summary: {
        runId: 'run-2',
        status: 'completed',
        startedAtUtc: '2026-12-21T00:00:00Z',
        finishedAtUtc: '2026-12-21T00:00:05Z',
        totalDurationMs: 5000,
        peakVus: 10,
        totalIterations: 50,
        droppedIterations: 0,
        totalRequests: 50,
        passedRequests: 50,
        failedRequests: 0,
        errorRatePct: 0,
        totalAssertions: 0,
        passedAssertions: 0,
        failedAssertions: 0,
        checksPassRatePct: 100,
        avgRps: 10,
        peakRps: 12,
        totalBytesReceived: 5000,
        throughputBytesPerSec: 1000,
        minMs: 5,
        avgMs: 20,
        p50Ms: 18,
        p90Ms: 30,
        p95Ms: 35,
        p99Ms: 45,
        maxMs: 50,
        avgTtfbMs: 12,
        statusCodes: { '200': 50 },
        steps: [],
        thresholds: [],
        allThresholdsPassed: null,
        timeSeries: [],
        recentErrors: [],
      },
      historyEntry: {
        id: 'h-1',
        runId: 'run-2',
        scenarioName: 'Smoke',
        profileKind: 'fixedVus',
        profileSummary: '10 VUs / 5s',
        status: 'completed',
        startedAtUtc: '2026-12-21T00:00:00Z',
        finishedAtUtc: '2026-12-21T00:00:05Z',
        durationSeconds: 5,
        peakVus: 10,
        totalRequests: 50,
        totalIterations: 50,
        droppedIterations: 0,
        failedRequests: 0,
        errorRatePct: 0,
        avgRps: 10,
        peakRps: 12,
        minMs: 5,
        avgMs: 20,
        p50Ms: 18,
        p90Ms: 30,
        p95Ms: 35,
        p99Ms: 45,
        maxMs: 50,
        avgTtfbMs: 12,
        throughputBytesPerSec: 1000,
        thresholdsPassed: null,
        passedThresholds: 0,
        totalThresholds: 0,
        steps: [],
      },
    };

    useLoadTestStore.getState().applyCompleted(completed);
    expect(useLoadTestStore.getState().status).toBe('completed');
    expect(useLoadTestStore.getState().history).toHaveLength(1);
    expect(useLoadTestStore.getState().history[0].id).toBe('h-1');
  });
});

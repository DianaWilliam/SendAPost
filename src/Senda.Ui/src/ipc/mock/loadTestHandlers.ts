import {
  IpcErrorCodes,
  IpcEventNames,
  RpcClientError,
  type CancelLoadTestParams,
  type DeleteLoadHistoryEntryParams,
  type DeleteLoadScenarioParams,
  type ExportLoadReportParams,
  type GetLoadTestSnapshotParams,
  type LoadHistoryEntryDto,
  type LoadTestCompletedEventDto,
  type LoadTestLiveSnapshotDto,
  type LoadTestSummaryDto,
  type LoadTestTickEventDto,
  type LoadTimeSeriesPointDto,
  type PersistedLoadScenarioDto,
  type SaveLoadScenarioParams,
  type StartLoadTestParams,
} from '../types';
import type { MockContext, MockHandlerFn } from './mockContext';
import { cloneValue, slugify } from './mockSeedData';

export function createLoadTestHandlers(ctx: MockContext): Record<string, MockHandlerFn> {
  return {
    'loadTest.start': (params) => {
      const req = params as StartLoadTestParams;
      const ws = ctx.requireWorkspace();
      if (ctx.activeMockRun || ctx.activeMockLoadTest) {
        throw new RpcClientError(
          IpcErrorCodes.Conflict,
          'Another run or load test is already in progress.',
        );
      }

      const totalDurationSeconds = Math.max(
        1,
        req.profile.kind === 'rampUp'
          ? req.profile.rampUpSeconds + req.profile.holdSeconds
          : req.profile.kind === 'stages'
            ? req.profile.stages.reduce((sum, s) => sum + s.durationSeconds, 0)
            : req.profile.durationSeconds,
      );
      const peakVus =
        req.profile.kind === 'targetRps'
          ? req.profile.maxVusLimit
          : req.profile.kind === 'stages'
            ? Math.max(1, ...req.profile.stages.map((s) => s.targetVus))
            : Math.max(req.profile.vus, req.profile.startVus || 1);

      const runId = `mock-load-${ctx.runSeq++}`;
      const startedAtUtc = new Date().toISOString();
      const state = {
        status: 'running',
        elapsedSeconds: 0,
        totalDurationSeconds,
        timeSeries: [] as LoadTimeSeriesPointDto[],
        liveSnapshot: null as LoadTestLiveSnapshotDto | null,
        summary: null as LoadTestSummaryDto | null,
      };
      ctx.mockLoadTests.set(runId, state);

      let totalReqs = 0;
      let totalErrors = 0;
      let canceled = false;

      const finish = (status: 'completed' | 'canceled') => {
        clearInterval(timer);
        ctx.activeMockLoadTest = null;
        const finishedAtUtc = new Date().toISOString();
        const totalElapsed = Math.max(1, state.elapsedSeconds);
        const avgRps = totalReqs / totalElapsed;
        const stepCount = Math.max(1, req.steps.length);
        const stepMetrics = req.steps.map((st, idx) => {
          const reqInfo = ws.requests.find((r) => r.request.id === st.requestId)?.request;
          const stepReqs = Math.max(1, Math.round(totalReqs / stepCount));
          const stepFails = Math.round(totalErrors / stepCount);
          return {
            stepIndex: idx,
            requestId: st.requestId,
            requestName: reqInfo?.name ?? `Step ${idx + 1}`,
            method: reqInfo?.method ?? 'GET',
            totalRequests: stepReqs,
            passedRequests: stepReqs - stepFails,
            failedRequests: stepFails,
            errorRatePct: (stepFails * 100) / stepReqs,
            avgRps: stepReqs / totalElapsed,
            minMs: 18,
            avgMs: 46,
            p50Ms: 42,
            p90Ms: 78,
            p95Ms: 95,
            p99Ms: 142,
            maxMs: 190,
            avgTtfbMs: 31,
            totalBytes: stepReqs * 512,
            statusCodes: {
              '200': stepReqs - stepFails,
              ...(stepFails > 0 ? { '500': stepFails } : {}),
            },
          };
        });

        const thresholdResults = (req.thresholds ?? []).map((t) => {
          const actual =
            t.metric === 'errorRatePct'
              ? totalReqs > 0
                ? (totalErrors * 100) / totalReqs
                : 0
              : t.metric === 'rpsAvg'
                ? avgRps
                : 95;
          const passed =
            t.operator === 'lessThan'
              ? actual < t.threshold
              : t.operator === 'lessThanOrEqual'
                ? actual <= t.threshold
                : t.operator === 'greaterThan'
                  ? actual > t.threshold
                  : actual >= t.threshold;
          return {
            thresholdId: t.id,
            label: t.label ?? `${t.metric} ${t.operator} ${t.threshold}`,
            metric: t.metric,
            operator: t.operator,
            threshold: t.threshold,
            actualValue: actual,
            stepIndex: t.stepIndex ?? null,
            passed,
          };
        });

        const summary: LoadTestSummaryDto = {
          runId,
          status,
          startedAtUtc,
          finishedAtUtc,
          totalDurationMs: totalElapsed * 1000,
          peakVus,
          totalIterations: Math.round(totalReqs / stepCount),
          droppedIterations: 0,
          totalRequests: totalReqs,
          passedRequests: totalReqs - totalErrors,
          failedRequests: totalErrors,
          errorRatePct: totalReqs > 0 ? (totalErrors * 100) / totalReqs : 0,
          totalAssertions: totalReqs,
          passedAssertions: totalReqs - totalErrors,
          failedAssertions: totalErrors,
          checksPassRatePct: totalReqs > 0 ? ((totalReqs - totalErrors) * 100) / totalReqs : 100,
          avgRps,
          peakRps: Math.max(...state.timeSeries.map((p) => p.requestsPerSec), avgRps),
          totalBytesReceived: totalReqs * 512,
          throughputBytesPerSec: (totalReqs * 512) / totalElapsed,
          minMs: 18,
          avgMs: 46,
          p50Ms: 42,
          p90Ms: 78,
          p95Ms: 95,
          p99Ms: 142,
          maxMs: 190,
          avgTtfbMs: 31,
          statusCodes: {
            '200': totalReqs - totalErrors,
            ...(totalErrors > 0 ? { '500': totalErrors } : {}),
          },
          steps: stepMetrics,
          thresholds: thresholdResults,
          allThresholdsPassed:
            thresholdResults.length === 0 ? null : thresholdResults.every((t) => t.passed),
          timeSeries: [...state.timeSeries],
          recentErrors:
            totalErrors > 0
              ? [
                  {
                    timestampUtc: finishedAtUtc,
                    stepIndex: 0,
                    requestName: stepMetrics[0]?.requestName ?? 'Step 1',
                    statusCode: 500,
                    failureKind: 'HTTP 500',
                    message: 'Simulated mock error',
                    resolvedUrl: 'https://api.dev.senda.local',
                  },
                ]
              : [],
        };
        state.status = status;
        state.summary = summary;

        const historyEntry: LoadHistoryEntryDto = {
          id: `hist-${Date.now()}`,
          runId,
          scenarioId: req.scenarioId ?? null,
          scenarioName: req.scenarioName || 'Ad-hoc Load Test',
          profileKind: req.profile.kind,
          profileSummary: `${peakVus} VUs / ${totalDurationSeconds}s`,
          status,
          startedAtUtc,
          finishedAtUtc,
          durationSeconds: totalElapsed,
          peakVus,
          totalRequests: totalReqs,
          totalIterations: summary.totalIterations,
          droppedIterations: 0,
          failedRequests: totalErrors,
          errorRatePct: summary.errorRatePct,
          avgRps,
          peakRps: summary.peakRps,
          minMs: 18,
          avgMs: 46,
          p50Ms: 42,
          p90Ms: 78,
          p95Ms: 95,
          p99Ms: 142,
          maxMs: 190,
          avgTtfbMs: 31,
          throughputBytesPerSec: summary.throughputBytesPerSec,
          thresholdsPassed: summary.allThresholdsPassed,
          passedThresholds: thresholdResults.filter((t) => t.passed).length,
          totalThresholds: thresholdResults.length,
          steps: stepMetrics.map((s) => ({
            stepIndex: s.stepIndex,
            requestId: s.requestId,
            requestName: s.requestName,
            method: s.method,
            totalRequests: s.totalRequests,
            failedRequests: s.failedRequests,
            avgMs: s.avgMs,
            p50Ms: s.p50Ms,
            p95Ms: s.p95Ms,
            p99Ms: s.p99Ms,
          })),
        };
        ctx.mockLoadHistory = [historyEntry, ...ctx.mockLoadHistory].slice(0, 50);

        const completedPayload: LoadTestCompletedEventDto = {
          runId,
          status,
          summary,
          historyEntry,
        };
        ctx.emitEvent(IpcEventNames.LoadTestCompleted, completedPayload);
      };

      const timer = setInterval(() => {
        if (canceled) {
          return;
        }
        state.elapsedSeconds += 1;
        const rps = Math.max(5, Math.round(peakVus * (1.8 + Math.random() * 0.6)));
        const errs = Math.random() > 0.78 ? 1 : 0;
        totalReqs += rps;
        totalErrors += errs;

        const point: LoadTimeSeriesPointDto = {
          elapsedSeconds: state.elapsedSeconds,
          timestampUtc: new Date().toISOString(),
          activeVus: peakVus,
          targetVus: peakVus,
          requestsPerSec: rps,
          errorsPerSec: errs,
          bytesPerSec: rps * 512,
          latencyP50Ms: 35 + Math.round(Math.random() * 14),
          latencyP95Ms: 80 + Math.round(Math.random() * 28),
          latencyP99Ms: 120 + Math.round(Math.random() * 45),
          latencyAvgMs: 42 + Math.round(Math.random() * 16),
          droppedIterationsPerSec: 0,
        };
        state.timeSeries.push(point);

        const snapshot: LoadTestLiveSnapshotDto = {
          totalRequests: totalReqs,
          totalIterations: Math.round(totalReqs / Math.max(1, req.steps.length)),
          droppedIterations: 0,
          passedRequests: totalReqs - totalErrors,
          failedRequests: totalErrors,
          errorRatePct: (totalErrors * 100) / Math.max(1, totalReqs),
          totalAssertions: totalReqs,
          passedAssertions: totalReqs - totalErrors,
          failedAssertions: totalErrors,
          checksPassRatePct: ((totalReqs - totalErrors) * 100) / Math.max(1, totalReqs),
          avgRps: totalReqs / state.elapsedSeconds,
          peakRps: Math.max(...state.timeSeries.map((p) => p.requestsPerSec)),
          totalBytesReceived: totalReqs * 512,
          throughputBytesPerSec: (totalReqs * 512) / state.elapsedSeconds,
          minMs: 18,
          avgMs: point.latencyAvgMs,
          p50Ms: point.latencyP50Ms,
          p90Ms: Math.round(point.latencyP95Ms * 0.88),
          p95Ms: point.latencyP95Ms,
          p99Ms: point.latencyP99Ms,
          maxMs: point.latencyP99Ms + 30,
          avgTtfbMs: 28,
          peakVus,
          statusCodes: {
            '200': totalReqs - totalErrors,
            ...(totalErrors > 0 ? { '500': totalErrors } : {}),
          },
          steps: [],
          thresholds: [],
          recentErrors: [],
        };
        state.liveSnapshot = snapshot;

        const tickPayload: LoadTestTickEventDto = {
          runId,
          timestampUtc: point.timestampUtc,
          elapsedSeconds: state.elapsedSeconds,
          totalDurationSeconds,
          activeVus: peakVus,
          targetVus: peakVus,
          latestPoint: point,
          liveSnapshot: snapshot,
        };
        ctx.emitEvent(IpcEventNames.LoadTestTick, tickPayload);

        if (state.elapsedSeconds >= totalDurationSeconds) {
          finish('completed');
        }
      }, 1000);

      ctx.activeMockLoadTest = {
        runId,
        cancel: () => {
          canceled = true;
          finish('canceled');
        },
      };

      return { runId, totalDurationSeconds, peakVus };
    },

    'loadTest.cancel': (params) => {
      const req = params as CancelLoadTestParams;
      if (ctx.activeMockLoadTest?.runId === req.runId) {
        ctx.activeMockLoadTest.cancel();
        return { canceled: true };
      }
      return { canceled: false };
    },

    'loadTest.getSnapshot': (params) => {
      const query = params as GetLoadTestSnapshotParams;
      const found = ctx.mockLoadTests.get(query.runId);
      if (!found) {
        throw new RpcClientError(
          IpcErrorCodes.NotFound,
          `Load test '${query.runId}' was not found.`,
        );
      }
      return { runId: query.runId, ...found, activeVus: 0, targetVus: 0 };
    },

    'loadTest.exportReport': (params) => {
      const req = params as ExportLoadReportParams;
      return {
        exported: true,
        outputPath: `/mock/reports/senda-load-${req.runId.slice(0, 8)}.${req.format ?? 'json'}`,
        format: req.format ?? 'json',
      };
    },

    'loadTest.saveScenario': (params) => {
      const ws = ctx.requireWorkspace();
      const req = params as SaveLoadScenarioParams;
      const relativePath =
        req.existingRelativePath?.trim() || `load-tests/${slugify(req.scenario.name)}.load.json`;
      const list: PersistedLoadScenarioDto[] = [...(ws.loadScenarios ?? [])];
      const idx = list.findIndex(
        (s) => s.relativePath === relativePath || s.scenario.id === req.scenario.id,
      );
      const item: PersistedLoadScenarioDto = { relativePath, scenario: cloneValue(req.scenario) };
      if (idx >= 0) {
        list[idx] = item;
      } else {
        list.push(item);
      }
      ws.loadScenarios = list;
      ctx.emitWorkspaceChanged([relativePath]);
      return { relativePath, scenario: cloneValue(req.scenario) };
    },

    'loadTest.deleteScenario': (params) => {
      const ws = ctx.requireWorkspace();
      const req = params as DeleteLoadScenarioParams;
      ws.loadScenarios = (ws.loadScenarios ?? []).filter(
        (s) => s.relativePath !== req.relativePath,
      );
      ctx.emitWorkspaceChanged([req.relativePath]);
      return { deleted: true };
    },

    'loadTest.getHistory': () => ({ entries: cloneValue(ctx.mockLoadHistory) }),

    'loadTest.deleteHistoryEntry': (params) => {
      const req = params as DeleteLoadHistoryEntryParams;
      const before = ctx.mockLoadHistory.length;
      ctx.mockLoadHistory = ctx.mockLoadHistory.filter((h) => h.id !== req.entryId);
      return { deleted: ctx.mockLoadHistory.length < before };
    },

    'loadTest.clearHistory': () => {
      ctx.mockLoadHistory = [];
      return { cleared: true };
    },
  };
}

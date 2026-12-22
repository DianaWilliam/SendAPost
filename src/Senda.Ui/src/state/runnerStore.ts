import { create } from 'zustand';
import { translate } from '../i18n/translator';
import { sendaClient } from '../ipc/client';
import type {
  PreviewDataFileResultDto,
  RunnerAssertionRuleDto,
  RunnerBatchEventDto,
  RunnerCompletedEventDto,
  RunnerExtractionRuleDto,
  RunnerFailurePolicy,
  RunnerProgressDto,
  RunnerStepOutcomeDto,
  RunnerSummaryDto,
} from '../ipc/types';
import { extractErrorMessage } from '../utils/formatters';
import {
  validateRunnerConfig,
  type RunnerOutcomeStatusFilter,
  type RunnerStepDraft,
} from '../utils/runnerHelpers';
import { useSettingsStore } from './settingsStore';
import { useUiStore } from './uiStore';

const MAX_UI_OUTCOMES = 10_000;

export type RunnerUiStatus = 'idle' | 'starting' | 'running' | 'completed' | 'canceled' | 'failed';

let batchUnsubscribe: (() => void) | null = null;
let completedUnsubscribe: (() => void) | null = null;

// Fast localhost runs may emit batch/completed before runner.start RPC resolves.
const pendingBatchesByRunId = new Map<string, RunnerBatchEventDto[]>();
const pendingCompletedByRunId = new Map<string, RunnerCompletedEventDto>();

export function attachRunnerSubscriptions(): void {
  if (!batchUnsubscribe) {
    batchUnsubscribe = sendaClient.subscribeRunnerBatch((event) => {
      useRunnerStore.getState().applyBatch(event);
    });
  }

  if (!completedUnsubscribe) {
    completedUnsubscribe = sendaClient.subscribeRunnerCompleted((event) => {
      useRunnerStore.getState().applyCompleted(event);
    });
  }
}

export function resetRunnerSubscriptionsForTests(): void {
  batchUnsubscribe?.();
  completedUnsubscribe?.();
  batchUnsubscribe = null;
  completedUnsubscribe = null;
  pendingBatchesByRunId.clear();
  pendingCompletedByRunId.clear();
}

interface RunnerState {
  steps: RunnerStepDraft[];
  dataFilePath: string;
  dataFilePreview: PreviewDataFileResultDto | null;
  isPreviewLoading: boolean;
  previewError: string | null;
  iterations: number;
  maxConcurrency: number;
  delayBetweenRequestsMs: number;
  failurePolicy: RunnerFailurePolicy;
  includeSessionRuntime: boolean;
  captureResponseSnippet: boolean;
  environmentIdOverride: string | null;

  runId: string | null;
  status: RunnerUiStatus;
  progress: RunnerProgressDto | null;
  summary: RunnerSummaryDto | null;
  outcomes: RunnerStepOutcomeDto[];
  outcomesTruncated: boolean;
  selectedOutcomeKey: string | null;
  statusFilter: RunnerOutcomeStatusFilter;
  searchText: string;
  runError: string | null;
  isExporting: boolean;

  addRequestStep: (requestId: string) => void;
  addRequestSteps: (requestIds: string[], replace?: boolean) => void;
  removeStep: (draftId: string) => void;
  removeStepsByRequestId: (requestId: string) => void;
  moveStep: (draftId: string, direction: 'up' | 'down') => void;
  clearSteps: () => void;
  setStepAssertions: (draftId: string, assertions: RunnerAssertionRuleDto[]) => void;
  setStepExtractions: (draftId: string, extractions: RunnerExtractionRuleDto[]) => void;

  setDataFilePath: (path: string) => void;
  pickDataFile: () => Promise<void>;
  previewDataFile: (pathOverride?: string) => Promise<void>;
  clearDataFile: () => void;
  setIterations: (iterations: number) => void;
  setMaxConcurrency: (maxConcurrency: number) => void;
  setDelayBetweenRequestsMs: (delayMs: number) => void;
  setFailurePolicy: (policy: RunnerFailurePolicy) => void;
  setIncludeSessionRuntime: (include: boolean) => void;
  setCaptureResponseSnippet: (capture: boolean) => void;
  setEnvironmentIdOverride: (envId: string | null) => void;

  startRun: () => Promise<void>;
  cancelRun: () => Promise<void>;
  exportReport: (format: 'json' | 'csv') => Promise<void>;
  applyBatch: (event: RunnerBatchEventDto) => void;
  applyCompleted: (event: RunnerCompletedEventDto) => void;
  selectOutcome: (key: string | null) => void;
  setStatusFilter: (filter: RunnerOutcomeStatusFilter) => void;
  setSearchText: (text: string) => void;
  resetAll: () => void;
}

function createStepDraft(requestId: string): RunnerStepDraft {
  return {
    draftId: `step-${crypto.randomUUID()}`,
    requestId,
    assertions: [{ kind: 'statusCodeRange', minInt: 200, maxInt: 299 }],
    extractions: [],
  };
}

function mergeBatchIntoOutcomes(
  existing: RunnerStepOutcomeDto[],
  existingTruncated: boolean,
  event: RunnerBatchEventDto,
): { outcomes: RunnerStepOutcomeDto[]; truncated: boolean } {
  const incoming: RunnerStepOutcomeDto[] = [];
  for (const item of event.events) {
    if (item.type === 'stepCompleted' && item.outcome) {
      incoming.push(item.outcome);
    }
  }

  if (incoming.length === 0) {
    return { outcomes: existing, truncated: existingTruncated };
  }

  if (existing.length >= MAX_UI_OUTCOMES) {
    return { outcomes: existing, truncated: true };
  }

  const remaining = MAX_UI_OUTCOMES - existing.length;
  if (incoming.length <= remaining) {
    return { outcomes: [...existing, ...incoming], truncated: existingTruncated };
  }

  return {
    outcomes: [...existing, ...incoming.slice(0, remaining)],
    truncated: true,
  };
}

const initialDraftState = {
  steps: [] as RunnerStepDraft[],
  dataFilePath: '',
  dataFilePreview: null as PreviewDataFileResultDto | null,
  isPreviewLoading: false,
  previewError: null as string | null,
  iterations: 1,
  maxConcurrency: 1,
  delayBetweenRequestsMs: 0,
  failurePolicy: 'continueAll' as RunnerFailurePolicy,
  includeSessionRuntime: false,
  captureResponseSnippet: false,
  environmentIdOverride: null as string | null,
};

const initialExecutionState = {
  runId: null as string | null,
  status: 'idle' as RunnerUiStatus,
  progress: null as RunnerProgressDto | null,
  summary: null as RunnerSummaryDto | null,
  outcomes: [] as RunnerStepOutcomeDto[],
  outcomesTruncated: false,
  selectedOutcomeKey: null as string | null,
  statusFilter: 'all' as RunnerOutcomeStatusFilter,
  searchText: '',
  runError: null as string | null,
  isExporting: false,
};

export const useRunnerStore = create<RunnerState>((set, get) => ({
  ...initialDraftState,
  ...initialExecutionState,

  addRequestStep: (requestId) => {
    if (!requestId) {
      return;
    }
    set((state) => ({
      steps: [...state.steps, createStepDraft(requestId)],
    }));
  },

  addRequestSteps: (requestIds, replace = false) => {
    const valid = requestIds.filter((id) => Boolean(id));
    if (valid.length === 0) {
      return;
    }
    const created = valid.map(createStepDraft);
    set((state) => ({
      steps: replace ? created : [...state.steps, ...created],
    }));
  },

  removeStep: (draftId) => {
    set((state) => ({
      steps: state.steps.filter((s) => s.draftId !== draftId),
    }));
  },

  removeStepsByRequestId: (requestId) => {
    set((state) => {
      const next = state.steps.filter((s) => s.requestId !== requestId);
      return next.length === state.steps.length ? state : { steps: next };
    });
  },

  moveStep: (draftId, direction) => {
    set((state) => {
      const idx = state.steps.findIndex((s) => s.draftId === draftId);
      if (idx === -1) {
        return state;
      }
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= state.steps.length) {
        return state;
      }
      const next = [...state.steps];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return { steps: next };
    });
  },

  clearSteps: () => {
    set({ steps: [] });
  },

  setStepAssertions: (draftId, assertions) => {
    set((state) => ({
      steps: state.steps.map((s) => (s.draftId === draftId ? { ...s, assertions } : s)),
    }));
  },

  setStepExtractions: (draftId, extractions) => {
    set((state) => ({
      steps: state.steps.map((s) => (s.draftId === draftId ? { ...s, extractions } : s)),
    }));
  },

  setDataFilePath: (path) => {
    set((state) => ({
      dataFilePath: path,
      dataFilePreview: state.dataFilePath === path ? state.dataFilePreview : null,
      previewError: null,
    }));
  },

  pickDataFile: async () => {
    try {
      const result = await sendaClient.runner.pickDataFile({
        title: translate(useSettingsStore.getState().settings.language, 'runner.pickDataFileTitle'),
      });
      if (result.selectedPath) {
        set({ dataFilePath: result.selectedPath, previewError: null });
        await get().previewDataFile(result.selectedPath);
      }
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  previewDataFile: async (pathOverride) => {
    const filePath = (pathOverride ?? get().dataFilePath).trim();
    if (!filePath) {
      set({
        dataFilePreview: null,
        previewError: translate(
          useSettingsStore.getState().settings.language,
          'runner.enterDataFilePath',
        ),
      });
      return;
    }

    set({ isPreviewLoading: true, previewError: null });
    try {
      const preview = await sendaClient.runner.previewDataFile({ filePath, maxRows: 50 });
      set({
        dataFilePath: preview.filePath,
        dataFilePreview: preview,
        isPreviewLoading: false,
        previewError: null,
      });
    } catch (error) {
      const message = extractErrorMessage(error);
      set({ dataFilePreview: null, isPreviewLoading: false, previewError: message });
    }
  },

  clearDataFile: () => {
    set({ dataFilePath: '', dataFilePreview: null, previewError: null });
  },

  setIterations: (iterations) => {
    set({ iterations: Number.isFinite(iterations) ? iterations : 1 });
  },

  setMaxConcurrency: (maxConcurrency) => {
    set({ maxConcurrency: Number.isFinite(maxConcurrency) ? maxConcurrency : 1 });
  },

  setDelayBetweenRequestsMs: (delayMs) => {
    set({ delayBetweenRequestsMs: Number.isFinite(delayMs) ? delayMs : 0 });
  },

  setFailurePolicy: (failurePolicy) => {
    set({ failurePolicy });
  },

  setIncludeSessionRuntime: (includeSessionRuntime) => {
    set({ includeSessionRuntime });
  },

  setCaptureResponseSnippet: (captureResponseSnippet) => {
    set({ captureResponseSnippet });
  },

  setEnvironmentIdOverride: (environmentIdOverride) => {
    set({ environmentIdOverride });
  },

  startRun: async () => {
    const state = get();
    if (state.status === 'starting' || state.status === 'running') {
      return;
    }

    const validationError = validateRunnerConfig({
      steps: state.steps,
      dataFilePath: state.dataFilePath,
      iterations: state.iterations,
      maxConcurrency: state.maxConcurrency,
      delayBetweenRequestsMs: state.delayBetweenRequestsMs,
    });
    if (validationError) {
      set({ runError: validationError });
      useUiStore.getState().addToast('error', validationError);
      return;
    }

    pendingBatchesByRunId.clear();
    pendingCompletedByRunId.clear();

    set({
      runId: null,
      status: 'starting',
      progress: null,
      summary: null,
      outcomes: [],
      outcomesTruncated: false,
      selectedOutcomeKey: null,
      runError: null,
    });

    const trimmedDataFile = state.dataFilePath.trim();
    try {
      const result = await sendaClient.runner.start({
        steps: state.steps.map((s) => ({
          requestId: s.requestId,
          assertions: s.assertions,
          extractions: s.extractions,
        })),
        environmentId: state.environmentIdOverride,
        dataFilePath: trimmedDataFile || null,
        iterations: trimmedDataFile ? null : state.iterations,
        maxConcurrency: state.maxConcurrency,
        delayBetweenRequestsMs: state.delayBetweenRequestsMs,
        failurePolicy: state.failurePolicy,
        includeSessionRuntime: state.includeSessionRuntime,
        captureResponseSnippet: state.captureResponseSnippet,
      });

      const bufferedBatches = pendingBatchesByRunId.get(result.runId) ?? [];
      const bufferedCompleted = pendingCompletedByRunId.get(result.runId);
      pendingBatchesByRunId.clear();
      pendingCompletedByRunId.clear();

      set({
        runId: result.runId,
        status: 'running',
        progress: {
          completedSteps: 0,
          totalSteps: result.totalSteps,
          passedSteps: 0,
          failedSteps: 0,
          skippedSteps: 0,
          canceledSteps: 0,
          completedIterations: 0,
          totalIterations: result.totalIterations,
          elapsedMs: 0,
        },
      });

      for (const batch of bufferedBatches) {
        get().applyBatch(batch);
      }

      if (bufferedCompleted) {
        get().applyCompleted(bufferedCompleted);
      }
    } catch (error) {
      pendingBatchesByRunId.clear();
      pendingCompletedByRunId.clear();
      const message = extractErrorMessage(error);
      set({ status: 'failed', runError: message });
      useUiStore.getState().addToast('error', message);
    }
  },

  cancelRun: async () => {
    const runId = get().runId;
    if (!runId) {
      return;
    }

    try {
      await sendaClient.runner.cancel({ runId });
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  exportReport: async (format) => {
    const state = get();
    if (!state.runId || state.status === 'running' || state.status === 'starting') {
      return;
    }

    set({ isExporting: true });
    try {
      const result = await sendaClient.runner.exportReport({
        runId: state.runId,
        format,
      });
      set({ isExporting: false });
      if (result.exported) {
        useUiStore.getState().addToast(
          'success',
          translate(useSettingsStore.getState().settings.language, 'runner.toastExportedReport', {
            format: result.format.toUpperCase(),
          }),
        );
      }
    } catch (error) {
      set({ isExporting: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  applyBatch: (event) => {
    const state = get();
    if (state.status === 'starting' && state.runId === null) {
      const existing = pendingBatchesByRunId.get(event.runId) ?? [];
      existing.push(event);
      pendingBatchesByRunId.set(event.runId, existing);
      return;
    }

    if (state.runId !== event.runId) {
      return;
    }

    const merged = mergeBatchIntoOutcomes(state.outcomes, state.outcomesTruncated, event);
    set({
      outcomes: merged.outcomes,
      outcomesTruncated: merged.truncated,
      progress: event.progress,
    });
  },

  applyCompleted: (event) => {
    const state = get();
    if (state.status === 'starting' && state.runId === null) {
      pendingCompletedByRunId.set(event.runId, event);
      return;
    }

    if (state.runId !== event.runId) {
      return;
    }

    const nextStatus: RunnerUiStatus =
      event.status === 'canceled' ? 'canceled' : event.status === 'failed' ? 'failed' : 'completed';

    set({
      status: nextStatus,
      summary: event.summary,
      runError: event.error ?? null,
      progress: {
        completedSteps: event.summary.completedSteps,
        totalSteps: event.summary.totalSteps,
        passedSteps: event.summary.passedSteps,
        failedSteps: event.summary.failedSteps,
        skippedSteps: event.summary.skippedSteps,
        canceledSteps: event.summary.canceledSteps,
        completedIterations: event.summary.completedIterations,
        totalIterations: event.summary.totalIterations,
        elapsedMs: event.summary.totalDurationMs,
      },
    });

    const language = useSettingsStore.getState().settings.language;
    if (nextStatus === 'completed') {
      const kind = event.summary.failedSteps > 0 ? 'info' : 'success';
      useUiStore.getState().addToast(
        kind,
        translate(language, 'runner.toastRunFinished', {
          passed: event.summary.passedSteps,
          failed: event.summary.failedSteps,
        }),
      );
    } else if (nextStatus === 'canceled') {
      useUiStore.getState().addToast('info', translate(language, 'runner.toastRunCanceled'));
    } else {
      useUiStore
        .getState()
        .addToast('error', event.error ?? translate(language, 'runner.toastRunFailed'));
    }
  },

  selectOutcome: (selectedOutcomeKey) => {
    set({ selectedOutcomeKey });
  },

  setStatusFilter: (statusFilter) => {
    set({ statusFilter });
  },

  setSearchText: (searchText) => {
    set({ searchText });
  },

  resetAll: () => {
    pendingBatchesByRunId.clear();
    pendingCompletedByRunId.clear();
    set({
      ...initialDraftState,
      ...initialExecutionState,
    });
  },
}));

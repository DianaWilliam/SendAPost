import { create } from 'zustand';
import { translate } from '../i18n/translator';
import { sendaClient } from '../ipc/client';
import type {
  DataDistributionMode,
  LoadHistoryEntryDto,
  LoadProfileDto,
  LoadScenarioDto,
  LoadTestCompletedEventDto,
  LoadTestLiveSnapshotDto,
  LoadTestSummaryDto,
  LoadTestTickEventDto,
  LoadThresholdDto,
  LoadTimeSeriesPointDto,
  PersistedLoadScenarioDto,
  PreviewDataFileResultDto,
  RunnerAssertionRuleDto,
  RunnerExtractionRuleDto,
} from '../ipc/types';
import { extractErrorMessage } from '../utils/formatters';
import {
  computeProfileDurationSeconds,
  createDefaultProfile,
  validateLoadTestConfig,
} from '../utils/loadProfileHelpers';
import { useSettingsStore } from './settingsStore';
import { useUiStore } from './uiStore';

export type LoadTestUiStatus =
  'idle' | 'starting' | 'running' | 'completed' | 'canceled' | 'failed';

export interface LoadStepDraft {
  draftId: string;
  requestId: string;
  assertions: RunnerAssertionRuleDto[];
  extractions: RunnerExtractionRuleDto[];
}

let tickUnsubscribe: (() => void) | null = null;
let completedUnsubscribe: (() => void) | null = null;

// Fast runs can emit tick/completed before loadTest.start RPC resolves.
const pendingTicksByRunId = new Map<string, LoadTestTickEventDto[]>();
const pendingCompletedByRunId = new Map<string, LoadTestCompletedEventDto>();

export function attachLoadTestSubscriptions(): void {
  if (!tickUnsubscribe) {
    tickUnsubscribe = sendaClient.subscribeLoadTestTick((event) => {
      useLoadTestStore.getState().applyTick(event);
    });
  }

  if (!completedUnsubscribe) {
    completedUnsubscribe = sendaClient.subscribeLoadTestCompleted((event) => {
      useLoadTestStore.getState().applyCompleted(event);
    });
  }
}

export function resetLoadTestSubscriptionsForTests(): void {
  tickUnsubscribe?.();
  completedUnsubscribe?.();
  tickUnsubscribe = null;
  completedUnsubscribe = null;
  pendingTicksByRunId.clear();
  pendingCompletedByRunId.clear();
}

function createStepDraft(requestId: string): LoadStepDraft {
  return {
    draftId: `lstep-${crypto.randomUUID()}`,
    requestId,
    assertions: [],
    extractions: [],
  };
}

interface LoadTestState {
  // Scenario editor state
  scenarioId: string;
  relativePath: string | null;
  name: string;
  description: string;
  environmentIdOverride: string | null;
  profile: LoadProfileDto;
  steps: LoadStepDraft[];
  dataFilePath: string;
  dataFilePreview: PreviewDataFileResultDto | null;
  isPreviewLoading: boolean;
  previewError: string | null;
  dataDistribution: DataDistributionMode;
  thinkTimeMs: number;
  iterationDelayMs: number;
  cookiesPerVu: boolean;
  includeSessionRuntime: boolean;
  thresholds: LoadThresholdDto[];
  isDirty: boolean;
  isSavingScenario: boolean;

  // Execution & live telemetry state
  runId: string | null;
  status: LoadTestUiStatus;
  elapsedSeconds: number;
  totalDurationSeconds: number;
  activeVus: number;
  targetVus: number;
  timeSeries: LoadTimeSeriesPointDto[];
  liveSnapshot: LoadTestLiveSnapshotDto | null;
  summary: LoadTestSummaryDto | null;
  runError: string | null;
  isExporting: boolean;

  // History & Baseline comparison
  history: LoadHistoryEntryDto[];
  isLoadingHistory: boolean;
  baselineHistoryId: string | null;

  // Actions
  newScenario: () => void;
  loadScenario: (item: PersistedLoadScenarioDto) => void;
  setName: (name: string) => void;
  setDescription: (description: string) => void;
  setEnvironmentIdOverride: (envId: string | null) => void;
  setProfile: (patch: Partial<LoadProfileDto>) => void;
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
  setDataDistribution: (mode: DataDistributionMode) => void;
  setThinkTimeMs: (ms: number) => void;
  setIterationDelayMs: (ms: number) => void;
  setCookiesPerVu: (enabled: boolean) => void;
  setIncludeSessionRuntime: (enabled: boolean) => void;
  setThresholds: (thresholds: LoadThresholdDto[]) => void;

  saveScenario: () => Promise<boolean>;
  deleteScenario: (relativePath: string) => Promise<boolean>;
  startTest: () => Promise<void>;
  cancelTest: () => Promise<void>;
  exportReport: (format: 'json' | 'csv') => Promise<void>;
  applyTick: (event: LoadTestTickEventDto) => void;
  applyCompleted: (event: LoadTestCompletedEventDto) => void;

  loadHistory: () => Promise<void>;
  deleteHistoryEntry: (entryId: string) => Promise<void>;
  clearHistory: () => Promise<void>;
  setBaselineHistoryId: (entryId: string | null) => void;
  resetAll: () => void;
}

function buildScenarioDto(state: LoadTestState): LoadScenarioDto {
  const language = useSettingsStore.getState().settings.language;
  return {
    id: state.scenarioId,
    name: state.name.trim() || translate(language, 'load.untitledScenarioName'),
    description: state.description.trim() || null,
    environmentId: state.environmentIdOverride,
    profile: state.profile,
    steps: state.steps.map((s) => ({
      requestId: s.requestId,
      transportOverride: null,
      assertions: s.assertions,
      extractions: s.extractions,
    })),
    dataFilePath: state.dataFilePath.trim() || null,
    dataDistribution: state.dataDistribution,
    thinkTimeMs: state.thinkTimeMs,
    iterationDelayMs: state.iterationDelayMs,
    cookiesPerVu: state.cookiesPerVu,
    includeSessionRuntime: state.includeSessionRuntime,
    thresholds: state.thresholds,
  };
}

export const useLoadTestStore = create<LoadTestState>((set, get) => ({
  scenarioId: `load-${crypto.randomUUID()}`,
  relativePath: null,
  name: 'New Load Test',
  description: '',
  environmentIdOverride: null,
  profile: createDefaultProfile('fixedVus'),
  steps: [],
  dataFilePath: '',
  dataFilePreview: null,
  isPreviewLoading: false,
  previewError: null,
  dataDistribution: 'roundRobin',
  thinkTimeMs: 0,
  iterationDelayMs: 0,
  cookiesPerVu: false,
  includeSessionRuntime: false,
  thresholds: [],
  isDirty: false,
  isSavingScenario: false,

  runId: null,
  status: 'idle',
  elapsedSeconds: 0,
  totalDurationSeconds: 0,
  activeVus: 0,
  targetVus: 0,
  timeSeries: [],
  liveSnapshot: null,
  summary: null,
  runError: null,
  isExporting: false,

  history: [],
  isLoadingHistory: false,
  baselineHistoryId: null,

  newScenario: () => {
    set({
      scenarioId: `load-${crypto.randomUUID()}`,
      relativePath: null,
      name: 'New Load Test',
      description: '',
      environmentIdOverride: null,
      profile: createDefaultProfile('fixedVus'),
      steps: [],
      dataFilePath: '',
      dataFilePreview: null,
      previewError: null,
      dataDistribution: 'roundRobin',
      thinkTimeMs: 0,
      iterationDelayMs: 0,
      cookiesPerVu: false,
      includeSessionRuntime: false,
      thresholds: [],
      isDirty: false,
    });
  },

  loadScenario: (item) => {
    const s = item.scenario;
    set({
      scenarioId: s.id,
      relativePath: item.relativePath,
      name: s.name,
      description: s.description ?? '',
      environmentIdOverride: s.environmentId ?? null,
      profile: {
        ...createDefaultProfile(s.profile.kind),
        ...s.profile,
        stages: s.profile.stages.map((st) => ({ ...st })),
      },
      steps: s.steps.map((st) => ({
        draftId: `lstep-${crypto.randomUUID()}`,
        requestId: st.requestId,
        assertions: st.assertions.map((a) => ({ ...a })),
        extractions: st.extractions.map((e) => ({ ...e })),
      })),
      dataFilePath: s.dataFilePath ?? '',
      dataFilePreview: null,
      previewError: null,
      dataDistribution: s.dataDistribution ?? 'roundRobin',
      thinkTimeMs: s.thinkTimeMs ?? 0,
      iterationDelayMs: s.iterationDelayMs ?? 0,
      cookiesPerVu: Boolean(s.cookiesPerVu),
      includeSessionRuntime: Boolean(s.includeSessionRuntime),
      thresholds: s.thresholds.map((t) => ({ ...t })),
      isDirty: false,
    });
  },

  setName: (name) => set({ name, isDirty: true }),
  setDescription: (description) => set({ description, isDirty: true }),
  setEnvironmentIdOverride: (environmentIdOverride) =>
    set({ environmentIdOverride, isDirty: true }),
  setProfile: (patch) =>
    set((state) => ({
      profile: { ...state.profile, ...patch },
      isDirty: true,
    })),

  addRequestStep: (requestId) =>
    set((state) => ({
      steps: [...state.steps, createStepDraft(requestId)],
      isDirty: true,
    })),

  addRequestSteps: (requestIds, replace = false) => {
    if (requestIds.length === 0) {
      return;
    }
    set((state) => ({
      steps: replace
        ? requestIds.map(createStepDraft)
        : [...state.steps, ...requestIds.map(createStepDraft)],
      isDirty: true,
    }));
  },

  removeStep: (draftId) =>
    set((state) => ({
      steps: state.steps.filter((s) => s.draftId !== draftId),
      isDirty: true,
    })),

  removeStepsByRequestId: (requestId) =>
    set((state) => {
      const next = state.steps.filter((s) => s.requestId !== requestId);
      if (next.length === state.steps.length) {
        return state;
      }
      return { steps: next, isDirty: true };
    }),

  moveStep: (draftId, direction) =>
    set((state) => {
      const idx = state.steps.findIndex((s) => s.draftId === draftId);
      if (idx < 0) {
        return state;
      }
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= state.steps.length) {
        return state;
      }
      const next = [...state.steps];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      return { steps: next, isDirty: true };
    }),

  clearSteps: () => set({ steps: [], isDirty: true }),

  setStepAssertions: (draftId, assertions) =>
    set((state) => ({
      steps: state.steps.map((s) => (s.draftId === draftId ? { ...s, assertions } : s)),
      isDirty: true,
    })),

  setStepExtractions: (draftId, extractions) =>
    set((state) => ({
      steps: state.steps.map((s) => (s.draftId === draftId ? { ...s, extractions } : s)),
      isDirty: true,
    })),

  setDataFilePath: (dataFilePath) =>
    set({ dataFilePath, dataFilePreview: null, previewError: null, isDirty: true }),

  pickDataFile: async () => {
    try {
      const result = await sendaClient.runner.pickDataFile({
        title: translate(useSettingsStore.getState().settings.language, 'load.pickDataFileTitle'),
      });
      if (result.selectedPath) {
        set({ dataFilePath: result.selectedPath, previewError: null, isDirty: true });
        await get().previewDataFile(result.selectedPath);
      }
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  previewDataFile: async (pathOverride) => {
    const filePath = (pathOverride ?? get().dataFilePath).trim();
    if (!filePath) {
      return;
    }
    set({ isPreviewLoading: true, previewError: null });
    try {
      const preview = await sendaClient.runner.previewDataFile({ filePath, maxRows: 10 });
      set({ dataFilePreview: preview, isPreviewLoading: false });
    } catch (error) {
      set({
        dataFilePreview: null,
        isPreviewLoading: false,
        previewError: extractErrorMessage(error),
      });
    }
  },

  clearDataFile: () =>
    set({ dataFilePath: '', dataFilePreview: null, previewError: null, isDirty: true }),

  setDataDistribution: (dataDistribution) => set({ dataDistribution, isDirty: true }),
  setThinkTimeMs: (thinkTimeMs) => set({ thinkTimeMs, isDirty: true }),
  setIterationDelayMs: (iterationDelayMs) => set({ iterationDelayMs, isDirty: true }),
  setCookiesPerVu: (cookiesPerVu) => set({ cookiesPerVu, isDirty: true }),
  setIncludeSessionRuntime: (includeSessionRuntime) =>
    set({ includeSessionRuntime, isDirty: true }),
  setThresholds: (thresholds) => set({ thresholds, isDirty: true }),

  saveScenario: async () => {
    const state = get();
    const scenario = buildScenarioDto(state);
    set({ isSavingScenario: true });
    try {
      const result = await sendaClient.loadTest.saveScenario({
        scenario,
        existingRelativePath: state.relativePath,
      });
      set({
        relativePath: result.relativePath,
        scenarioId: result.scenario.id,
        name: result.scenario.name,
        isDirty: false,
        isSavingScenario: false,
      });
      useUiStore.getState().addToast(
        'success',
        translate(useSettingsStore.getState().settings.language, 'load.toastSavedScenario', {
          name: result.scenario.name,
        }),
      );
      return true;
    } catch (error) {
      set({ isSavingScenario: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      return false;
    }
  },

  deleteScenario: async (relativePath) => {
    try {
      await sendaClient.loadTest.deleteScenario({ relativePath });
      if (get().relativePath === relativePath) {
        get().newScenario();
      }
      useUiStore
        .getState()
        .addToast(
          'success',
          translate(useSettingsStore.getState().settings.language, 'load.toastDeletedScenario'),
        );
      return true;
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
      return false;
    }
  },

  startTest: async () => {
    const state = get();
    if (state.status === 'starting' || state.status === 'running') {
      return;
    }

    const validation = validateLoadTestConfig(
      state.steps.length,
      state.profile,
      state.thinkTimeMs,
      state.iterationDelayMs,
    );
    if (validation.errors.length > 0) {
      set({ runError: validation.errors[0] });
      useUiStore.getState().addToast('error', validation.errors[0]);
      return;
    }

    attachLoadTestSubscriptions();

    set({
      runId: null,
      status: 'starting',
      elapsedSeconds: 0,
      totalDurationSeconds: computeProfileDurationSeconds(state.profile),
      activeVus: 0,
      targetVus: 0,
      timeSeries: [],
      liveSnapshot: null,
      summary: null,
      runError: null,
    });

    try {
      const started = await sendaClient.loadTest.start({
        scenarioId: state.scenarioId,
        scenarioName:
          state.name.trim() ||
          translate(useSettingsStore.getState().settings.language, 'load.adhocScenarioName'),
        environmentId: state.environmentIdOverride,
        profile: state.profile,
        steps: state.steps.map((s) => ({
          requestId: s.requestId,
          transportOverride: null,
          assertions: s.assertions,
          extractions: s.extractions,
        })),
        dataFilePath: state.dataFilePath.trim() || null,
        dataDistribution: state.dataDistribution,
        thinkTimeMs: state.thinkTimeMs,
        iterationDelayMs: state.iterationDelayMs,
        cookiesPerVu: state.cookiesPerVu,
        includeSessionRuntime: state.includeSessionRuntime,
        thresholds: state.thresholds,
      });

      set({
        runId: started.runId,
        status: 'running',
        totalDurationSeconds: started.totalDurationSeconds,
      });

      const bufferedTicks = pendingTicksByRunId.get(started.runId);
      if (bufferedTicks) {
        pendingTicksByRunId.delete(started.runId);
        for (const tick of bufferedTicks) {
          get().applyTick(tick);
        }
      }

      const bufferedCompleted = pendingCompletedByRunId.get(started.runId);
      if (bufferedCompleted) {
        pendingCompletedByRunId.delete(started.runId);
        get().applyCompleted(bufferedCompleted);
      }
    } catch (error) {
      const message = extractErrorMessage(error);
      set({ status: 'failed', runError: message });
      useUiStore.getState().addToast('error', message);
    }
  },

  cancelTest: async () => {
    const runId = get().runId;
    if (!runId) {
      return;
    }
    try {
      await sendaClient.loadTest.cancel({ runId });
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  exportReport: async (format) => {
    const runId = get().runId;
    if (!runId) {
      return;
    }
    set({ isExporting: true });
    try {
      const result = await sendaClient.loadTest.exportReport({ runId, format });
      set({ isExporting: false });
      if (result.exported && result.outputPath) {
        useUiStore.getState().addToast(
          'success',
          translate(useSettingsStore.getState().settings.language, 'runner.toastExportedReport', {
            format: format.toUpperCase(),
          }),
        );
      }
    } catch (error) {
      set({ isExporting: false });
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  applyTick: (event) => {
    const currentRunId = get().runId;
    if (!currentRunId) {
      const queue = pendingTicksByRunId.get(event.runId) ?? [];
      queue.push(event);
      pendingTicksByRunId.set(event.runId, queue);
      return;
    }

    if (event.runId !== currentRunId) {
      return;
    }

    set((state) => ({
      elapsedSeconds: event.elapsedSeconds,
      totalDurationSeconds: event.totalDurationSeconds,
      activeVus: event.activeVus,
      targetVus: event.targetVus,
      timeSeries: [...state.timeSeries, event.latestPoint],
      liveSnapshot: event.liveSnapshot,
    }));
  },

  applyCompleted: (event) => {
    const currentRunId = get().runId;
    if (!currentRunId) {
      pendingCompletedByRunId.set(event.runId, event);
      return;
    }

    if (event.runId !== currentRunId) {
      return;
    }

    const nextStatus: LoadTestUiStatus =
      event.status === 'canceled' ? 'canceled' : event.status === 'failed' ? 'failed' : 'completed';

    set((state) => ({
      status: nextStatus,
      activeVus: 0,
      summary: event.summary,
      timeSeries: event.summary.timeSeries.length > 0 ? event.summary.timeSeries : state.timeSeries,
      runError: event.errorMessage ?? null,
      history: event.historyEntry
        ? [
            event.historyEntry,
            ...state.history.filter((h) => h.id !== event.historyEntry!.id),
          ].slice(0, 50)
        : state.history,
    }));
  },

  loadHistory: async () => {
    set({ isLoadingHistory: true });
    try {
      const result = await sendaClient.loadTest.getHistory();
      set({ history: result.entries, isLoadingHistory: false });
    } catch {
      set({ isLoadingHistory: false });
    }
  },

  deleteHistoryEntry: async (entryId) => {
    try {
      await sendaClient.loadTest.deleteHistoryEntry({ entryId });
      set((state) => ({
        history: state.history.filter((h) => h.id !== entryId),
        baselineHistoryId: state.baselineHistoryId === entryId ? null : state.baselineHistoryId,
      }));
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  clearHistory: async () => {
    try {
      await sendaClient.loadTest.clearHistory();
      set({ history: [], baselineHistoryId: null });
      useUiStore
        .getState()
        .addToast(
          'success',
          translate(useSettingsStore.getState().settings.language, 'load.toastClearedHistory'),
        );
    } catch (error) {
      useUiStore.getState().addToast('error', extractErrorMessage(error));
    }
  },

  setBaselineHistoryId: (baselineHistoryId) => set({ baselineHistoryId }),

  resetAll: () => {
    pendingTicksByRunId.clear();
    pendingCompletedByRunId.clear();
    set({
      scenarioId: `load-${crypto.randomUUID()}`,
      relativePath: null,
      name: 'New Load Test',
      description: '',
      environmentIdOverride: null,
      profile: createDefaultProfile('fixedVus'),
      steps: [],
      dataFilePath: '',
      dataFilePreview: null,
      isPreviewLoading: false,
      previewError: null,
      dataDistribution: 'roundRobin',
      thinkTimeMs: 0,
      iterationDelayMs: 0,
      cookiesPerVu: false,
      includeSessionRuntime: false,
      thresholds: [],
      isDirty: false,
      isSavingScenario: false,
      runId: null,
      status: 'idle',
      elapsedSeconds: 0,
      totalDurationSeconds: 0,
      activeVus: 0,
      targetVus: 0,
      timeSeries: [],
      liveSnapshot: null,
      summary: null,
      runError: null,
      isExporting: false,
      history: [],
      isLoadingHistory: false,
      baselineHistoryId: null,
    });
  },
}));

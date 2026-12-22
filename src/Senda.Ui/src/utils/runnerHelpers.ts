import type {
  RunnerAssertionKind,
  RunnerAssertionRuleDto,
  RunnerExtractionRuleDto,
  RunnerStepOutcomeDto,
  RunnerStepStatus,
} from '../ipc/types';

export interface RunnerStepDraft {
  draftId: string;
  requestId: string;
  assertions: RunnerAssertionRuleDto[];
  extractions: RunnerExtractionRuleDto[];
}

export type RunnerOutcomeStatusFilter = 'all' | RunnerStepStatus;

export interface AssertionKindOption {
  value: RunnerAssertionKind;
  label: string;
  needsTarget: boolean;
  targetPlaceholder?: string;
  needsExpectedValue: boolean;
  expectedPlaceholder?: string;
  needsExpectedInt: boolean;
  needsRange: boolean;
  needsDuration: boolean;
  supportsIgnoreCase: boolean;
}

export const ASSERTION_KIND_OPTIONS: AssertionKindOption[] = [
  {
    value: 'statusCodeEquals',
    label: 'Status ==',
    needsTarget: false,
    needsExpectedValue: false,
    needsExpectedInt: true,
    needsRange: false,
    needsDuration: false,
    supportsIgnoreCase: false,
  },
  {
    value: 'statusCodeRange',
    label: 'Status Range',
    needsTarget: false,
    needsExpectedValue: false,
    needsExpectedInt: false,
    needsRange: true,
    needsDuration: false,
    supportsIgnoreCase: false,
  },
  {
    value: 'maxDurationMs',
    label: 'Max Duration (ms)',
    needsTarget: false,
    needsExpectedValue: false,
    needsExpectedInt: false,
    needsRange: false,
    needsDuration: true,
    supportsIgnoreCase: false,
  },
  {
    value: 'headerExists',
    label: 'Header Exists',
    needsTarget: true,
    targetPlaceholder: 'X-Request-Id',
    needsExpectedValue: false,
    needsExpectedInt: false,
    needsRange: false,
    needsDuration: false,
    supportsIgnoreCase: false,
  },
  {
    value: 'headerEquals',
    label: 'Header ==',
    needsTarget: true,
    targetPlaceholder: 'Content-Type',
    needsExpectedValue: true,
    expectedPlaceholder: 'application/json',
    needsExpectedInt: false,
    needsRange: false,
    needsDuration: false,
    supportsIgnoreCase: true,
  },
  {
    value: 'bodyContains',
    label: 'Body Contains',
    needsTarget: false,
    needsExpectedValue: true,
    expectedPlaceholder: 'substring',
    needsExpectedInt: false,
    needsRange: false,
    needsDuration: false,
    supportsIgnoreCase: true,
  },
  {
    value: 'jsonPathExists',
    label: 'JSONPath Exists',
    needsTarget: true,
    targetPlaceholder: '$.data.id',
    needsExpectedValue: false,
    needsExpectedInt: false,
    needsRange: false,
    needsDuration: false,
    supportsIgnoreCase: false,
  },
  {
    value: 'jsonPathEquals',
    label: 'JSONPath ==',
    needsTarget: true,
    targetPlaceholder: '$.status',
    needsExpectedValue: true,
    expectedPlaceholder: 'ok',
    needsExpectedInt: false,
    needsRange: false,
    needsDuration: false,
    supportsIgnoreCase: true,
  },
  {
    value: 'jsonPathContains',
    label: 'JSONPath Contains',
    needsTarget: true,
    targetPlaceholder: '$.message',
    needsExpectedValue: true,
    expectedPlaceholder: 'created',
    needsExpectedInt: false,
    needsRange: false,
    needsDuration: false,
    supportsIgnoreCase: true,
  },
];

export function getAssertionKindOption(kind: string): AssertionKindOption {
  return ASSERTION_KIND_OPTIONS.find((opt) => opt.value === kind) ?? ASSERTION_KIND_OPTIONS[0];
}

export function createDefaultAssertion(
  kind: RunnerAssertionKind = 'statusCodeEquals',
): RunnerAssertionRuleDto {
  switch (kind) {
    case 'statusCodeEquals':
      return { kind, expectedInt: 200 };
    case 'statusCodeRange':
      return { kind, minInt: 200, maxInt: 299 };
    case 'maxDurationMs':
      return { kind, maxDurationMs: 1000 };
    case 'headerExists':
      return { kind, target: 'Content-Type' };
    case 'headerEquals':
      return { kind, target: 'Content-Type', expectedValue: 'application/json', ignoreCase: true };
    case 'bodyContains':
      return { kind, expectedValue: '', ignoreCase: false };
    case 'jsonPathExists':
      return { kind, target: '$.id' };
    case 'jsonPathEquals':
      return { kind, target: '$.ok', expectedValue: 'true', ignoreCase: false };
    case 'jsonPathContains':
      return { kind, target: '$.message', expectedValue: '', ignoreCase: true };
  }
}

export function createDefaultExtraction(): RunnerExtractionRuleDto {
  return {
    jsonPath: '$.token',
    variableKey: 'token',
    isSecret: false,
    failIfMissing: false,
  };
}

export function validateRunnerConfig(params: {
  steps: RunnerStepDraft[];
  dataFilePath: string;
  iterations: number;
  maxConcurrency: number;
  delayBetweenRequestsMs: number;
}): string | null {
  if (params.steps.length === 0) {
    return 'Add at least one request step before running.';
  }

  if (
    !Number.isInteger(params.maxConcurrency) ||
    params.maxConcurrency < 1 ||
    params.maxConcurrency > 32
  ) {
    return 'Concurrency must be an integer between 1 and 32.';
  }

  if (
    !Number.isInteger(params.delayBetweenRequestsMs) ||
    params.delayBetweenRequestsMs < 0 ||
    params.delayBetweenRequestsMs > 60_000
  ) {
    return 'Delay must be between 0 and 60000 ms.';
  }

  const hasDataFile = Boolean(params.dataFilePath.trim());
  if (
    !hasDataFile &&
    (!Number.isInteger(params.iterations) || params.iterations < 1 || params.iterations > 10_000)
  ) {
    return 'Iterations must be an integer between 1 and 10000.';
  }

  for (let i = 0; i < params.steps.length; i++) {
    const step = params.steps[i];
    for (let j = 0; j < step.assertions.length; j++) {
      const a = step.assertions[j];
      const opt = getAssertionKindOption(a.kind);
      if (opt.needsTarget && !a.target?.trim()) {
        return `Step #${i + 1}, assertion #${j + 1}: target is required.`;
      }
      if (
        opt.needsExpectedInt &&
        (a.expectedInt === null || a.expectedInt === undefined || Number.isNaN(a.expectedInt))
      ) {
        return `Step #${i + 1}, assertion #${j + 1}: expected status code is required.`;
      }
      if (
        opt.needsDuration &&
        (a.maxDurationMs === null || a.maxDurationMs === undefined || a.maxDurationMs < 0)
      ) {
        return `Step #${i + 1}, assertion #${j + 1}: max duration must be >= 0 ms.`;
      }
      if (opt.needsRange && (a.minInt ?? 200) > (a.maxInt ?? 299)) {
        return `Step #${i + 1}, assertion #${j + 1}: status range min cannot exceed max.`;
      }
    }

    for (let j = 0; j < step.extractions.length; j++) {
      const e = step.extractions[j];
      if (!e.jsonPath.trim() || !e.variableKey.trim()) {
        return `Step #${i + 1}, extraction #${j + 1}: both JSONPath and variable key are required.`;
      }
    }
  }

  return null;
}

export function getOutcomeKey(
  outcome: Pick<RunnerStepOutcomeDto, 'iterationIndex' | 'stepIndex'>,
): string {
  return `${outcome.iterationIndex}:${outcome.stepIndex}`;
}

export function filterRunnerOutcomes(
  outcomes: RunnerStepOutcomeDto[],
  statusFilter: RunnerOutcomeStatusFilter,
  searchText: string,
): RunnerStepOutcomeDto[] {
  const query = searchText.trim().toLowerCase();
  if (statusFilter === 'all' && !query) {
    return outcomes;
  }

  return outcomes.filter((outcome) => {
    if (statusFilter !== 'all' && outcome.status !== statusFilter) {
      return false;
    }

    if (!query) {
      return true;
    }

    const iterToken = `#${outcome.iterationIndex + 1}`;
    const pairToken = `#${outcome.iterationIndex + 1}.${outcome.stepIndex + 1}`;
    return (
      outcome.requestName.toLowerCase().includes(query) ||
      outcome.method.toLowerCase().includes(query) ||
      (outcome.resolvedUrl?.toLowerCase().includes(query) ?? false) ||
      (outcome.errorMessage?.toLowerCase().includes(query) ?? false) ||
      iterToken === query ||
      pairToken.includes(query) ||
      String(outcome.statusCode ?? '').includes(query)
    );
  });
}

export function getStepStatusBadgeClasses(status: string): string {
  switch (status) {
    case 'passed':
      return 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300';
    case 'failed':
      return 'border-rose-500/30 bg-rose-500/15 text-rose-300';
    case 'skipped':
      return 'border-amber-500/30 bg-amber-500/15 text-amber-300';
    case 'canceled':
      return 'border-slate-500/30 bg-slate-500/20 text-slate-300';
    default:
      return 'border-slate-700 bg-slate-800 text-slate-300';
  }
}

export function getRunStatusBadgeClasses(status: string): string {
  switch (status) {
    case 'running':
    case 'starting':
      return 'border-blue-500/40 bg-blue-500/15 text-blue-300';
    case 'completed':
      return 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300';
    case 'canceled':
      return 'border-amber-500/30 bg-amber-500/15 text-amber-300';
    case 'failed':
      return 'border-rose-500/30 bg-rose-500/15 text-rose-300';
    default:
      return 'border-slate-700 bg-slate-800 text-slate-400';
  }
}

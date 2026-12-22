import { describe, expect, it } from 'vitest';
import type { RunnerStepOutcomeDto } from '../ipc/types';
import {
  ASSERTION_KIND_OPTIONS,
  createDefaultAssertion,
  filterRunnerOutcomes,
  validateRunnerConfig,
  type RunnerStepDraft,
} from './runnerHelpers';

function makeOutcome(overrides: Partial<RunnerStepOutcomeDto>): RunnerStepOutcomeDto {
  return {
    iterationIndex: 0,
    stepIndex: 0,
    requestId: 'req-1',
    requestName: 'List Users',
    method: 'GET',
    resolvedUrl: 'https://api.senda.dev/users',
    status: 'passed',
    statusCode: 200,
    reasonPhrase: 'OK',
    startedAtUtc: '2026-12-20T00:00:00Z',
    timeToFirstByteMs: 10,
    totalDurationMs: 25,
    bodySizeBytes: 120,
    headersSizeBytes: 40,
    assertions: [],
    extractions: [],
    unresolvedVariables: [],
    ...overrides,
  };
}

describe('runnerHelpers', () => {
  it('provides defaults for all 9 assertion kinds', () => {
    expect(ASSERTION_KIND_OPTIONS).toHaveLength(9);
    for (const opt of ASSERTION_KIND_OPTIONS) {
      const rule = createDefaultAssertion(opt.value);
      expect(rule.kind).toBe(opt.value);
    }
  });

  it('validates runner configuration rules', () => {
    const validStep: RunnerStepDraft = {
      draftId: 's1',
      requestId: 'req-1',
      assertions: [{ kind: 'statusCodeEquals', expectedInt: 200 }],
      extractions: [{ jsonPath: '$.token', variableKey: 'token' }],
    };

    expect(
      validateRunnerConfig({
        steps: [],
        dataFilePath: '',
        iterations: 1,
        maxConcurrency: 1,
        delayBetweenRequestsMs: 0,
      }),
    ).toContain('at least one request step');

    expect(
      validateRunnerConfig({
        steps: [validStep],
        dataFilePath: '',
        iterations: 1,
        maxConcurrency: 40,
        delayBetweenRequestsMs: 0,
      }),
    ).toContain('Concurrency');

    expect(
      validateRunnerConfig({
        steps: [validStep],
        dataFilePath: '',
        iterations: 0,
        maxConcurrency: 1,
        delayBetweenRequestsMs: 0,
      }),
    ).toContain('Iterations');

    // Iterations ignored/disabled when data file is present.
    expect(
      validateRunnerConfig({
        steps: [validStep],
        dataFilePath: '/tmp/users.json',
        iterations: 1,
        maxConcurrency: 2,
        delayBetweenRequestsMs: 50,
      }),
    ).toBeNull();

    expect(
      validateRunnerConfig({
        steps: [
          {
            ...validStep,
            extractions: [{ jsonPath: '', variableKey: 'tok' }],
          },
        ],
        dataFilePath: '',
        iterations: 1,
        maxConcurrency: 1,
        delayBetweenRequestsMs: 0,
      }),
    ).toContain('JSONPath and variable key');
  });

  it('filters outcomes by status, text, and iteration token', () => {
    const outcomes = [
      makeOutcome({
        iterationIndex: 0,
        stepIndex: 0,
        requestName: 'Login',
        status: 'passed',
        statusCode: 200,
      }),
      makeOutcome({
        iterationIndex: 1,
        stepIndex: 1,
        requestName: 'Create Order',
        status: 'failed',
        statusCode: 500,
        errorMessage: 'boom',
      }),
      makeOutcome({
        iterationIndex: 1,
        stepIndex: 2,
        requestName: 'Cleanup',
        status: 'skipped',
        statusCode: null,
      }),
    ];

    expect(filterRunnerOutcomes(outcomes, 'all', '')).toHaveLength(3);
    expect(filterRunnerOutcomes(outcomes, 'failed', '')).toHaveLength(1);
    expect(filterRunnerOutcomes(outcomes, 'all', 'boom')).toHaveLength(1);
    expect(filterRunnerOutcomes(outcomes, 'all', '#2')).toHaveLength(2);
    expect(filterRunnerOutcomes(outcomes, 'all', '#2.2')).toHaveLength(1);
  });
});

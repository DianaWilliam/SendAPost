import { describe, expect, it } from 'vitest';
import {
  buildProfilePreviewPoints,
  computeBaselineDelta,
  computeProfileDurationSeconds,
  createDefaultProfile,
  validateLoadTestConfig,
} from './loadProfileHelpers';

describe('loadProfileHelpers', () => {
  it('computes preview points and duration for all 4 profiles', () => {
    const fixed = createDefaultProfile('fixedVus');
    expect(computeProfileDurationSeconds(fixed)).toBe(30);
    expect(buildProfilePreviewPoints(fixed).points).toEqual([
      { sec: 0, value: 10 },
      { sec: 30, value: 10 },
    ]);

    const ramp = {
      ...createDefaultProfile('rampUp'),
      startVus: 2,
      vus: 20,
      rampUpSeconds: 10,
      holdSeconds: 15,
    };
    expect(computeProfileDurationSeconds(ramp)).toBe(25);
    expect(buildProfilePreviewPoints(ramp).maxValue).toBe(20);

    const stages = {
      ...createDefaultProfile('stages'),
      stages: [
        { durationSeconds: 5, targetVus: 10 },
        { durationSeconds: 10, targetVus: 30 },
        { durationSeconds: 5, targetVus: 0 },
      ],
    };
    expect(computeProfileDurationSeconds(stages)).toBe(20);
    expect(buildProfilePreviewPoints(stages).maxValue).toBe(30);

    const rps = { ...createDefaultProfile('targetRps'), targetRps: 50, durationSeconds: 12 };
    expect(computeProfileDurationSeconds(rps)).toBe(12);
    expect(buildProfilePreviewPoints(rps).unit).toBe('RPS');
  });

  it('validates limits and emits high load warnings', () => {
    const empty = validateLoadTestConfig(0, createDefaultProfile('fixedVus'), 0, 0);
    expect(empty.errors.length).toBeGreaterThan(0);

    const highVus = { ...createDefaultProfile('fixedVus'), vus: 150, durationSeconds: 10 };
    const highResult = validateLoadTestConfig(1, highVus, 0, 0);
    expect(highResult.errors).toEqual([]);
    expect(highResult.warnings.length).toBeGreaterThan(0);

    const overLimit = { ...createDefaultProfile('fixedVus'), vus: 501, durationSeconds: 10 };
    expect(validateLoadTestConfig(1, overLimit, 0, 0).errors.length).toBeGreaterThan(0);
  });

  it('computes baseline deltas with correct sentiment', () => {
    const latencyImproved = computeBaselineDelta(80, 100, true, 'ms');
    expect(latencyImproved.sentiment).toBe('better');
    expect(latencyImproved.diff).toBe(-20);

    const rpsImproved = computeBaselineDelta(120, 100, false, 'req/s');
    expect(rpsImproved.sentiment).toBe('better');

    const errorWorsened = computeBaselineDelta(2.5, 0.5, true, '%');
    expect(errorWorsened.sentiment).toBe('worse');
  });
});

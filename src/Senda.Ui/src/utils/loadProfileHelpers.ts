import type {
  LoadProfileDto,
  LoadProfileKind,
  LoadStageDto,
  LoadThresholdMetric,
  LoadThresholdOperator,
} from '../ipc/types';

export const LOAD_LIMITS = {
  minVus: 1,
  maxVus: 500,
  highLoadWarningVus: 100,
  minDurationSeconds: 1,
  maxDurationSeconds: 3600,
  minTargetRps: 1,
  maxTargetRps: 5000,
  highLoadWarningRps: 1000,
  maxStages: 20,
  maxThinkTimeMs: 60_000,
} as const;

export interface LoadStagePreset {
  id: string;
  label: string;
  description: string;
  stages: LoadStageDto[];
}

export const LOAD_STAGE_PRESETS: LoadStagePreset[] = [
  {
    id: 'smoke',
    label: 'Smoke',
    description: '5 VUs / 15s',
    stages: [
      { durationSeconds: 5, targetVus: 5 },
      { durationSeconds: 5, targetVus: 5 },
      { durationSeconds: 5, targetVus: 0 },
    ],
  },
  {
    id: 'ramp-hold',
    label: 'Ramp & Hold',
    description: '50 VUs / 60s',
    stages: [
      { durationSeconds: 15, targetVus: 50 },
      { durationSeconds: 30, targetVus: 50 },
      { durationSeconds: 15, targetVus: 0 },
    ],
  },
  {
    id: 'spike',
    label: 'Spike',
    description: 'Burst to 100 VUs',
    stages: [
      { durationSeconds: 10, targetVus: 10 },
      { durationSeconds: 5, targetVus: 100 },
      { durationSeconds: 15, targetVus: 100 },
      { durationSeconds: 5, targetVus: 10 },
      { durationSeconds: 5, targetVus: 0 },
    ],
  },
  {
    id: 'staircase',
    label: 'Stress Staircase',
    description: '10 → 30 → 60 VUs',
    stages: [
      { durationSeconds: 10, targetVus: 10 },
      { durationSeconds: 10, targetVus: 30 },
      { durationSeconds: 10, targetVus: 60 },
      { durationSeconds: 10, targetVus: 60 },
      { durationSeconds: 10, targetVus: 0 },
    ],
  },
];

export const THRESHOLD_METRIC_OPTIONS: Array<{
  value: LoadThresholdMetric;
  label: string;
  unit: string;
  defaultOperator: LoadThresholdOperator;
  defaultValue: number;
  lowerIsBetter: boolean;
}> = [
  {
    value: 'latencyP50Ms',
    label: 'Latency p50',
    unit: 'ms',
    defaultOperator: 'lessThan',
    defaultValue: 200,
    lowerIsBetter: true,
  },
  {
    value: 'latencyP90Ms',
    label: 'Latency p90',
    unit: 'ms',
    defaultOperator: 'lessThan',
    defaultValue: 400,
    lowerIsBetter: true,
  },
  {
    value: 'latencyP95Ms',
    label: 'Latency p95',
    unit: 'ms',
    defaultOperator: 'lessThan',
    defaultValue: 500,
    lowerIsBetter: true,
  },
  {
    value: 'latencyP99Ms',
    label: 'Latency p99',
    unit: 'ms',
    defaultOperator: 'lessThan',
    defaultValue: 1000,
    lowerIsBetter: true,
  },
  {
    value: 'latencyAvgMs',
    label: 'Latency avg',
    unit: 'ms',
    defaultOperator: 'lessThan',
    defaultValue: 250,
    lowerIsBetter: true,
  },
  {
    value: 'latencyMaxMs',
    label: 'Latency max',
    unit: 'ms',
    defaultOperator: 'lessThan',
    defaultValue: 2000,
    lowerIsBetter: true,
  },
  {
    value: 'errorRatePct',
    label: 'Error rate',
    unit: '%',
    defaultOperator: 'lessThan',
    defaultValue: 1,
    lowerIsBetter: true,
  },
  {
    value: 'rpsAvg',
    label: 'Avg RPS',
    unit: 'req/s',
    defaultOperator: 'greaterThanOrEqual',
    defaultValue: 10,
    lowerIsBetter: false,
  },
  {
    value: 'checksPassRatePct',
    label: 'Checks pass rate',
    unit: '%',
    defaultOperator: 'greaterThanOrEqual',
    defaultValue: 99,
    lowerIsBetter: false,
  },
];

export const THRESHOLD_OPERATOR_OPTIONS: Array<{ value: LoadThresholdOperator; symbol: string }> = [
  { value: 'lessThan', symbol: '<' },
  { value: 'lessThanOrEqual', symbol: '<=' },
  { value: 'greaterThan', symbol: '>' },
  { value: 'greaterThanOrEqual', symbol: '>=' },
];

export function createDefaultProfile(kind: LoadProfileKind = 'fixedVus'): LoadProfileDto {
  return {
    kind,
    vus: 10,
    startVus: 1,
    durationSeconds: 30,
    rampUpSeconds: 10,
    holdSeconds: 20,
    stages: LOAD_STAGE_PRESETS[0].stages.map((s) => ({ ...s })),
    targetRps: 20,
    maxVusLimit: 100,
  };
}

export function computeProfileDurationSeconds(profile: LoadProfileDto): number {
  switch (profile.kind) {
    case 'fixedVus':
      return Math.max(0, profile.durationSeconds);
    case 'rampUp':
      return Math.max(0, profile.rampUpSeconds) + Math.max(0, profile.holdSeconds);
    case 'stages':
      return profile.stages.reduce((acc, s) => acc + Math.max(0, s.durationSeconds), 0);
    case 'targetRps':
      return Math.max(0, profile.durationSeconds);
  }
}

export function computeProfilePeakVus(profile: LoadProfileDto): number {
  switch (profile.kind) {
    case 'fixedVus':
      return Math.max(0, profile.vus);
    case 'rampUp':
      return Math.max(0, profile.startVus, profile.vus);
    case 'stages':
      return profile.stages.reduce((max, s) => Math.max(max, s.targetVus), 0);
    case 'targetRps':
      return Math.max(0, profile.maxVusLimit);
  }
}

export interface ProfilePreviewPoint {
  sec: number;
  value: number;
}

export function buildProfilePreviewPoints(profile: LoadProfileDto): {
  points: ProfilePreviewPoint[];
  unit: 'VUs' | 'RPS';
  maxValue: number;
  totalSeconds: number;
} {
  if (profile.kind === 'fixedVus') {
    const dur = Math.max(1, profile.durationSeconds);
    const val = Math.max(1, profile.vus);
    return {
      points: [
        { sec: 0, value: val },
        { sec: dur, value: val },
      ],
      unit: 'VUs',
      maxValue: val,
      totalSeconds: dur,
    };
  }

  if (profile.kind === 'rampUp') {
    const start = Math.max(1, profile.startVus);
    const target = Math.max(1, profile.vus);
    const ramp = Math.max(0, profile.rampUpSeconds);
    const hold = Math.max(0, profile.holdSeconds);
    const total = Math.max(1, ramp + hold);
    const points: ProfilePreviewPoint[] = [{ sec: 0, value: start }];
    if (ramp > 0) {
      points.push({ sec: ramp, value: target });
    } else {
      points[0] = { sec: 0, value: target };
    }
    if (hold > 0) {
      points.push({ sec: total, value: target });
    }
    return {
      points,
      unit: 'VUs',
      maxValue: Math.max(start, target),
      totalSeconds: total,
    };
  }

  if (profile.kind === 'stages') {
    const points: ProfilePreviewPoint[] = [{ sec: 0, value: 0 }];
    let cursor = 0;
    let maxVal = 1;
    for (const stage of profile.stages) {
      const dur = Math.max(1, stage.durationSeconds);
      const target = Math.max(0, stage.targetVus);
      cursor += dur;
      maxVal = Math.max(maxVal, target);
      points.push({ sec: cursor, value: target });
    }
    return {
      points,
      unit: 'VUs',
      maxValue: maxVal,
      totalSeconds: Math.max(1, cursor),
    };
  }

  const dur = Math.max(1, profile.durationSeconds);
  const rps = Math.max(1, profile.targetRps);
  return {
    points: [
      { sec: 0, value: rps },
      { sec: dur, value: rps },
    ],
    unit: 'RPS',
    maxValue: rps,
    totalSeconds: dur,
  };
}

export interface LoadValidationResult {
  errors: string[];
  warnings: string[];
}

export interface LoadWarningThresholds {
  vus: number;
  rps: number;
}

export function validateLoadTestConfig(
  stepCount: number,
  profile: LoadProfileDto,
  thinkTimeMs: number,
  iterationDelayMs: number,
  warningThresholds?: LoadWarningThresholds,
): LoadValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const vuWarning = warningThresholds?.vus ?? LOAD_LIMITS.highLoadWarningVus;
  const rpsWarning = warningThresholds?.rps ?? LOAD_LIMITS.highLoadWarningRps;

  if (stepCount <= 0) {
    errors.push('Add at least one request step to run a load test.');
  }

  if (thinkTimeMs < 0 || thinkTimeMs > LOAD_LIMITS.maxThinkTimeMs) {
    errors.push(`Think time must be between 0 and ${LOAD_LIMITS.maxThinkTimeMs} ms.`);
  }

  if (iterationDelayMs < 0 || iterationDelayMs > LOAD_LIMITS.maxThinkTimeMs) {
    errors.push(`Iteration delay must be between 0 and ${LOAD_LIMITS.maxThinkTimeMs} ms.`);
  }

  if (profile.kind === 'fixedVus') {
    if (profile.vus < LOAD_LIMITS.minVus || profile.vus > LOAD_LIMITS.maxVus) {
      errors.push(`VUs must be between ${LOAD_LIMITS.minVus} and ${LOAD_LIMITS.maxVus}.`);
    }
    if (
      profile.durationSeconds < LOAD_LIMITS.minDurationSeconds ||
      profile.durationSeconds > LOAD_LIMITS.maxDurationSeconds
    ) {
      errors.push(
        `Duration must be between ${LOAD_LIMITS.minDurationSeconds} and ${LOAD_LIMITS.maxDurationSeconds}s.`,
      );
    }
    if (profile.vus > vuWarning) {
      warnings.push(`High load (${profile.vus} VUs) exceeds warning threshold (${vuWarning} VUs).`);
    }
  } else if (profile.kind === 'rampUp') {
    if (
      profile.startVus < LOAD_LIMITS.minVus ||
      profile.startVus > LOAD_LIMITS.maxVus ||
      profile.vus < LOAD_LIMITS.minVus ||
      profile.vus > LOAD_LIMITS.maxVus
    ) {
      errors.push(
        `Start and Target VUs must be between ${LOAD_LIMITS.minVus} and ${LOAD_LIMITS.maxVus}.`,
      );
    }
    const total = profile.rampUpSeconds + profile.holdSeconds;
    if (total < LOAD_LIMITS.minDurationSeconds || total > LOAD_LIMITS.maxDurationSeconds) {
      errors.push(
        `Total duration (ramp + hold) must be between 1 and ${LOAD_LIMITS.maxDurationSeconds}s.`,
      );
    }
    if (Math.max(profile.startVus, profile.vus) > vuWarning) {
      warnings.push(`Peak VUs above ${vuWarning} may impact local machine resources.`);
    }
  } else if (profile.kind === 'stages') {
    if (profile.stages.length === 0 || profile.stages.length > LOAD_LIMITS.maxStages) {
      errors.push(`Define between 1 and ${LOAD_LIMITS.maxStages} stages.`);
    } else {
      let total = 0;
      let peak = 0;
      profile.stages.forEach((stage, idx) => {
        if (stage.durationSeconds < 1) {
          errors.push(`Stage ${idx + 1} duration must be at least 1s.`);
        }
        if (stage.targetVus < 0 || stage.targetVus > LOAD_LIMITS.maxVus) {
          errors.push(`Stage ${idx + 1} target VUs must be between 0 and ${LOAD_LIMITS.maxVus}.`);
        }
        total += Math.max(0, stage.durationSeconds);
        peak = Math.max(peak, stage.targetVus);
      });
      if (peak <= 0) {
        errors.push('At least one stage must target 1 or more VUs.');
      }
      if (total > LOAD_LIMITS.maxDurationSeconds) {
        errors.push(`Total stages duration cannot exceed ${LOAD_LIMITS.maxDurationSeconds}s.`);
      }
      if (peak > vuWarning) {
        warnings.push(`Peak stage (${peak} VUs) exceeds ${vuWarning} VUs.`);
      }
    }
  } else if (profile.kind === 'targetRps') {
    if (
      profile.targetRps < LOAD_LIMITS.minTargetRps ||
      profile.targetRps > LOAD_LIMITS.maxTargetRps
    ) {
      errors.push(
        `Target RPS must be between ${LOAD_LIMITS.minTargetRps} and ${LOAD_LIMITS.maxTargetRps}.`,
      );
    }
    if (profile.maxVusLimit < LOAD_LIMITS.minVus || profile.maxVusLimit > LOAD_LIMITS.maxVus) {
      errors.push(`Max VUs limit must be between ${LOAD_LIMITS.minVus} and ${LOAD_LIMITS.maxVus}.`);
    }
    if (
      profile.durationSeconds < LOAD_LIMITS.minDurationSeconds ||
      profile.durationSeconds > LOAD_LIMITS.maxDurationSeconds
    ) {
      errors.push(
        `Duration must be between ${LOAD_LIMITS.minDurationSeconds} and ${LOAD_LIMITS.maxDurationSeconds}s.`,
      );
    }
    if (profile.targetRps > rpsWarning) {
      warnings.push(
        `High target rate (${profile.targetRps} RPS) exceeds warning threshold (${rpsWarning} RPS).`,
      );
    }
  }

  return { errors, warnings };
}

export interface BaselineDelta {
  diff: number;
  pct: number | null;
  sentiment: 'better' | 'worse' | 'neutral';
  formatted: string;
}

export function computeBaselineDelta(
  current: number,
  baseline: number,
  lowerIsBetter: boolean,
  unit: string,
): BaselineDelta {
  const diff = current - baseline;
  const pct = baseline !== 0 ? (diff / Math.abs(baseline)) * 100 : null;
  const absThreshold = unit === '%' ? 0.05 : 0.5;
  let sentiment: 'better' | 'worse' | 'neutral' = 'neutral';

  if (Math.abs(diff) >= absThreshold) {
    const improved = lowerIsBetter ? diff < 0 : diff > 0;
    sentiment = improved ? 'better' : 'worse';
  }

  const sign = diff > 0 ? '+' : '';
  const pctText = pct !== null && Number.isFinite(pct) ? ` (${sign}${pct.toFixed(1)}%)` : '';
  return {
    diff,
    pct,
    sentiment,
    formatted: `${sign}${diff.toFixed(unit === 'ms' || unit === 'req/s' ? 1 : 2)}${unit}${pctText}`,
  };
}

export function formatBytesPerSec(bytesPerSec: number): string {
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
  }
  if (bytesPerSec >= 1024) {
    return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  }
  return `${Math.round(bytesPerSec)} B/s`;
}

export function formatDurationCompact(seconds: number): string {
  if (seconds < 60) {
    return `${Math.round(seconds)}s`;
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return secs === 0 ? `${mins}m` : `${mins}m ${secs}s`;
}

import { useMemo } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import type { LoadProfileKind } from '../../ipc/types';
import { useLoadTestStore } from '../../state/loadTestStore';
import { useSettingsStore } from '../../state/settingsStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import {
  buildProfilePreviewPoints,
  computeProfileDurationSeconds,
  computeProfilePeakVus,
  formatDurationCompact,
  LOAD_LIMITS,
  LOAD_STAGE_PRESETS,
  validateLoadTestConfig,
} from '../../utils/loadProfileHelpers';
import { type TranslationKey, useTranslation } from '../../i18n';

const PROFILE_TABS: Array<{ kind: LoadProfileKind; labelKey: TranslationKey }> = [
  { kind: 'fixedVus', labelKey: 'load.kindFixedVus' },
  { kind: 'rampUp', labelKey: 'load.kindRampUp' },
  { kind: 'stages', labelKey: 'load.kindStages' },
  { kind: 'targetRps', labelKey: 'load.kindTargetRps' },
];

const STAGE_PRESET_KEYS: Record<string, TranslationKey> = {
  smoke: 'load.presetSmoke',
  'ramp-hold': 'load.presetRampHold',
  spike: 'load.presetSpike',
  staircase: 'load.presetStaircase',
};

export function LoadProfileEditor() {
  const { t } = useTranslation();
  const environments = useWorkspaceStore((s) => s.workspace?.environments ?? []);
  const vuWarningThreshold = useSettingsStore((s) => s.settings.loadTest.vuWarningThreshold);
  const rpsWarningThreshold = useSettingsStore((s) => s.settings.loadTest.rpsWarningThreshold);

  const profile = useLoadTestStore((s) => s.profile);
  const stepsCount = useLoadTestStore((s) => s.steps.length);
  const thinkTimeMs = useLoadTestStore((s) => s.thinkTimeMs);
  const iterationDelayMs = useLoadTestStore((s) => s.iterationDelayMs);
  const cookiesPerVu = useLoadTestStore((s) => s.cookiesPerVu);
  const includeSessionRuntime = useLoadTestStore((s) => s.includeSessionRuntime);
  const environmentIdOverride = useLoadTestStore((s) => s.environmentIdOverride);
  const status = useLoadTestStore((s) => s.status);

  const setProfile = useLoadTestStore((s) => s.setProfile);
  const setThinkTimeMs = useLoadTestStore((s) => s.setThinkTimeMs);
  const setIterationDelayMs = useLoadTestStore((s) => s.setIterationDelayMs);
  const setCookiesPerVu = useLoadTestStore((s) => s.setCookiesPerVu);
  const setIncludeSessionRuntime = useLoadTestStore((s) => s.setIncludeSessionRuntime);
  const setEnvironmentIdOverride = useLoadTestStore((s) => s.setEnvironmentIdOverride);

  const disabled = status === 'starting' || status === 'running';

  const preview = useMemo(() => buildProfilePreviewPoints(profile), [profile]);
  const validation = useMemo(
    () =>
      validateLoadTestConfig(stepsCount, profile, thinkTimeMs, iterationDelayMs, {
        vus: vuWarningThreshold,
        rps: rpsWarningThreshold,
      }),
    [stepsCount, profile, thinkTimeMs, iterationDelayMs, vuWarningThreshold, rpsWarningThreshold],
  );
  const totalDuration = computeProfileDurationSeconds(profile);
  const peakVus = computeProfilePeakVus(profile);

  const previewPath = useMemo(() => {
    const w = 280;
    const h = 54;
    const padX = 6;
    const padY = 6;
    const maxSec = Math.max(1, preview.totalSeconds);
    const maxVal = Math.max(1, preview.maxValue);
    const pts = preview.points.map((p) => {
      const x = padX + (p.sec / maxSec) * (w - padX * 2);
      const y = h - padY - (p.value / maxVal) * (h - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const line = `M ${pts.join(' L ')}`;
    const firstX = padX;
    const lastX = padX + (preview.points[preview.points.length - 1].sec / maxSec) * (w - padX * 2);
    const area = `${line} L ${lastX.toFixed(1)},${(h - padY).toFixed(1)} L ${firstX.toFixed(1)},${(h - padY).toFixed(1)} Z`;
    return { line, area, w, h };
  }, [preview]);

  const updateStage = (
    index: number,
    patch: Partial<{ durationSeconds: number; targetVus: number }>,
  ) => {
    setProfile({
      stages: profile.stages.map((st, idx) => (idx === index ? { ...st, ...patch } : st)),
    });
  };

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          {t('load.profileTitle')}
        </span>
        <span className="font-mono text-[10px] text-slate-400">
          {t('load.peakVus', {
            duration: formatDurationCompact(totalDuration),
            vus: peakVus,
          })}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1 rounded-md border border-slate-800 bg-slate-950 p-0.5 text-[11px]">
        {PROFILE_TABS.map((tab) => (
          <button
            key={tab.kind}
            type="button"
            disabled={disabled}
            onClick={() => setProfile({ kind: tab.kind })}
            className={`rounded px-1.5 py-1 font-medium transition-colors ${
              profile.kind === tab.kind
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t(tab.labelKey)}
          </button>
        ))}
      </div>

      {profile.kind === 'fixedVus' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-[11px] text-slate-400">
            <span>{t('load.virtualUsersRange', { max: LOAD_LIMITS.maxVus })}</span>
            <input
              type="number"
              min={1}
              max={LOAD_LIMITS.maxVus}
              disabled={disabled}
              value={profile.vus}
              onChange={(e) => setProfile({ vus: Number(e.target.value) || 0 })}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-[11px] text-slate-400">
            <span>{t('load.durationSec')}</span>
            <input
              type="number"
              min={1}
              max={LOAD_LIMITS.maxDurationSeconds}
              disabled={disabled}
              value={profile.durationSeconds}
              onChange={(e) => setProfile({ durationSeconds: Number(e.target.value) || 0 })}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </label>
        </div>
      )}

      {profile.kind === 'rampUp' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-[11px] text-slate-400">
            <span>{t('load.startVus')}</span>
            <input
              type="number"
              min={1}
              max={LOAD_LIMITS.maxVus}
              disabled={disabled}
              value={profile.startVus}
              onChange={(e) => setProfile({ startVus: Number(e.target.value) || 0 })}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-[11px] text-slate-400">
            <span>{t('load.targetVus')}</span>
            <input
              type="number"
              min={1}
              max={LOAD_LIMITS.maxVus}
              disabled={disabled}
              value={profile.vus}
              onChange={(e) => setProfile({ vus: Number(e.target.value) || 0 })}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-[11px] text-slate-400">
            <span>{t('load.rampUpSec')}</span>
            <input
              type="number"
              min={0}
              max={LOAD_LIMITS.maxDurationSeconds}
              disabled={disabled}
              value={profile.rampUpSeconds}
              onChange={(e) => setProfile({ rampUpSeconds: Number(e.target.value) || 0 })}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-[11px] text-slate-400">
            <span>{t('load.holdSec')}</span>
            <input
              type="number"
              min={0}
              max={LOAD_LIMITS.maxDurationSeconds}
              disabled={disabled}
              value={profile.holdSeconds}
              onChange={(e) => setProfile({ holdSeconds: Number(e.target.value) || 0 })}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </label>
        </div>
      )}

      {profile.kind === 'stages' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1">
            {LOAD_STAGE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={disabled}
                onClick={() => setProfile({ stages: preset.stages.map((s) => ({ ...s })) })}
                className="rounded border border-slate-700/80 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-blue-500/50 hover:text-blue-200 disabled:opacity-50"
                title={preset.description}
              >
                {STAGE_PRESET_KEYS[preset.id] ? t(STAGE_PRESET_KEYS[preset.id]) : preset.label}
              </button>
            ))}
          </div>
          <div className="space-y-1.5">
            {profile.stages.map((stage, idx) => (
              <div key={idx} className="grid grid-cols-[28px_1fr_1fr_auto] items-center gap-1.5">
                <span className="font-mono text-[10px] text-slate-500">#{idx + 1}</span>
                <input
                  type="number"
                  min={1}
                  max={LOAD_LIMITS.maxDurationSeconds}
                  disabled={disabled}
                  value={stage.durationSeconds}
                  aria-label={t('load.stageDurationAria', { index: idx + 1 })}
                  onChange={(e) =>
                    updateStage(idx, { durationSeconds: Number(e.target.value) || 0 })
                  }
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                  placeholder={t('load.stageSecPlaceholder')}
                />
                <input
                  type="number"
                  min={0}
                  max={LOAD_LIMITS.maxVus}
                  disabled={disabled}
                  value={stage.targetVus}
                  aria-label={t('load.stageTargetVusAria', { index: idx + 1 })}
                  onChange={(e) => updateStage(idx, { targetVus: Number(e.target.value) || 0 })}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                  placeholder={t('load.stageVusPlaceholder')}
                />
                <button
                  type="button"
                  disabled={disabled || profile.stages.length <= 1}
                  onClick={() => setProfile({ stages: profile.stages.filter((_, i) => i !== idx) })}
                  className="rounded p-1 text-slate-500 hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-30"
                  aria-label={t('load.removeStageAria', { index: idx + 1 })}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between text-[10px] text-slate-500">
            <span>{t('load.stageColumnsHint')}</span>
            <button
              type="button"
              disabled={disabled || profile.stages.length >= LOAD_LIMITS.maxStages}
              onClick={() =>
                setProfile({
                  stages: [...profile.stages, { durationSeconds: 10, targetVus: 10 }],
                })
              }
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              <Plus className="h-3 w-3" />
              {t('load.addStage')}
            </button>
          </div>
        </div>
      )}

      {profile.kind === 'targetRps' && (
        <div className="grid grid-cols-3 gap-2">
          <label className="space-y-1 text-[11px] text-slate-400">
            <span>{t('load.targetRps')}</span>
            <input
              type="number"
              min={1}
              max={LOAD_LIMITS.maxTargetRps}
              disabled={disabled}
              value={profile.targetRps}
              onChange={(e) => setProfile({ targetRps: Number(e.target.value) || 0 })}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-[11px] text-slate-400">
            <span>{t('load.durationSec')}</span>
            <input
              type="number"
              min={1}
              max={LOAD_LIMITS.maxDurationSeconds}
              disabled={disabled}
              value={profile.durationSeconds}
              onChange={(e) => setProfile({ durationSeconds: Number(e.target.value) || 0 })}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-[11px] text-slate-400">
            <span>{t('load.maxVus')}</span>
            <input
              type="number"
              min={1}
              max={LOAD_LIMITS.maxVus}
              disabled={disabled}
              value={profile.maxVusLimit}
              onChange={(e) => setProfile({ maxVusLimit: Number(e.target.value) || 0 })}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </label>
        </div>
      )}

      {/* Mini Curve Preview */}
      <div className="rounded border border-slate-800/80 bg-slate-950/80 px-2 py-1.5">
        <div className="mb-1 flex items-center justify-between text-[10px] text-slate-500">
          <span>{t('load.curvePreview', { unit: preview.unit })}</span>
          <span>{t('load.curveMax', { max: preview.maxValue, unit: preview.unit })}</span>
        </div>
        <svg viewBox={`0 0 ${previewPath.w} ${previewPath.h}`} className="h-12 w-full">
          <path d={previewPath.area} fill="rgba(59,130,246,0.16)" />
          <path
            d={previewPath.line}
            fill="none"
            stroke="#60a5fa"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      {validation.warnings.map((warning) => (
        <div
          key={warning}
          className="flex items-start gap-1.5 rounded border border-amber-500/30 bg-amber-950/30 px-2 py-1.5 text-[11px] text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>{warning}</span>
        </div>
      ))}

      <div className="grid grid-cols-2 gap-2 border-t border-slate-800 pt-2.5">
        <label className="space-y-1 text-[11px] text-slate-400">
          <span>{t('load.thinkTime')}</span>
          <input
            type="number"
            min={0}
            max={LOAD_LIMITS.maxThinkTimeMs}
            disabled={disabled}
            value={thinkTimeMs}
            onChange={(e) => setThinkTimeMs(Math.max(0, Number(e.target.value) || 0))}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
          />
        </label>
        <label className="space-y-1 text-[11px] text-slate-400">
          <span>{t('load.iterationDelay')}</span>
          <input
            type="number"
            min={0}
            max={LOAD_LIMITS.maxThinkTimeMs}
            disabled={disabled}
            value={iterationDelayMs}
            onChange={(e) => setIterationDelayMs(Math.max(0, Number(e.target.value) || 0))}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
          />
        </label>
      </div>

      <label className="block space-y-1 text-[11px] text-slate-400">
        <span>{t('load.envOverride')}</span>
        <select
          disabled={disabled}
          value={environmentIdOverride ?? ''}
          onChange={(e) => setEnvironmentIdOverride(e.target.value || null)}
          className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
        >
          <option value="">{t('load.useActiveEnv')}</option>
          {environments.map((item) => (
            <option key={item.environment.id} value={item.environment.id}>
              {item.environment.name}
            </option>
          ))}
        </select>
      </label>

      <div className="flex flex-wrap gap-3 text-[11px] text-slate-300">
        <label className="inline-flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            disabled={disabled}
            checked={cookiesPerVu}
            onChange={(e) => setCookiesPerVu(e.target.checked)}
            className="rounded border-slate-600 bg-slate-950"
          />
          {t('load.cookiesPerVu')}
        </label>
        <label className="inline-flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            disabled={disabled}
            checked={includeSessionRuntime}
            onChange={(e) => setIncludeSessionRuntime(e.target.checked)}
            className="rounded border-slate-600 bg-slate-950"
          />
          {t('load.sessionRuntimeVars')}
        </label>
      </div>
    </section>
  );
}

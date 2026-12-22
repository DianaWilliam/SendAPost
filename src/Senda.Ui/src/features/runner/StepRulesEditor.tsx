import { useState } from 'react';
import { Lock, Plus, Trash2 } from 'lucide-react';
import type {
  RunnerAssertionKind,
  RunnerAssertionRuleDto,
  RunnerExtractionRuleDto,
} from '../../ipc/types';
import {
  ASSERTION_KIND_OPTIONS,
  createDefaultAssertion,
  createDefaultExtraction,
  getAssertionKindOption,
} from '../../utils/runnerHelpers';
import { type TranslationKey, useTranslation } from '../../i18n';

const ASSERTION_KIND_LABEL_KEYS: Record<RunnerAssertionKind, TranslationKey> = {
  statusCodeEquals: 'runner.assertionStatusEquals',
  statusCodeRange: 'runner.assertionStatusRange',
  maxDurationMs: 'runner.assertionMaxDuration',
  headerExists: 'runner.assertionHeaderExists',
  headerEquals: 'runner.assertionHeaderEquals',
  bodyContains: 'runner.assertionBodyContains',
  jsonPathExists: 'runner.assertionJsonPathExists',
  jsonPathEquals: 'runner.assertionJsonPathEquals',
  jsonPathContains: 'runner.assertionJsonPathContains',
};

interface StepRulesEditorProps {
  assertions: RunnerAssertionRuleDto[];
  extractions: RunnerExtractionRuleDto[];
  disabled?: boolean;
  onChangeAssertions: (next: RunnerAssertionRuleDto[]) => void;
  onChangeExtractions: (next: RunnerExtractionRuleDto[]) => void;
}

export function StepRulesEditor({
  assertions,
  extractions,
  disabled = false,
  onChangeAssertions,
  onChangeExtractions,
}: StepRulesEditorProps) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'assertions' | 'extractions'>('assertions');

  const updateAssertion = (index: number, patch: Partial<RunnerAssertionRuleDto>) => {
    onChangeAssertions(assertions.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const replaceAssertionKind = (index: number, kind: RunnerAssertionKind) => {
    const nextRule = createDefaultAssertion(kind);
    onChangeAssertions(assertions.map((item, i) => (i === index ? nextRule : item)));
  };

  const updateExtraction = (index: number, patch: Partial<RunnerExtractionRuleDto>) => {
    onChangeExtractions(extractions.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  return (
    <div className="mt-2 border-t border-slate-800 pt-2">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded bg-slate-950 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setTab('assertions')}
            className={`rounded px-2 py-0.5 font-medium transition-colors ${
              tab === 'assertions'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t('runner.assertionsTab', { count: assertions.length })}
          </button>
          <button
            type="button"
            onClick={() => setTab('extractions')}
            className={`rounded px-2 py-0.5 font-medium transition-colors ${
              tab === 'extractions'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t('runner.extractionsTab', { count: extractions.length })}
          </button>
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            if (tab === 'assertions') {
              onChangeAssertions([...assertions, createDefaultAssertion('statusCodeEquals')]);
            } else {
              onChangeExtractions([...extractions, createDefaultExtraction()]);
            }
          }}
          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
        >
          <Plus className="h-3 w-3" />
          {t('common.add')}
        </button>
      </div>

      {tab === 'assertions' ? (
        assertions.length === 0 ? (
          <p className="text-[11px] text-slate-500">{t('runner.noAssertions')}</p>
        ) : (
          <div className="space-y-1.5">
            {assertions.map((rule, index) => {
              const opt = getAssertionKindOption(rule.kind);
              return (
                <div
                  key={`a-${index}`}
                  className="space-y-1 rounded border border-slate-800 bg-slate-950/70 p-1.5 text-[11px]"
                >
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label={t('runner.assertionKindAria', { index: index + 1 })}
                      disabled={disabled}
                      value={rule.kind}
                      onChange={(e) =>
                        replaceAssertionKind(index, e.target.value as RunnerAssertionKind)
                      }
                      className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] text-slate-200 focus:border-blue-500 focus:outline-none disabled:opacity-50"
                    >
                      {ASSERTION_KIND_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {t(ASSERTION_KIND_LABEL_KEYS[option.value])}
                        </option>
                      ))}
                    </select>

                    {opt.needsExpectedInt && (
                      <input
                        type="number"
                        aria-label={t('runner.assertionStatusCodeAria', { index: index + 1 })}
                        disabled={disabled}
                        value={rule.expectedInt ?? ''}
                        onChange={(e) =>
                          updateAssertion(index, {
                            expectedInt: e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        placeholder="200"
                        className="w-20 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
                      />
                    )}

                    {opt.needsRange && (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          aria-label={t('runner.assertionMinStatusAria', { index: index + 1 })}
                          disabled={disabled}
                          value={rule.minInt ?? 200}
                          onChange={(e) =>
                            updateAssertion(index, { minInt: Number(e.target.value) })
                          }
                          className="w-14 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
                        />
                        <span className="text-slate-500">..</span>
                        <input
                          type="number"
                          aria-label={t('runner.assertionMaxStatusAria', { index: index + 1 })}
                          disabled={disabled}
                          value={rule.maxInt ?? 299}
                          onChange={(e) =>
                            updateAssertion(index, { maxInt: Number(e.target.value) })
                          }
                          className="w-14 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
                        />
                      </div>
                    )}

                    {opt.needsDuration && (
                      <input
                        type="number"
                        aria-label={t('runner.assertionMaxDurationAria', { index: index + 1 })}
                        disabled={disabled}
                        value={rule.maxDurationMs ?? ''}
                        onChange={(e) =>
                          updateAssertion(index, {
                            maxDurationMs: e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        placeholder="1000"
                        className="w-24 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
                      />
                    )}

                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onChangeAssertions(assertions.filter((_, i) => i !== index))}
                      className="ml-auto rounded p-0.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-50"
                      aria-label={t('runner.removeAssertionAria')}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>

                  {(opt.needsTarget || opt.needsExpectedValue || opt.supportsIgnoreCase) && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {opt.needsTarget && (
                        <input
                          type="text"
                          disabled={disabled}
                          value={rule.target ?? ''}
                          onChange={(e) => updateAssertion(index, { target: e.target.value })}
                          placeholder={opt.targetPlaceholder ?? t('runner.targetPlaceholder')}
                          className="min-w-[120px] flex-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
                        />
                      )}
                      {opt.needsExpectedValue && (
                        <input
                          type="text"
                          disabled={disabled}
                          value={rule.expectedValue ?? ''}
                          onChange={(e) =>
                            updateAssertion(index, { expectedValue: e.target.value })
                          }
                          placeholder={opt.expectedPlaceholder ?? t('runner.expectedPlaceholder')}
                          className="min-w-[100px] flex-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
                        />
                      )}
                      {opt.supportsIgnoreCase && (
                        <label className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                          <input
                            type="checkbox"
                            disabled={disabled}
                            checked={Boolean(rule.ignoreCase)}
                            onChange={(e) =>
                              updateAssertion(index, { ignoreCase: e.target.checked })
                            }
                            className="rounded border-slate-700 bg-slate-900"
                          />
                          {t('runner.ignoreCase')}
                        </label>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : extractions.length === 0 ? (
        <p className="text-[11px] text-slate-500">{t('runner.extractionsEmptyHint')}</p>
      ) : (
        <div className="space-y-1.5">
          {extractions.map((rule, index) => (
            <div
              key={`e-${index}`}
              className="space-y-1 rounded border border-slate-800 bg-slate-950/70 p-1.5 text-[11px]"
            >
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  disabled={disabled}
                  value={rule.jsonPath}
                  onChange={(e) => updateExtraction(index, { jsonPath: e.target.value })}
                  placeholder="$.token"
                  className="min-w-[110px] flex-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
                />
                <span className="text-slate-500">-&gt;</span>
                <input
                  type="text"
                  disabled={disabled}
                  value={rule.variableKey}
                  onChange={(e) => updateExtraction(index, { variableKey: e.target.value })}
                  placeholder="authToken"
                  className="w-28 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChangeExtractions(extractions.filter((_, i) => i !== index))}
                  className="rounded p-0.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-50"
                  aria-label={t('runner.removeExtractionAria')}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
              <div className="flex items-center gap-3 text-[10px] text-slate-400">
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={Boolean(rule.isSecret)}
                    onChange={(e) => updateExtraction(index, { isSecret: e.target.checked })}
                    className="rounded border-slate-700 bg-slate-900"
                  />
                  <Lock className="h-2.5 w-2.5 text-amber-400" />
                  {t('variables.secret')}
                </label>
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={Boolean(rule.failIfMissing)}
                    onChange={(e) => updateExtraction(index, { failIfMissing: e.target.checked })}
                    className="rounded border-slate-700 bg-slate-900"
                  />
                  {t('runner.failIfMissing')}
                </label>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

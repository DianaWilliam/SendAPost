import type { RunnerFailurePolicy } from '../../ipc/types';
import { useRunnerStore } from '../../state/runnerStore';
import { useWorkspaceStore } from '../../state/workspaceStore';
import { useTranslation } from '../../i18n';

export function RunnerOptionsBar() {
  const { t } = useTranslation();
  const workspace = useWorkspaceStore((s) => s.workspace);

  const environmentIdOverride = useRunnerStore((s) => s.environmentIdOverride);
  const maxConcurrency = useRunnerStore((s) => s.maxConcurrency);
  const delayBetweenRequestsMs = useRunnerStore((s) => s.delayBetweenRequestsMs);
  const failurePolicy = useRunnerStore((s) => s.failurePolicy);
  const includeSessionRuntime = useRunnerStore((s) => s.includeSessionRuntime);
  const captureResponseSnippet = useRunnerStore((s) => s.captureResponseSnippet);
  const status = useRunnerStore((s) => s.status);

  const setEnvironmentIdOverride = useRunnerStore((s) => s.setEnvironmentIdOverride);
  const setMaxConcurrency = useRunnerStore((s) => s.setMaxConcurrency);
  const setDelayBetweenRequestsMs = useRunnerStore((s) => s.setDelayBetweenRequestsMs);
  const setFailurePolicy = useRunnerStore((s) => s.setFailurePolicy);
  const setIncludeSessionRuntime = useRunnerStore((s) => s.setIncludeSessionRuntime);
  const setCaptureResponseSnippet = useRunnerStore((s) => s.setCaptureResponseSnippet);

  const isRunning = status === 'running' || status === 'starting';
  const environments = workspace?.environments ?? [];

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
        {t('runner.executionOptions')}
      </h2>

      <div className="grid grid-cols-2 gap-2.5 text-xs">
        <div className="col-span-2">
          <label htmlFor="runner-env" className="mb-1 block text-[11px] text-slate-400">
            {t('runner.environment')}
          </label>
          <select
            id="runner-env"
            disabled={isRunning}
            value={environmentIdOverride ?? ''}
            onChange={(e) => setEnvironmentIdOverride(e.target.value || null)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-blue-500 focus:outline-none disabled:opacity-50"
          >
            <option value="">{t('runner.activeWorkspaceEnv')}</option>
            {environments.map((item) => (
              <option key={item.environment.id} value={item.environment.id}>
                {item.environment.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="runner-concurrency" className="mb-1 block text-[11px] text-slate-400">
            {t('runner.concurrency')}
          </label>
          <input
            id="runner-concurrency"
            type="number"
            min={1}
            max={32}
            disabled={isRunning}
            value={maxConcurrency}
            onChange={(e) => setMaxConcurrency(Number(e.target.value))}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
          />
        </div>

        <div>
          <label htmlFor="runner-delay" className="mb-1 block text-[11px] text-slate-400">
            {t('runner.delayMs')}
          </label>
          <input
            id="runner-delay"
            type="number"
            min={0}
            max={60000}
            disabled={isRunning}
            value={delayBetweenRequestsMs}
            onChange={(e) => setDelayBetweenRequestsMs(Number(e.target.value))}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
          />
        </div>

        <div className="col-span-2">
          <label htmlFor="runner-policy" className="mb-1 block text-[11px] text-slate-400">
            {t('runner.onFailure')}
          </label>
          <select
            id="runner-policy"
            disabled={isRunning}
            value={failurePolicy}
            onChange={(e) => setFailurePolicy(e.target.value as RunnerFailurePolicy)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-blue-500 focus:outline-none disabled:opacity-50"
          >
            <option value="continueAll">{t('runner.policyContinueAll')}</option>
            <option value="stopIterationOnFailure">{t('runner.policyStopIteration')}</option>
            <option value="stopRunOnFailure">{t('runner.policyStopRun')}</option>
          </select>
        </div>
      </div>

      <div className="mt-2.5 space-y-1.5 text-[11px] text-slate-300">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            disabled={isRunning}
            checked={includeSessionRuntime}
            onChange={(e) => setIncludeSessionRuntime(e.target.checked)}
            className="rounded border-slate-700 bg-slate-950"
          />
          {t('runner.includeSessionRuntime')}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            disabled={isRunning}
            checked={captureResponseSnippet}
            onChange={(e) => setCaptureResponseSnippet(e.target.checked)}
            className="rounded border-slate-700 bg-slate-950"
          />
          {t('runner.captureSnippets')}
        </label>
      </div>
    </section>
  );
}

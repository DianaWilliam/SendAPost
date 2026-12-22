import { FileJson2, Loader2, X } from 'lucide-react';
import { useRunnerStore } from '../../state/runnerStore';
import { useTranslation } from '../../i18n';

export function DataFilePanel() {
  const { t } = useTranslation();
  const dataFilePath = useRunnerStore((s) => s.dataFilePath);
  const dataFilePreview = useRunnerStore((s) => s.dataFilePreview);
  const isPreviewLoading = useRunnerStore((s) => s.isPreviewLoading);
  const previewError = useRunnerStore((s) => s.previewError);
  const iterations = useRunnerStore((s) => s.iterations);
  const status = useRunnerStore((s) => s.status);

  const setDataFilePath = useRunnerStore((s) => s.setDataFilePath);
  const pickDataFile = useRunnerStore((s) => s.pickDataFile);
  const previewDataFile = useRunnerStore((s) => s.previewDataFile);
  const clearDataFile = useRunnerStore((s) => s.clearDataFile);
  const setIterations = useRunnerStore((s) => s.setIterations);

  const isRunning = status === 'running' || status === 'starting';
  const hasDataFile = Boolean(dataFilePath.trim());
  const sampleRows = dataFilePreview?.sampleRows.slice(0, 5) ?? [];

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          {t('runner.dataFileTitle')}
        </h2>
        {hasDataFile && (
          <span className="rounded border border-blue-500/30 bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-medium text-blue-300">
            {t('runner.dataDrivenBadge')}
          </span>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isRunning}
            onClick={() => void pickDataFile()}
            className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            <FileJson2 className="h-3.5 w-3.5 text-amber-400" />
            {t('runner.pickJson')}
          </button>
          <input
            type="text"
            aria-label={t('runner.dataFilePathAria')}
            disabled={isRunning}
            value={dataFilePath}
            onChange={(e) => setDataFilePath(e.target.value)}
            placeholder={t('runner.dataFilePathPlaceholder')}
            className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
          />
          {hasDataFile && (
            <>
              <button
                type="button"
                disabled={isRunning || isPreviewLoading}
                onClick={() => void previewDataFile()}
                className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                {isPreviewLoading && <Loader2 className="h-3 w-3 animate-spin" />}
                {t('common.preview')}
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={clearDataFile}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-50"
                aria-label={t('runner.clearDataFileAria')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>

        {previewError && (
          <div className="rounded border border-rose-500/40 bg-rose-950/30 px-2 py-1.5 text-[11px] text-rose-200">
            {previewError}
          </div>
        )}

        {dataFilePreview && (
          <div className="space-y-1.5 rounded border border-slate-800 bg-slate-950/70 p-2">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
              <span className="font-medium text-slate-200">
                {dataFilePreview.totalRows === 1
                  ? t('runner.rowSingular', { count: dataFilePreview.totalRows })
                  : t('runner.rowPlural', { count: dataFilePreview.totalRows })}
              </span>
              <span className="text-slate-500">
                {t('runner.showingSampleRows', {
                  shown: sampleRows.length,
                  total: dataFilePreview.totalRows,
                })}
              </span>
            </div>

            {dataFilePreview.columns.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {dataFilePreview.columns.map((col) => (
                  <span
                    key={col}
                    className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-blue-300"
                  >
                    {`{{${col}}}`}
                  </span>
                ))}
              </div>
            )}

            {sampleRows.length > 0 && dataFilePreview.columns.length > 0 && (
              <div className="max-h-32 overflow-auto rounded border border-slate-800">
                <table className="w-full border-collapse text-left font-mono text-[10px]">
                  <thead className="sticky top-0 bg-slate-900 text-slate-400">
                    <tr>
                      {dataFilePreview.columns.map((col) => (
                        <th key={col} className="border-b border-slate-800 px-1.5 py-1 font-medium">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-slate-300">
                    {sampleRows.map((row, idx) => (
                      <tr key={idx}>
                        {dataFilePreview.columns.map((col) => (
                          <td
                            key={col}
                            className="max-w-[140px] truncate px-1.5 py-1"
                            title={row[col] ?? ''}
                          >
                            {row[col] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <label htmlFor="runner-iterations" className="text-xs text-slate-300">
            {t('runner.iterations')}
          </label>
          <div className="flex items-center gap-2">
            {hasDataFile && (
              <span className="text-[11px] text-slate-400">
                {dataFilePreview
                  ? t('runner.drivenByDataFileRows', { rows: dataFilePreview.totalRows })
                  : t('runner.drivenByDataFile')}
              </span>
            )}
            <input
              id="runner-iterations"
              type="number"
              min={1}
              max={10000}
              disabled={isRunning || hasDataFile}
              value={iterations}
              onChange={(e) => setIterations(Number(e.target.value))}
              className="w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-40"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

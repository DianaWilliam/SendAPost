import { useMemo, useState } from 'react';
import type { LoadTimeSeriesPointDto } from '../../ipc/types';
import { useTranslation } from '../../i18n';

interface LoadChartsProps {
  points: LoadTimeSeriesPointDto[];
}

const W = 540;
const H = 190;
const PAD = { top: 14, right: 42, bottom: 26, left: 46 };
const INNER_W = W - PAD.left - PAD.right;
const INNER_H = H - PAD.top - PAD.bottom;

function buildPolyline(
  points: LoadTimeSeriesPointDto[],
  maxX: number,
  maxY: number,
  getter: (p: LoadTimeSeriesPointDto) => number,
): string {
  if (points.length === 0) {
    return '';
  }
  const safeMaxX = Math.max(1, maxX);
  const safeMaxY = Math.max(1, maxY);
  return points
    .map((p, i) => {
      const x = PAD.left + (p.elapsedSeconds / safeMaxX) * INNER_W;
      const y = PAD.top + INNER_H - (getter(p) / safeMaxY) * INNER_H;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export function LoadCharts({ points }: LoadChartsProps) {
  const { t } = useTranslation();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const metrics = useMemo(() => {
    const maxSec = points.length > 0 ? Math.max(1, points[points.length - 1].elapsedSeconds) : 10;
    const maxLatency = Math.max(
      10,
      ...points.flatMap((p) => [p.latencyP50Ms, p.latencyP95Ms, p.latencyP99Ms]),
    );
    const maxRps = Math.max(5, ...points.flatMap((p) => [p.requestsPerSec, p.errorsPerSec]));
    const maxVus = Math.max(1, ...points.flatMap((p) => [p.activeVus, p.targetVus]));
    return { maxSec, maxLatency, maxRps, maxVus };
  }, [points]);

  const handleMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    if (points.length === 0) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const relX = ((event.clientX - rect.left) / rect.width) * W;
    const clampedRatio = Math.max(0, Math.min(1, (relX - PAD.left) / INNER_W));
    const targetSec = clampedRatio * metrics.maxSec;

    let closest = 0;
    let minDist = Infinity;
    for (let i = 0; i < points.length; i++) {
      const dist = Math.abs(points[i].elapsedSeconds - targetSec);
      if (dist < minDist) {
        minDist = dist;
        closest = i;
      }
    }
    setHoverIdx(closest);
  };

  const hovered = hoverIdx !== null ? (points[hoverIdx] ?? null) : null;
  const hoverX = hovered
    ? PAD.left + (hovered.elapsedSeconds / Math.max(1, metrics.maxSec)) * INNER_W
    : null;

  const yTicks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
      {/* Latency Chart */}
      <div className="relative rounded-lg border border-slate-800 bg-slate-900/60 p-3">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-200">{t('load.chartLatencyTitle')}</span>
          <div className="flex items-center gap-3 text-[10px]">
            <span className="inline-flex items-center gap-1 text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> p50
            </span>
            <span className="inline-flex items-center gap-1 text-amber-300">
              <span className="h-2 w-2 rounded-full bg-amber-400" /> p95
            </span>
            <span className="inline-flex items-center gap-1 text-rose-300">
              <span className="h-2 w-2 rounded-full bg-rose-400" /> p99
            </span>
          </div>
        </div>

        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-48 w-full select-none"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {yTicks.map((t) => {
            const y = PAD.top + INNER_H - t * INNER_H;
            const val = t * metrics.maxLatency;
            return (
              <g key={t}>
                <line
                  x1={PAD.left}
                  y1={y}
                  x2={W - PAD.right}
                  y2={y}
                  stroke="#1e293b"
                  strokeWidth="1"
                />
                <text x={PAD.left - 6} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b">
                  {val >= 100 ? Math.round(val) : val.toFixed(0)}
                </text>
              </g>
            );
          })}

          {points.length > 0 ? (
            <>
              <path
                d={buildPolyline(points, metrics.maxSec, metrics.maxLatency, (p) => p.latencyP99Ms)}
                fill="none"
                stroke="#fb7185"
                strokeWidth="1.6"
              />
              <path
                d={buildPolyline(points, metrics.maxSec, metrics.maxLatency, (p) => p.latencyP95Ms)}
                fill="none"
                stroke="#fbbf24"
                strokeWidth="1.8"
              />
              <path
                d={buildPolyline(points, metrics.maxSec, metrics.maxLatency, (p) => p.latencyP50Ms)}
                fill="none"
                stroke="#34d399"
                strokeWidth="1.8"
              />
            </>
          ) : (
            <text x={W / 2} y={H / 2} textAnchor="middle" fontSize="11" fill="#475569">
              {t('load.chartLatencyEmpty')}
            </text>
          )}

          {hoverX !== null && (
            <line
              x1={hoverX}
              y1={PAD.top}
              x2={hoverX}
              y2={PAD.top + INNER_H}
              stroke="#64748b"
              strokeDasharray="3 3"
            />
          )}

          <text x={PAD.left} y={H - 8} fontSize="9" fill="#64748b">
            0s
          </text>
          <text x={W - PAD.right} y={H - 8} textAnchor="end" fontSize="9" fill="#64748b">
            {metrics.maxSec}s
          </text>
        </svg>

        {hovered && (
          <div className="pointer-events-none absolute right-3 top-10 rounded border border-slate-700 bg-slate-950/95 px-2.5 py-1.5 font-mono text-[10px] text-slate-200 shadow-lg">
            <div className="mb-0.5 text-slate-400">t = {hovered.elapsedSeconds}s</div>
            <div className="text-emerald-300">p50: {hovered.latencyP50Ms.toFixed(1)} ms</div>
            <div className="text-amber-300">p95: {hovered.latencyP95Ms.toFixed(1)} ms</div>
            <div className="text-rose-300">p99: {hovered.latencyP99Ms.toFixed(1)} ms</div>
          </div>
        )}
      </div>

      {/* Throughput, VUs & Errors Chart */}
      <div className="relative rounded-lg border border-slate-800 bg-slate-900/60 p-3">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-200">{t('load.chartThroughputTitle')}</span>
          <div className="flex items-center gap-3 text-[10px]">
            <span className="inline-flex items-center gap-1 text-blue-300">
              <span className="h-2 w-2 rounded-full bg-blue-400" /> {t('load.chartRps')}
            </span>
            <span className="inline-flex items-center gap-1 text-purple-300">
              <span className="h-2 w-2 rounded-full bg-purple-400" /> {t('load.chartVus')}
            </span>
            <span className="inline-flex items-center gap-1 text-rose-300">
              <span className="h-2 w-2 rounded-sm bg-rose-500/80" /> {t('load.chartErrPerSec')}
            </span>
          </div>
        </div>

        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-48 w-full select-none"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {yTicks.map((t) => {
            const y = PAD.top + INNER_H - t * INNER_H;
            return (
              <g key={t}>
                <line
                  x1={PAD.left}
                  y1={y}
                  x2={W - PAD.right}
                  y2={y}
                  stroke="#1e293b"
                  strokeWidth="1"
                />
                <text x={PAD.left - 6} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b">
                  {(t * metrics.maxRps).toFixed(0)}
                </text>
                <text
                  x={W - PAD.right + 6}
                  y={y + 3}
                  textAnchor="start"
                  fontSize="9"
                  fill="#a855f7"
                >
                  {(t * metrics.maxVus).toFixed(0)}
                </text>
              </g>
            );
          })}

          {points.length > 0 ? (
            <>
              {points.map((p) => {
                if (p.errorsPerSec <= 0) {
                  return null;
                }
                const x = PAD.left + (p.elapsedSeconds / Math.max(1, metrics.maxSec)) * INNER_W;
                const barH = (p.errorsPerSec / Math.max(1, metrics.maxRps)) * INNER_H;
                const barW = Math.max(3, INNER_W / Math.max(points.length * 1.6, 12));
                return (
                  <rect
                    key={`err-${p.elapsedSeconds}`}
                    x={x - barW / 2}
                    y={PAD.top + INNER_H - barH}
                    width={barW}
                    height={barH}
                    fill="rgba(244,63,94,0.55)"
                  />
                );
              })}
              <path
                d={buildPolyline(points, metrics.maxSec, metrics.maxVus, (p) => p.activeVus)}
                fill="none"
                stroke="#c084fc"
                strokeWidth="1.5"
                strokeDasharray="4 3"
              />
              <path
                d={buildPolyline(points, metrics.maxSec, metrics.maxRps, (p) => p.requestsPerSec)}
                fill="none"
                stroke="#60a5fa"
                strokeWidth="2"
              />
            </>
          ) : (
            <text x={W / 2} y={H / 2} textAnchor="middle" fontSize="11" fill="#475569">
              {t('load.chartThroughputEmpty')}
            </text>
          )}

          {hoverX !== null && (
            <line
              x1={hoverX}
              y1={PAD.top}
              x2={hoverX}
              y2={PAD.top + INNER_H}
              stroke="#64748b"
              strokeDasharray="3 3"
            />
          )}

          <text x={PAD.left} y={H - 8} fontSize="9" fill="#64748b">
            0s
          </text>
          <text x={W - PAD.right} y={H - 8} textAnchor="end" fontSize="9" fill="#64748b">
            {metrics.maxSec}s
          </text>
        </svg>

        {hovered && (
          <div className="pointer-events-none absolute right-3 top-10 rounded border border-slate-700 bg-slate-950/95 px-2.5 py-1.5 font-mono text-[10px] text-slate-200 shadow-lg">
            <div className="mb-0.5 text-slate-400">t = {hovered.elapsedSeconds}s</div>
            <div className="text-blue-300">
              {t('load.chartRps')}: {hovered.requestsPerSec.toFixed(1)}
            </div>
            <div className="text-purple-300">
              {t('load.chartVus')}: {hovered.activeVus}
            </div>
            <div className="text-rose-300">
              {t('load.chartErrPerSec')}: {hovered.errorsPerSec.toFixed(1)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import { memo, useId } from 'react';
import type { Series } from '../../../shared/types';
import { formatValue, type Scales } from '../../utils/chartMath';
import { monotoneAreaPath, monotoneLinePath } from './smoothPath';

interface Props {
  series: Series;
  /** Dual-layer series drawn on the right axis. */
  overlaySeries?: Series;
  scales: Scales;
  /** When set, clips the rendered line/area strictly to `x <= maxX` (Draw It First spoiler mask). */
  maxX?: number;
  /** Compact 132px Observatory dock mode (lighter stroke, no direct value chip). */
  compact?: boolean;
}

/**
 * Monotone cubic spline line with directional luminance gradient, refined area wash,
 * historical average baseline, ringed endpoint beacon, and optional subordinate overlay.
 * Memoized: pointer movement never re-renders these paths.
 */
export const LineChart = memo(function LineChart({
  series,
  overlaySeries,
  scales,
  maxX,
  compact = false,
}: Props) {
  const uid = useId().replace(/:/g, '');
  const gradientId = `${uid}-area`;
  const strokeId = `${uid}-stroke`;
  const clipId = `${uid}-clip`;
  const { plot, x, yLeft, yRight } = scales;

  const line = monotoneLinePath(series.points, x, yLeft);
  const area = monotoneAreaPath(series.points, x, yLeft, plot.y + plot.h);
  const overlayLine =
    overlaySeries && yRight ? monotoneLinePath(overlaySeries.points, x, yRight) : '';
  const clipWidth = maxX !== undefined ? Math.max(0, x(maxX) - plot.x) : plot.w;

  const visible =
    maxX !== undefined
      ? series.points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && p.x <= maxX)
      : series.points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));

  const last =
    visible.length > 0
      ? visible.reduce((best, p) => (p.x >= best.x ? p : best), visible[0])
      : undefined;

  const meanY =
    visible.length >= 4
      ? visible.reduce((sum, p) => sum + p.y, 0) / visible.length
      : null;
  const meanPy = meanY !== null ? yLeft(meanY) : null;
  const showBaseline =
    meanY !== null &&
    meanPy !== null &&
    meanPy >= plot.y + 8 &&
    meanPy <= plot.y + plot.h - 8;

  const avgText = showBaseline && meanY !== null ? `Avg ${formatValue(meanY, series.meta.unit)}` : '';
  const avgPillW = Math.max(54, avgText.length * 6.1 + 14);

  const showEndChip = !compact && maxX === undefined && !overlaySeries && Boolean(last);
  const endText = showEndChip && last ? formatValue(last.y, series.meta.unit) : '';
  const endChipW = Math.max(46, endText.length * 6.2 + 14);
  const lastPx = last ? x(last.x) : 0;
  const lastPy = last ? yLeft(last.y) : 0;
  const endChipX = Math.max(plot.x, Math.min(lastPx - endChipW + 6, plot.x + plot.w - endChipW));
  let endChipY = Math.max(plot.y + 2, lastPy - 24);
  if (showBaseline && meanPy !== null && Math.abs(endChipY + 9 - meanPy) < 15) {
    endChipY = Math.min(plot.y + plot.h - 20, lastPy + 10);
  }

  return (
    <g>
      <defs>
        <clipPath id={clipId}>
          <rect x={plot.x} y={plot.y - 8} width={clipWidth} height={plot.h + 10} />
        </clipPath>
        <linearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={series.meta.color} stopOpacity={compact ? 0.16 : 0.18} />
          <stop offset="55%" stopColor={series.meta.color} stopOpacity={0.045} />
          <stop offset="100%" stopColor={series.meta.color} stopOpacity={0} />
        </linearGradient>
        <linearGradient id={strokeId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={series.meta.color} stopOpacity={0.72} />
          <stop offset="60%" stopColor={series.meta.color} stopOpacity={0.94} />
          <stop offset="100%" stopColor={series.meta.color} stopOpacity={1.0} />
        </linearGradient>
      </defs>

      {showBaseline && meanPy !== null && (
        <g pointerEvents="none">
          <line
            x1={plot.x}
            x2={plot.x + plot.w}
            y1={meanPy}
            y2={meanPy}
            stroke="rgba(255,255,255,0.16)"
            strokeDasharray="3 4"
            strokeWidth={1}
          />
          {!compact && (
            <g transform={`translate(${plot.x + plot.w - avgPillW} ${meanPy - 9})`}>
              <rect
                x={0}
                y={0}
                width={avgPillW}
                height={18}
                rx={5}
                fill="#1a1d26"
                stroke="rgba(255,255,255,0.10)"
                strokeWidth={1}
              />
              <text
                x={avgPillW / 2}
                y={9}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={10}
                fill="#9ca3b5"
                className="font-mono tabular-nums"
              >
                {avgText}
              </text>
            </g>
          )}
        </g>
      )}

      <g clipPath={`url(#${clipId})`}>
        {area && <path d={area} fill={`url(#${gradientId})`} />}

        {overlayLine && overlaySeries && (
          <path
            d={overlayLine}
            fill="none"
            stroke={overlaySeries.meta.color}
            strokeOpacity={compact ? 0.58 : 0.62}
            strokeWidth={1.35}
            strokeDasharray={compact ? '3 3' : undefined}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {line && (
          <path
            d={line}
            fill="none"
            stroke={`url(#${strokeId})`}
            strokeWidth={compact ? 1.85 : 2.15}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}
      </g>

      {last && (
        <g pointerEvents="none">
          <circle
            cx={lastPx}
            cy={lastPy}
            r={compact ? 5.5 : 7}
            fill={series.meta.color}
            fillOpacity={0.18}
          />
          <circle
            cx={lastPx}
            cy={lastPy}
            r={compact ? 2.75 : 3.5}
            fill="#f2f3f5"
            stroke={series.meta.color}
            strokeWidth={2}
          />
        </g>
      )}

      {showEndChip && (
        <g pointerEvents="none" transform={`translate(${endChipX} ${endChipY})`}>
          <rect
            x={0}
            y={0}
            width={endChipW}
            height={18}
            rx={5}
            fill="#1a1d26"
            stroke={series.meta.color}
            strokeOpacity={0.45}
            strokeWidth={1}
          />
          <text
            x={endChipW / 2}
            y={9}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={10}
            fontWeight={500}
            fill="#f2f3f5"
            className="font-mono tabular-nums"
          >
            {endText}
          </text>
        </g>
      )}
    </g>
  );
});

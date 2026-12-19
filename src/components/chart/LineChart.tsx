import { memo, useId } from 'react';
import type { Series } from '../../../shared/types';
import { areaPath, linePath, type Scales } from '../../utils/chartMath';

interface Props {
  series: Series;
  /** Dual-layer series drawn on the right axis. */
  overlaySeries?: Series;
  scales: Scales;
  /** When set, clips the rendered line/area strictly to `x <= maxX` (Draw It First spoiler mask). */
  maxX?: number;
}

/**
 * The main line (2.25 px) with a subtle glow + translucent area fade, plus optional overlay line.
 * Memoized: pointer movement never re-renders these paths.
 */
export const LineChart = memo(function LineChart({ series, overlaySeries, scales, maxX }: Props) {
  const gradientId = `${useId().replace(/:/g, '')}-area`;
  const clipId = `${useId().replace(/:/g, '')}-clip`;
  const { plot, x, yLeft, yRight } = scales;

  const line = linePath(series.points, x, yLeft);
  const area = areaPath(series.points, x, yLeft, plot.y + plot.h);
  const overlayLine =
    overlaySeries && yRight ? linePath(overlaySeries.points, x, yRight) : '';
  const clipWidth = maxX !== undefined ? Math.max(0, x(maxX) - plot.x) : plot.w;
  const last =
    maxX !== undefined
      ? [...series.points].filter((p) => p.x <= maxX).sort((a, b) => b.x - a.x)[0]
      : series.points[series.points.length - 1];

  return (
    <g clipPath={`url(#${clipId})`}>
      <defs>
        <clipPath id={clipId}>
          <rect x={plot.x} y={plot.y - 6} width={clipWidth} height={plot.h + 6} />
        </clipPath>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={series.meta.color} stopOpacity={0.28} />
          <stop offset="70%" stopColor={series.meta.color} stopOpacity={0.05} />
          <stop offset="100%" stopColor={series.meta.color} stopOpacity={0} />
        </linearGradient>
      </defs>

      {area && <path d={area} fill={`url(#${gradientId})`} />}

      {overlayLine && overlaySeries && (
        <path
          d={overlayLine}
          fill="none"
          stroke={overlaySeries.meta.color}
          strokeOpacity={0.85}
          strokeWidth={1.6}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}

      {line && (
        <path
          d={line}
          fill="none"
          stroke={series.meta.color}
          strokeWidth={2.25}
          strokeLinejoin="round"
          strokeLinecap="round"
          style={{ filter: `drop-shadow(0 0 5px ${series.meta.color})` }}
        />
      )}

      {last && (
        <circle
          cx={x(last.x)}
          cy={yLeft(last.y)}
          r={3.5}
          fill={series.meta.color}
          stroke="#000000"
          strokeWidth={2}
        />
      )}
    </g>
  );
});

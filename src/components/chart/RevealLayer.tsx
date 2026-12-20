import { memo, useId } from 'react';
import type { DataPoint, ScienceDataset, Series, SketchResult } from '../../../shared/types';
import { buildGapPolygons } from '../../hooks/useSketch';
import type { Scales } from '../../utils/chartMath';
import { monotoneAreaPath, monotoneLinePath } from './smoothPath';

interface Props {
  dataset: ScienceDataset;
  series: Series;
  overlaySeries?: Series;
  scales: Scales;
  alignedPoints: DataPoint[];
  actualHidden: DataPoint[];
  revealedLinePoints: DataPoint[];
  result: SketchResult | null;
}

/**
 * Animated reality reveal for Draw It First:
 * - Draws the hidden real curve with a one-shot CSS `stroke-dashoffset` transition
 *   (skipped automatically when `prefers-reduced-motion: reduce`).
 * - Fades in subtle gap-shading polygons between the user's sketch and reality.
 * - Marks the largest-gap year with a subtle vertical connector.
 */
export const RevealLayer = memo(function RevealLayer({
  dataset,
  series,
  overlaySeries,
  scales,
  alignedPoints,
  actualHidden,
  revealedLinePoints,
  result,
}: Props) {
  const gradientId = `${useId().replace(/:/g, '')}-reveal-area`;
  const clipId = `${useId().replace(/:/g, '')}-reveal-clip`;
  const { plot, x, yLeft, yRight } = scales;

  const cutoffX = x(dataset.revealCutoff);
  const revealWidth = Math.max(0, plot.x + plot.w - cutoffX);

  const revealedPath = monotoneLinePath(revealedLinePoints, x, yLeft);
  const revealedArea = monotoneAreaPath(revealedLinePoints, x, yLeft, plot.y + plot.h);

  const overlayHidden = overlaySeries
    ? overlaySeries.points.filter((p) => p.x >= dataset.revealCutoff)
    : [];
  const overlayPath =
    overlayHidden.length > 1 && yRight ? monotoneLinePath(overlayHidden, x, yRight) : '';

  const gapPolygons = buildGapPolygons(alignedPoints, actualHidden);

  const last = revealedLinePoints[revealedLinePoints.length - 1];

  // Locate the user's value and actual value at the largest-gap year
  const gapYear = result ? Math.round(result.largestGap.x) : null;
  const gapUser = gapYear !== null ? alignedPoints.find((p) => Math.round(p.x) === gapYear) : undefined;
  const gapActual = gapYear !== null ? actualHidden.find((p) => Math.round(p.x) === gapYear) : undefined;

  return (
    <g data-layer="reveal" pointerEvents="none">
      <defs>
        <clipPath id={clipId}>
          <rect x={cutoffX - 1} y={plot.y - 6} width={revealWidth + 2} height={plot.h + 6} />
        </clipPath>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={series.meta.color} stopOpacity={0.22} />
          <stop offset="100%" stopColor={series.meta.color} stopOpacity={0} />
        </linearGradient>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        {/* Subtle gap-shading polygons between sketch and reality */}
        {gapPolygons.map((poly, index) => (
          <polygon
            key={`${poly.direction}-${index}`}
            points={poly.points}
            fill={poly.direction === 'over' ? '#e5a94c' : '#5cc8ff'}
            fillOpacity={0.13}
            className="animate-reveal-fade"
          />
        ))}

        {/* Revealed area fill */}
        {revealedArea && (
          <path d={revealedArea} fill={`url(#${gradientId})`} className="animate-reveal-fade" />
        )}

        {/* Revealed overlay segment (e.g. sunspots) */}
        {overlayPath && overlaySeries && (
          <path
            d={overlayPath}
            fill="none"
            stroke={overlaySeries.meta.color}
            strokeOpacity={0.85}
            strokeWidth={1.75}
            strokeLinejoin="round"
            strokeLinecap="round"
            className="animate-reveal-fade"
          />
        )}

        {/* Revealed reality curve (one-shot CSS stroke-dashoffset transition) */}
        {revealedPath && (
          <path
            d={revealedPath}
            pathLength={1}
            fill="none"
            stroke={series.meta.color}
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            className="animate-reveal-draw"
          />
        )}

        {/* Largest-gap vertical connector between guess and reality */}
        {gapUser && gapActual && (
          <g className="animate-reveal-fade">
            <line
              x1={x(gapActual.x)}
              x2={x(gapActual.x)}
              y1={yLeft(gapUser.y)}
              y2={yLeft(gapActual.y)}
              stroke="#e5484d"
              strokeOpacity={0.75}
              strokeWidth={1.5}
              strokeDasharray="3 3"
            />
            <circle cx={x(gapUser.x)} cy={yLeft(gapUser.y)} r={3.5} fill="#e5a94c" stroke="#0e1015" strokeWidth={1.5} />
            <circle cx={x(gapActual.x)} cy={yLeft(gapActual.y)} r={3.5} fill="#e5484d" stroke="#0e1015" strokeWidth={1.5} />
          </g>
        )}

        {/* End dot on the revealed curve */}
        {last && (
          <g className="animate-reveal-fade">
            <circle cx={x(last.x)} cy={yLeft(last.y)} r={7} fill={series.meta.color} fillOpacity={0.18} />
            <circle cx={x(last.x)} cy={yLeft(last.y)} r={3.5} fill="#f2f3f5" stroke={series.meta.color} strokeWidth={2} />
          </g>
        )}
      </g>
    </g>
  );
});

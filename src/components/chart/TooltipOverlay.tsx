import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import type { DataPoint, Series } from '../../../shared/types';
import { formatDayFromDecimalYear } from '../../datasets/dateMath';
import { bubbleRadius, formatChange, formatValue, nearestBubble, nearestByX, type Scales } from '../../utils/chartMath';
import { Tooltip, type TooltipRow } from './Tooltip';

interface HoverState {
  point: DataPoint;
  overlayPoint: DataPoint | null;
  /** Anchor of the active point, in chart pixels. */
  px: number;
  py: number;
  overlayY: number | null;
}

interface Props {
  width: number;
  height: number;
  scales: Scales;
  series: Series;
  overlaySeries?: Series;
  birthYear?: number | null;
  /** Restricts hover surface and lookup to `x <= maxX` (Draw It First pre-reveal). */
  maxX?: number;
  /** Optional binned sketch points shown in tooltip post-reveal for hidden years. */
  sketchPoints?: DataPoint[];
  /** Row-number x axis (uploaded CSV without a time column): the tooltip title reads "Row 12". */
  indexX?: boolean;
  /** Compact dock chart: tooltip floats upward above hovered point to avoid bottom-edge clipping. */
  compact?: boolean;
  /** Optional external ref to the underlying `<svg>` element (used by SketchLayer). */
  svgRef?: RefObject<SVGSVGElement | null>;
  /** Static data layers (drawn below the hover surface). */
  children: ReactNode;
  /** Interactive layers such as pins (drawn above the hover surface). */
  aboveHover?: ReactNode;
}

const KM_PER_LD = 384_400;

const formatKm = (km: number): string =>
  new Intl.NumberFormat('en', { maximumSignificantDigits: 3 }).format(km);

function formatSize(metres: number): string {
  if (metres >= 1000) return `${(metres / 1000).toFixed(1)} km`;
  return metres < 10 ? `${metres.toFixed(1)} m` : `${Math.round(metres)} m`;
}

const sameHover = (a: HoverState | null, b: HoverState | null): boolean =>
  a === b || (!!a && !!b && a.point === b.point && a.overlayPoint === b.overlayPoint);

/**
 * Interactive shell around the chart. It owns the hover state and the pointer listeners on a
 * transparent `<rect>`, so moving the mouse or a finger re-renders only the crosshair and tooltip —
 * never the memoized data paths passed in as `children`.
 */
export function TooltipOverlay({
  width,
  height,
  scales,
  series,
  overlaySeries,
  birthYear,
  maxX,
  sketchPoints,
  indexX = false,
  compact = false,
  svgRef: externalSvgRef,
  children,
  aboveHover,
}: Props) {
  const [hover, setHover] = useState<HoverState | null>(null);
  const internalSvgRef = useRef<SVGSVGElement>(null);
  const svgRef = externalSvgRef ?? internalSvgRef;
  const { plot } = scales;
  const isBubble = series.meta.kind === 'bubble';
  const hoverWidth = maxX !== undefined ? Math.max(0, scales.x(maxX) - plot.x) : plot.w;

  const meanY = useMemo(() => {
    if (isBubble) return null;
    const valid = series.points.filter((p) => Number.isFinite(p.y));
    if (valid.length < 2) return null;
    return valid.reduce((sum, p) => sum + p.y, 0) / valid.length;
  }, [isBubble, series.points]);

  const update = (event: ReactPointerEvent<SVGRectElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - box.left + plot.x;
    const py = event.clientY - box.top + plot.y;

    let next: HoverState | null = null;
    if (isBubble) {
      const point = nearestBubble(series.points, scales, px, py);
      if (point && (maxX === undefined || point.x <= maxX)) {
        next = { point, overlayPoint: null, px: scales.x(point.x), py: scales.yLeft(point.y), overlayY: null };
      }
    } else {
      const targetX = scales.x.invert(px);
      if (maxX === undefined || targetX <= maxX) {
        const point = nearestByX(series.points, targetX);
        if (point && (maxX === undefined || point.x <= maxX)) {
          const overlayPoint = overlaySeries ? nearestByX(overlaySeries.points, point.x) : null;
          next = {
            point,
            overlayPoint,
            px: scales.x(point.x),
            py: scales.yLeft(point.y),
            overlayY: overlayPoint && scales.yRight ? scales.yRight(overlayPoint.y) : null,
          };
        }
      }
    }
    setHover((previous) => (sameHover(previous, next) ? previous : next));
  };

  const clear = () => setHover(null);

  // A resize or reveal-cutoff change moves the data under the pointer: drop the stale tooltip.
  useEffect(() => {
    setHover(null);
  }, [width, height, maxX]);

  // Taps outside the chart (phones) or the pointer leaving the window should dismiss the tooltip too.
  useEffect(() => {
    if (!hover) return;
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (!svgRef.current?.contains(event.target as Node)) setHover(null);
    };
    const onPointerUp = (event: globalThis.PointerEvent) => {
      // Touch: keep the reading briefly so it can be read after the finger lifts.
      if (event.pointerType !== 'mouse') return;
      if (!svgRef.current?.contains(event.target as Node)) setHover(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointerup', onPointerUp);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointerup', onPointerUp);
    };
  }, [hover]);

  let rows: TooltipRow[] = [];
  let title = '';
  let subtitle: string | undefined;
  if (hover) {
    if (isBubble) {
      const { point } = hover;
      title = formatDayFromDecimalYear(point.x);
      subtitle = point.label;
      rows = [
        { label: 'Miss distance', value: `${formatValue(point.y, 'LD')} · ${formatKm(point.y * KM_PER_LD)} km` },
        {
          label: 'Size',
          value: point.size
            ? `${formatSize(point.size)}${point.sizeEstimated ? ' · est. from H' : ''}`
            : 'size unknown',
        },
      ];
    } else {
      title = indexX ? `Row ${Math.round(hover.point.x)}` : String(Math.round(hover.point.x));
      rows = [
        {
          label: series.meta.label,
          value: formatValue(hover.point.y, series.meta.unit),
          color: series.meta.color,
          highlight: birthYear !== null && birthYear !== undefined && birthYear === Math.round(hover.point.x),
        },
      ];
      if (hover.overlayPoint && overlaySeries) {
        rows.push({
          label: overlaySeries.meta.label,
          value: formatValue(hover.overlayPoint.y, overlaySeries.meta.unit),
          color: overlaySeries.meta.color,
        });
      }
      if (sketchPoints && sketchPoints.length > 0) {
        const guess = nearestByX(sketchPoints, hover.point.x);
        if (guess && Math.abs(guess.x - hover.point.x) <= 0.6) {
          rows.push({
            label: 'Your guess',
            value: formatValue(guess.y, series.meta.unit),
            color: '#f59e0b',
          });
        }
      }
      if (meanY !== null) {
        rows.push({
          label: 'vs avg',
          value: formatChange(hover.point.y - meanY, series.meta.unit),
        });
      }
    }
  }

  return (
    <div className="relative h-full w-full">
      <svg
        ref={svgRef}
        width={width}
        height={height}
        className="block select-none"
        role="img"
        aria-label={`${series.meta.label} chart`}
      >
        {children}

        {/* Hover surface: the only element with pointer listeners */}
        <rect
          x={plot.x}
          y={plot.y}
          width={hoverWidth}
          height={plot.h}
          fill="transparent"
          style={{ touchAction: 'pan-y', cursor: isBubble ? 'pointer' : 'crosshair' }}
          onPointerMove={update}
          onPointerDown={update}
          onPointerLeave={clear}
          onPointerCancel={clear}
        />

        {hover && (
          <g pointerEvents="none">
            {!isBubble && (() => {
              const xPillW = Math.max(38, title.length * 6.5 + 12);
              const xPillX = Math.max(plot.x, Math.min(hover.px - xPillW / 2, plot.x + plot.w - xPillW));
              const [yDomLo, yDomHi] = scales.yLeft.domain() as [number, number];
              const ySpan = Math.abs(yDomHi - yDomLo);
              const yText =
                ySpan <= 3
                  ? hover.point.y.toFixed(2)
                  : Math.abs(hover.point.y) >= 100
                    ? String(Math.round(hover.point.y))
                    : hover.point.y.toFixed(1);
              const yPillW = Math.max(34, yText.length * 6.3 + 12);
              const yPillX = Math.max(2, plot.x - 4 - yPillW);
              const yPillY = Math.max(plot.y - 8, Math.min(hover.py - 9, plot.y + plot.h - 10));
              return (
                <>
                  {/* Dual hairline crosshair */}
                  <line
                    x1={hover.px}
                    x2={hover.px}
                    y1={plot.y}
                    y2={plot.y + plot.h}
                    stroke="rgba(255,255,255,0.22)"
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={plot.x}
                    x2={hover.px}
                    y1={hover.py}
                    y2={hover.py}
                    stroke="rgba(255,255,255,0.12)"
                    strokeDasharray="2 4"
                  />

                  {/* Live X-axis pill badge */}
                  <g transform={`translate(${xPillX} ${plot.y + plot.h + 2})`}>
                    <rect
                      x={0}
                      y={0}
                      width={xPillW}
                      height={17}
                      rx={4}
                      fill="#232732"
                      stroke="rgba(255,255,255,0.18)"
                      strokeWidth={1}
                    />
                    <text
                      x={xPillW / 2}
                      y={8.5}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={10}
                      fill="#f2f3f5"
                      className="font-mono tabular-nums"
                    >
                      {title}
                    </text>
                  </g>

                  {/* Live Y-axis pill badge */}
                  <g transform={`translate(${yPillX} ${yPillY})`}>
                    <rect
                      x={0}
                      y={0}
                      width={yPillW}
                      height={18}
                      rx={4}
                      fill="#232732"
                      stroke={series.meta.color}
                      strokeOpacity={0.55}
                      strokeWidth={1}
                    />
                    <text
                      x={yPillW / 2}
                      y={9}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={10}
                      fill="#f2f3f5"
                      className="font-mono tabular-nums"
                    >
                      {yText}
                    </text>
                  </g>
                </>
              );
            })()}
            {hover.overlayY !== null && overlaySeries && (
              <circle cx={hover.px} cy={hover.overlayY} r={3.5} fill="#f2f3f5" stroke={overlaySeries.meta.color} strokeWidth={2} />
            )}
            {isBubble ? (
              <circle
                cx={hover.px}
                cy={hover.py}
                r={bubbleRadius(scales, hover.point.size) + 1.5}
                fill="none"
                stroke="#f2f3f5"
                strokeWidth={1.5}
              />
            ) : (
              <>
                <circle
                  cx={hover.px}
                  cy={hover.py}
                  r={10}
                  fill={series.meta.color}
                  fillOpacity={0.18}
                />
                <circle
                  cx={hover.px}
                  cy={hover.py}
                  r={4}
                  fill="#f2f3f5"
                  stroke={series.meta.color}
                  strokeWidth={2}
                />
              </>
            )}
          </g>
        )}

        {aboveHover}
      </svg>

      {hover && rows.length > 0 && (
        <Tooltip
          title={title}
          subtitle={subtitle}
          rows={rows}
          x={hover.px}
          y={hover.py}
          chartWidth={width}
          compact={compact}
        />
      )}
    </div>
  );
}

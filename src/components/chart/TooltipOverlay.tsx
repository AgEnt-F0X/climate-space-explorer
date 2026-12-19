import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import type { DataPoint, Series } from '../../../shared/types';
import { formatDayFromDecimalYear } from '../../datasets/dateMath';
import { bubbleRadius, formatValue, nearestBubble, nearestByX, type Scales } from '../../utils/chartMath';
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
          highlight: birthYear !== null && birthYear !== undefined && birthYear === Math.round(hover.point.x),
        },
      ];
      if (hover.overlayPoint && overlaySeries) {
        rows.push({ label: overlaySeries.meta.label, value: formatValue(hover.overlayPoint.y, overlaySeries.meta.unit) });
      }
      if (sketchPoints && sketchPoints.length > 0) {
        const guess = nearestByX(sketchPoints, hover.point.x);
        if (guess && Math.abs(guess.x - hover.point.x) <= 0.6) {
          rows.push({ label: 'Your guess', value: formatValue(guess.y, series.meta.unit) });
        }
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
            {!isBubble && (
              <line
                x1={hover.px}
                x2={hover.px}
                y1={plot.y}
                y2={plot.y + plot.h}
                stroke="#f1f5f9"
                strokeOpacity={0.35}
              />
            )}
            {hover.overlayY !== null && overlaySeries && (
              <circle cx={hover.px} cy={hover.overlayY} r={4} fill={overlaySeries.meta.color} stroke="#060b14" strokeWidth={2} />
            )}
            <circle
              cx={hover.px}
              cy={hover.py}
              r={isBubble ? bubbleRadius(scales, hover.point.size) + 1.5 : 4.5}
              fill={isBubble ? 'none' : '#f1f5f9'}
              stroke={isBubble ? '#f1f5f9' : '#060b14'}
              strokeWidth={1.5}
            />
          </g>
        )}

        {aboveHover}
      </svg>

      {hover && rows.length > 0 && (
        <Tooltip title={title} subtitle={subtitle} rows={rows} x={hover.px} y={hover.py} chartWidth={width} />
      )}
    </div>
  );
}

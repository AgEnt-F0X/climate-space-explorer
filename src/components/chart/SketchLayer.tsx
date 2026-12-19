import { useId, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import type { DataPoint, ScienceDataset } from '../../../shared/types';
import { linePath, type Scales } from '../../utils/chartMath';

interface Props {
  svgRef: RefObject<SVGSVGElement | null>;
  dataset: ScienceDataset;
  scales: Scales;
  rawPoints: DataPoint[];
  alignedPoints: DataPoint[];
  revealed: boolean;
  onStartStroke: (point: DataPoint) => void;
  onAppendPoint: (point: DataPoint) => void;
  onEndStroke: () => void;
}

const MIN_PX_STEP = 2;

/**
 * Hidden-zone canvas for Draw It First.
 * Maps pointer coordinates strictly through `svg.getBoundingClientRect()` and the chart's d3 scales,
 * clamped to `[revealCutoff, endYear]` and the active y-domain so strokes stay inside the hidden zone.
 */
export function SketchLayer({
  svgRef,
  dataset,
  scales,
  rawPoints,
  alignedPoints,
  revealed,
  onStartStroke,
  onAppendPoint,
  onEndStroke,
}: Props) {
  const lastClientRef = useRef<{ x: number; y: number } | null>(null);
  const hatchId = `${useId().replace(/:/g, '')}-hatch`;
  const { plot, x, yLeft } = scales;

  const cutoff = dataset.revealCutoff;
  const endYear = dataset.endYear;
  const cutoffX = x(cutoff);
  const rightX = x(endYear);
  const zoneWidth = Math.max(0, rightX - cutoffX);
  const [yMin, yMax] = yLeft.domain() as [number, number];
  const [xDomainMin] = x.domain() as [number, number];
  const minDrawX = Math.max(cutoff, xDomainMin);

  const toClampedDataPoint = (event: ReactPointerEvent<SVGRectElement>): DataPoint | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const px = ((event.clientX - rect.left) / rect.width) * scales.width;
    const py = ((event.clientY - rect.top) / rect.height) * scales.height;

    const rawX = x.invert(px);
    const rawY = yLeft.invert(py);
    const clampedX = Math.min(endYear, Math.max(minDrawX, rawX));
    const clampedY = Math.min(yMax, Math.max(yMin, rawY));
    return { x: clampedX, y: clampedY };
  };

  const handlePointerDown = (event: ReactPointerEvent<SVGRectElement>) => {
    if (revealed) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    lastClientRef.current = { x: event.clientX, y: event.clientY };
    const pt = toClampedDataPoint(event);
    if (pt) onStartStroke(pt);
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGRectElement>) => {
    if (revealed || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const prev = lastClientRef.current;
    if (prev) {
      const dist = Math.hypot(event.clientX - prev.x, event.clientY - prev.y);
      if (dist < MIN_PX_STEP) return;
    }
    lastClientRef.current = { x: event.clientX, y: event.clientY };
    const pt = toClampedDataPoint(event);
    if (pt) onAppendPoint(pt);
  };

  const handlePointerUp = (event: ReactPointerEvent<SVGRectElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    lastClientRef.current = null;
    onEndStroke();
  };

  // Sort raw points by x for a clean monotonic dashed comparison path after reveal
  const sortedSketch = revealed
    ? [...alignedPoints].sort((a, b) => a.x - b.x)
    : rawPoints;
  const sketchPath = linePath(sortedSketch, x, yLeft);
  const tip = rawPoints.length > 0 ? rawPoints[rawPoints.length - 1] : null;
  const hiddenStartYear = cutoff + 1;
  const zoneMidX = cutoffX + zoneWidth / 2;

  return (
    <g data-layer="sketch">
      <defs>
        <pattern id={hatchId} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="10" stroke="#38bdf8" strokeOpacity="0.16" strokeWidth="1.2" />
        </pattern>
      </defs>

      {/* Hidden-zone background shading + telemetry diagonal hatch */}
      {zoneWidth > 0 && (
        <>
          <rect
            x={cutoffX}
            y={plot.y}
            width={zoneWidth}
            height={plot.h}
            fill="#38bdf8"
            fillOpacity={revealed ? 0.02 : 0.05}
            pointerEvents="none"
          />
          {!revealed && (
            <rect
              x={cutoffX}
              y={plot.y}
              width={zoneWidth}
              height={plot.h}
              fill={`url(#${hatchId})`}
              pointerEvents="none"
            />
          )}
        </>
      )}

      {/* Cutoff boundary divider */}
      <line
        x1={cutoffX}
        x2={cutoffX}
        y1={plot.y}
        y2={plot.y + plot.h}
        stroke="#38bdf8"
        strokeOpacity={0.75}
        strokeDasharray="4 4"
        strokeWidth={1.5}
        pointerEvents="none"
      />

      {/* Pre-reveal prompt label inside the hidden zone */}
      {!revealed && zoneWidth > 90 && (
        <g pointerEvents="none">
          <text
            x={zoneMidX}
            y={plot.y + 24}
            textAnchor="middle"
            fontSize={10}
            fontWeight={600}
            className="fill-accent font-mono tracking-widest uppercase"
          >
            SKETCH YOUR PREDICTION →
          </text>
          {rawPoints.length === 0 && (
            <text
              x={zoneMidX}
              y={plot.y + 42}
              textAnchor="middle"
              fontSize={11}
              fill="#8a99b5"
              className="font-mono"
            >
              {hiddenStartYear}–{endYear}
            </text>
          )}
        </g>
      )}

      {/* User's drawn curve */}
      {sketchPath && (
        <path
          d={sketchPath}
          fill="none"
          stroke="#f59e0b"
          strokeWidth={revealed ? 2.25 : 2.75}
          strokeDasharray={revealed ? '6 4' : undefined}
          strokeLinejoin="round"
          strokeLinecap="round"
          pointerEvents="none"
        />
      )}

      {/* Active drawing tip marker */}
      {!revealed && tip && (
        <circle
          cx={x(tip.x)}
          cy={yLeft(tip.y)}
          r={4.5}
          fill="#f59e0b"
          stroke="#060b14"
          strokeWidth={2}
          pointerEvents="none"
        />
      )}

      {/* Interactive drawing surface covering the hidden zone (active until reveal) */}
      {!revealed && zoneWidth > 0 && (
        <rect
          x={cutoffX}
          y={plot.y}
          width={zoneWidth}
          height={plot.h}
          fill="transparent"
          style={{ touchAction: 'none', cursor: 'crosshair' }}
          aria-label={`Draw your guess from ${hiddenStartYear} to ${endYear}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
      )}
    </g>
  );
}

import { useMemo, useRef } from 'react';
import { scaleLinear, scaleSqrt } from 'd3-scale';
import type { DataPoint, ScienceDataset } from '../../../shared/types';
import { getSeries, resolvePins } from '../../datasets/registry';
import { useElementSize } from '../../hooks/useElementSize';
import { useScales } from '../../hooks/useScales';
import type { ChartMode, SketchController } from '../../hooks/useSketch';
import { BUBBLE_RADIUS, type Scales } from '../../utils/chartMath';
import { Axes } from './Axes';
import { BirthYearMarker } from './BirthYearMarker';
import { BubbleChart } from './BubbleChart';
import { LineChart } from './LineChart';
import { PinLayer } from './PinLayer';
import { RevealLayer } from './RevealLayer';
import { SketchLayer } from './SketchLayer';
import { TooltipOverlay } from './TooltipOverlay';

const NO_POINTS: DataPoint[] = [];

interface Props {
  dataset: ScienceDataset;
  birthYear: number | null;
  mode: ChartMode;
  sketch: SketchController;
  /** Compact 132px live preview inside the bottom Observatory Telemetry Dock. */
  compact?: boolean;
}

function buildCompactScales(
  width: number,
  height: number,
  points: DataPoint[],
  kind: 'line' | 'bubble',
  overlayPoints?: DataPoint[],
): Scales | null {
  if (width < 60 || height < 50 || points.length === 0) return null;
  const hasRight = Boolean(overlayPoints && overlayPoints.length > 0);
  const top = 10;
  const bottom = 26;
  const left = 48;
  const right = hasRight ? 40 : 14;
  const plot = { x: left, y: top, w: width - left - right, h: height - top - bottom };
  if (plot.w < 10 || plot.h < 10) return null;

  const xs = points.filter((p) => Number.isFinite(p.x)).map((p) => p.x);
  let xMin = Math.floor(Math.min(...xs));
  let xMax = Math.ceil(Math.max(...xs));
  if (xMin === xMax) {
    xMin -= 0.5;
    xMax += 0.5;
  }
  const yBottom = plot.y + plot.h;
  const x = scaleLinear().domain([xMin, xMax]).range([plot.x, plot.x + plot.w]).clamp(true);

  const vals = points.map((p) => p.y).filter((v) => Number.isFinite(v));
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  if (kind === 'bubble') {
    min = 0;
    if (max <= 0) max = 1;
  } else {
    if (max - min < 1e-9) {
      min -= Math.max(1, Math.abs(min) * 0.5);
      max += Math.max(1, Math.abs(max) * 0.5);
    }
    const pad = (max - min) * 0.1;
    const startsNearZero = min >= 0 && min < 0.15 * max;
    min = startsNearZero ? 0 : min - pad;
    max += pad;
  }
  const yLeft = scaleLinear().domain([min, max]).nice(3).range([yBottom, plot.y]).clamp(true);

  let yRight = null;
  if (hasRight && overlayPoints) {
    const ov = overlayPoints.map((p) => p.y).filter((v) => Number.isFinite(v));
    let oMin = Math.min(...ov);
    let oMax = Math.max(...ov);
    if (oMin >= 0 && oMin < 0.15 * oMax) oMin = 0;
    yRight = scaleLinear().domain([oMin, oMax]).nice(3).range([yBottom, plot.y]).clamp(true);
  }

  let r = null;
  if (kind === 'bubble') {
    const sizes = points.map((p) => p.size).filter((s): s is number => typeof s === 'number' && s > 0);
    if (sizes.length > 0) {
      const lo = Math.min(...sizes);
      const hi = Math.max(...sizes);
      r = scaleSqrt()
        .domain(lo === hi ? [lo / 2, hi * 2] : [lo, hi])
        .range([2.5, Math.min(11, BUBBLE_RADIUS[1])])
        .clamp(true);
    }
  }

  return { width, height, plot, x, yLeft, yRight, r };
}

/**
 * Hosts the chart: measures its container, builds the scales and lays out the layers in
 * paint order — static data (memoized) → reveal/sketch layers → hover surface → pins.
 * Zero CSS 3D transforms or backdrop-filter are ever applied above this SVG.
 */
export function ChartCanvas({ dataset, birthYear, mode, sketch, compact = false }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const size = useElementSize(containerRef);

  const active = getSeries(dataset, dataset.activeSeriesId);
  const isDrawMode = !compact && mode === 'draw' && active?.meta.kind === 'line';
  // Spoiler mask is active whenever Draw It First has not revealed yet.
  const revealCutoff = isDrawMode && !sketch.revealed ? dataset.revealCutoff : undefined;
  const overlay = getSeries(dataset, dataset.overlaySeriesId);
  const points = active?.points ?? NO_POINTS;
  const overlayPoints = useMemo(() => overlay?.points, [overlay]);

  const visibleSeries = useMemo(() => {
    if (!active || revealCutoff === undefined) return active;
    return {
      ...active,
      points: active.points.filter((p) => p.x <= revealCutoff),
    };
  }, [active, revealCutoff]);

  const visibleOverlay = useMemo(() => {
    if (!overlay || revealCutoff === undefined) return overlay;
    return {
      ...overlay,
      points: overlay.points.filter((p) => p.x <= revealCutoff),
    };
  }, [overlay, revealCutoff]);

  const fullScales = useScales({
    size,
    points,
    kind: active?.meta.kind ?? 'line',
    overlayPoints,
  });

  const compactScales = useMemo(
    () =>
      compact
        ? buildCompactScales(size.width, size.height, points, active?.meta.kind ?? 'line', overlayPoints)
        : null,
    [compact, size.width, size.height, points, active?.meta.kind, overlayPoints],
  );

  const scales = compact ? compactScales : fullScales;

  const pins = useMemo(() => {
    if (compact) return [];
    const resolved = resolvePins(dataset).filter(
      (entry) => entry.pin.seriesId === dataset.activeSeriesId || entry.pin.seriesId === dataset.overlaySeriesId,
    );
    return revealCutoff !== undefined ? resolved.filter((entry) => entry.pin.x <= revealCutoff) : resolved;
  }, [compact, dataset, revealCutoff]);

  const markerYear =
    !compact &&
    birthYear !== null &&
    birthYear >= dataset.startYear &&
    birthYear <= (revealCutoff ?? dataset.endYear) &&
    points.some((point) => Math.round(point.x) === birthYear)
      ? birthYear
      : null;

  return (
    <div ref={containerRef} className={`relative h-full w-full select-none ${compact ? 'min-h-[96px]' : 'min-h-[240px]'}`}>
      {active && scales ? (
        <TooltipOverlay
          width={scales.width}
          height={scales.height}
          scales={scales}
          series={visibleSeries ?? active}
          overlaySeries={visibleOverlay}
          birthYear={markerYear}
          maxX={revealCutoff}
          sketchPoints={isDrawMode && sketch.revealed ? sketch.alignedPoints : undefined}
          indexX={dataset.xUnit === 'index'}
          compact={compact}
          svgRef={svgRef}
          aboveHover={
            pins.length > 0 ? (
              <PinLayer
                pins={pins}
                scales={scales}
                chartWidth={scales.width}
                chartHeight={scales.height}
                overlaySeriesId={dataset.overlaySeriesId}
                portalHost={containerRef.current}
              />
            ) : undefined
          }
        >
          <Axes
            scales={scales}
            leftLabel={active.meta.unitLong}
            rightLabel={overlay?.meta.unitLong}
            xLabel={dataset.xUnit === 'index' ? 'Row number' : 'Year'}
            compact={compact}
          />
          {active.meta.kind === 'bubble' ? (
            <BubbleChart series={active} scales={scales} />
          ) : (
            <LineChart
              series={active}
              overlaySeries={overlay}
              scales={scales}
              maxX={isDrawMode ? dataset.revealCutoff : undefined}
              compact={compact}
            />
          )}
          {markerYear !== null && <BirthYearMarker year={markerYear} scales={scales} />}
          {isDrawMode && sketch.revealed && (
            <RevealLayer
              dataset={dataset}
              series={active}
              overlaySeries={overlay}
              scales={scales}
              alignedPoints={sketch.alignedPoints}
              actualHidden={sketch.actualHidden}
              revealedLinePoints={sketch.revealedLinePoints}
              result={sketch.result}
            />
          )}
          {isDrawMode && (
            <SketchLayer
              svgRef={svgRef}
              dataset={dataset}
              scales={scales}
              rawPoints={sketch.rawPoints}
              alignedPoints={sketch.alignedPoints}
              revealed={sketch.revealed}
              onStartStroke={sketch.startStroke}
              onAppendPoint={sketch.appendPoint}
              onEndStroke={sketch.endStroke}
            />
          )}
        </TooltipOverlay>
      ) : (
        <div className="flex h-full items-center justify-center font-mono text-[11px] text-muted">
          Initializing telemetry…
        </div>
      )}
    </div>
  );
}

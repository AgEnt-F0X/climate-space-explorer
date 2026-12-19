import { useMemo, useRef } from 'react';
import type { DataPoint, ScienceDataset } from '../../../shared/types';
import { getSeries, resolvePins } from '../../datasets/registry';
import { useElementSize } from '../../hooks/useElementSize';
import { useScales } from '../../hooks/useScales';
import type { ChartMode, SketchController } from '../../hooks/useSketch';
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
}

/**
 * Hosts the chart: measures its container, builds the scales and lays out the layers in
 * paint order — static data (memoized) → reveal/sketch layers → hover surface → pins.
 * `useScales` returns null until the container has a real size, so no SVG path is ever built
 * from a 0×0 measurement.
 */
export function ChartCanvas({ dataset, birthYear, mode, sketch }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const size = useElementSize(containerRef);

  const active = getSeries(dataset, dataset.activeSeriesId);
  const isDrawMode = mode === 'draw' && active?.meta.kind === 'line';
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

  const scales = useScales({
    size,
    points,
    kind: active?.meta.kind ?? 'line',
    overlayPoints,
  });

  const pins = useMemo(() => {
    const resolved = resolvePins(dataset).filter(
      (entry) => entry.pin.seriesId === dataset.activeSeriesId || entry.pin.seriesId === dataset.overlaySeriesId,
    );
    return revealCutoff !== undefined ? resolved.filter((entry) => entry.pin.x <= revealCutoff) : resolved;
  }, [dataset, revealCutoff]);

  const markerYear =
    birthYear !== null &&
    birthYear >= dataset.startYear &&
    birthYear <= (revealCutoff ?? dataset.endYear) &&
    points.some((point) => Math.round(point.x) === birthYear)
      ? birthYear
      : null;

  return (
    <div ref={containerRef} className="relative h-full min-h-[240px] w-full select-none">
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
          />
          {active.meta.kind === 'bubble' ? (
            <BubbleChart series={active} scales={scales} />
          ) : (
            <LineChart
              series={active}
              overlaySeries={overlay}
              scales={scales}
              maxX={isDrawMode ? dataset.revealCutoff : undefined}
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
        <div className="flex h-full items-center justify-center text-sm text-muted">Preparing the chart…</div>
      )}
    </div>
  );
}

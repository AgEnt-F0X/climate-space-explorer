import { useMemo, useRef } from 'react';
import type { DataPoint, ScienceDataset } from '../../../shared/types';
import { getSeries, resolvePins } from '../../datasets/registry';
import { useElementSize } from '../../hooks/useElementSize';
import { useScales } from '../../hooks/useScales';
import { Axes } from './Axes';
import { BirthYearMarker } from './BirthYearMarker';
import { BubbleChart } from './BubbleChart';
import { LineChart } from './LineChart';
import { PinLayer } from './PinLayer';
import { TooltipOverlay } from './TooltipOverlay';

const NO_POINTS: DataPoint[] = [];

interface Props {
  dataset: ScienceDataset;
  birthYear: number | null;
}

/**
 * Hosts the chart: measures its container, builds the scales and lays out the layers in
 * paint order — static data (memoized) → hover surface → pins. `useScales` returns null until
 * the container has a real size, so no SVG path is ever built from a 0×0 measurement.
 */
export function ChartCanvas({ dataset, birthYear }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const size = useElementSize(containerRef);

  const active = getSeries(dataset, dataset.activeSeriesId);
  const overlay = getSeries(dataset, dataset.overlaySeriesId);
  const points = active?.points ?? NO_POINTS;
  const overlayPoints = useMemo(() => overlay?.points, [overlay]);

  const scales = useScales({
    size,
    points,
    kind: active?.meta.kind ?? 'line',
    overlayPoints,
  });

  const pins = useMemo(
    () =>
      resolvePins(dataset).filter(
        (entry) => entry.pin.seriesId === dataset.activeSeriesId || entry.pin.seriesId === dataset.overlaySeriesId,
      ),
    [dataset],
  );

  const markerYear =
    birthYear !== null &&
    birthYear >= dataset.startYear &&
    birthYear <= dataset.endYear &&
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
          series={active}
          overlaySeries={overlay}
          birthYear={birthYear}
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
          />
          {active.meta.kind === 'bubble' ? (
            <BubbleChart series={active} scales={scales} />
          ) : (
            <LineChart series={active} overlaySeries={overlay} scales={scales} />
          )}
          {markerYear !== null && <BirthYearMarker year={markerYear} scales={scales} />}
        </TooltipOverlay>
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-muted">Preparing the chart…</div>
      )}
    </div>
  );
}

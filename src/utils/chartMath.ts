/**
 * Chart geometry: scales, SVG path builders, nearest-point lookup and number formatting.
 * Pure functions only (tested in src/test/chartMath.test.ts); React lives in the components.
 */
import { scaleLinear, scaleSqrt } from 'd3-scale';
import type { ScaleLinear, ScalePower } from 'd3-scale';
import type { DataPoint, SeriesKind } from '../../shared/types';

export interface PlotRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Scales {
  width: number;
  height: number;
  plot: PlotRect;
  x: ScaleLinear<number, number>;
  yLeft: ScaleLinear<number, number>;
  /** Dual-layer overlay (right axis), when present. */
  yRight: ScaleLinear<number, number> | null;
  /** Bubble radius in px (area ∝ diameter), for bubble series. */
  r: ScalePower<number, number> | null;
}

export interface ScaleInput {
  width: number;
  height: number;
  points: DataPoint[];
  kind: SeriesKind;
  overlayPoints?: DataPoint[];
}

/** Below this size there is nothing sensible to draw (ResizeObserver reports 0 on first mount). */
export const MIN_CHART_SIZE = 60;
export const BUBBLE_RADIUS: readonly [number, number] = [4, 22];

// Top margin leaves two bands above the plot: axis unit labels, then the "Born YYYY" pill.
const MARGIN = { top: 46, bottom: 34, left: 52 };
const RIGHT_AXIS_WIDTH = 48;

const round1 = (value: number): number => Math.round(value * 10) / 10;

function leftDomain(values: number[], kind: SeriesKind): [number, number] {
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];

  if (kind === 'bubble') {
    // Miss distance: 0 (Earth's centre) at the bottom, so a lower bubble is a closer pass.
    min = 0;
    if (max <= 0) max = 1;
    return [min, max];
  }

  if (max - min < 1e-9) {
    min -= Math.max(1, Math.abs(min) * 0.5);
    max += Math.max(1, Math.abs(max) * 0.5);
  }
  const pad = (max - min) * 0.08;
  // Count-like series (sunspots, approaches) start near zero: floor them at zero instead of
  // padding into negative values. Series far from zero (CO₂, temperatures) keep the breathing room.
  const startsNearZero = min >= 0 && min < 0.15 * max;
  return [startsNearZero ? 0 : min - pad, max + pad];
}

/**
 * Builds every scale the chart needs from one place, so the data layers, the sketch layer and
 * the pointer overlay always agree on pixel positions. Returns null when there is nothing to draw.
 */
export function buildScales(input: ScaleInput): Scales | null {
  const { width, height, points, kind } = input;
  const overlayPoints = input.overlayPoints ?? [];
  if (width < MIN_CHART_SIZE || height < MIN_CHART_SIZE) return null;
  if (points.length === 0) return null;

  const hasRightAxis = overlayPoints.length > 0;
  const plot: PlotRect = {
    x: MARGIN.left,
    y: MARGIN.top,
    w: width - MARGIN.left - (hasRightAxis ? RIGHT_AXIS_WIDTH + 10 : 18),
    h: height - MARGIN.top - MARGIN.bottom,
  };
  if (plot.w < 10 || plot.h < 10) return null;

  const xs = points.filter((p) => Number.isFinite(p.x)).map((p) => p.x);
  let xMin = Math.floor(Math.min(...xs));
  let xMax = Math.ceil(Math.max(...xs));
  if (xMin === xMax) {
    xMin -= 0.5;
    xMax += 0.5;
  }
  const bottom = plot.y + plot.h;
  const x = scaleLinear().domain([xMin, xMax]).range([plot.x, plot.x + plot.w]).clamp(true);

  const values = points.map((p) => p.y).filter((v) => Number.isFinite(v));
  const yLeft = scaleLinear().domain(leftDomain(values, kind)).nice().range([bottom, plot.y]).clamp(true);

  let yRight: ScaleLinear<number, number> | null = null;
  if (hasRightAxis) {
    const overlayValues = overlayPoints.map((p) => p.y).filter((v) => Number.isFinite(v));
    yRight = scaleLinear().domain(leftDomain(overlayValues, 'line')).nice().range([bottom, plot.y]).clamp(true);
  }

  let r: ScalePower<number, number> | null = null;
  if (kind === 'bubble') {
    const sizes = points.map((p) => p.size).filter((size): size is number => typeof size === 'number' && size > 0);
    if (sizes.length > 0) {
      const lo = Math.min(...sizes);
      const hi = Math.max(...sizes);
      r = scaleSqrt()
        .domain(lo === hi ? [lo / 2, hi * 2] : [lo, hi])
        .range([...BUBBLE_RADIUS])
        .clamp(true);
    }
  }

  return { width, height, plot, x, yLeft, yRight, r };
}

/** Radius in px for a bubble; unknown sizes get the minimum. */
export function bubbleRadius(scales: Scales, size: number | null | undefined): number {
  if (!scales.r || typeof size !== 'number' || !(size > 0)) return BUBBLE_RADIUS[0];
  return round1(scales.r(size));
}

/** "M x y L x y …" — straight segments only, so the curve never invents shape. */
export function linePath(points: DataPoint[], x: (v: number) => number, y: (v: number) => number): string {
  let d = '';
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    d += `${d ? 'L' : 'M'}${round1(x(point.x))} ${round1(y(point.y))}`;
  }
  return d;
}

/** Area between the line and `baseY` (the bottom of the plot). */
export function areaPath(points: DataPoint[], x: (v: number) => number, y: (v: number) => number, baseY: number): string {
  const usable = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const line = linePath(usable, x, y);
  if (!line) return '';
  const first = usable[0];
  const last = usable[usable.length - 1];
  const base = round1(baseY);
  return `${line}L${round1(x(last.x))} ${base}L${round1(x(first.x))} ${base}Z`;
}

/** Point whose x is closest to `x0` in a series sorted by x (binary search). */
export function nearestByX(points: DataPoint[], x0: number): DataPoint | null {
  if (points.length === 0) return null;
  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].x <= x0) lo = mid;
    else hi = mid;
  }
  const pick = Math.abs(points[lo].x - x0) <= Math.abs(points[hi].x - x0) ? points[lo] : points[hi];
  return Number.isFinite(pick.x) && Number.isFinite(pick.y) ? pick : null;
}

/**
 * Bubble whose edge is nearest to a pixel position, within `maxPx`. One cheap pass over the
 * series (≈8k distance checks per pointer move), with no per-bubble event handlers.
 */
export function nearestBubble(
  points: DataPoint[],
  scales: Scales,
  px: number,
  py: number,
  maxPx = 10,
): DataPoint | null {
  let best: DataPoint | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  const reach = maxPx + BUBBLE_RADIUS[1];

  for (const point of points) {
    const dx = scales.x(point.x) - px;
    if (Math.abs(dx) > reach) continue;
    const dy = scales.yLeft(point.y) - py;
    if (Math.abs(dy) > reach) continue;
    const distance = Math.sqrt(dx * dx + dy * dy) - bubbleRadius(scales, point.size);
    if (distance < bestDistance) {
      best = point;
      bestDistance = distance;
    }
  }
  return best && bestDistance <= maxPx ? best : null;
}

const decimalsFor = (unit: string, digits?: number): number =>
  digits ?? (unit === '°C anomaly' || unit === '°C' ? 2 : unit === 'ppm' ? 2 : unit === 'LD' ? 3 : 1);

/** Value without any sign, with its unit. */
function magnitude(value: number, unit: string, digits?: number): string {
  const fixed = Math.abs(value).toFixed(decimalsFor(unit, digits));
  if (unit === '°C' || unit === '°C anomaly') return `${fixed} °C`;
  if (unit === 'ppm') return `${fixed} ppm`;
  if (unit === 'LD') return `${fixed} LD`;
  if (unit === 'approaches') return `${Math.round(Math.abs(value))}`;
  if (unit === 'sunspots') return `${fixed}`;
  return `${fixed} ${unit}`.trim();
}

/** Formats a value with its unit, the way it is shown in tooltips and cards. Anomalies always carry a sign. */
export function formatValue(value: number, unit: string, digits?: number): string {
  const body = magnitude(value, unit, digits);
  if (unit !== '°C anomaly') return body;
  return value > 0 ? `+${body}` : value < 0 ? `−${body}` : body;
}

/** Signed change, always showing the direction. */
export function formatChange(value: number, unit: string, digits?: number): string {
  return `${value >= 0 ? '+' : '−'}${magnitude(value, unit, digits)}`;
}

export function formatYear(x: number): string {
  return String(Math.floor(x));
}

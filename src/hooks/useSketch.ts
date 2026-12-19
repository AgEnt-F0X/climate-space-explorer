import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DataPoint, ScienceDataset, Series, SketchResult } from '../../shared/types';
import { resolvePins } from '../datasets/registry';
import { scoreUserSketch } from '../utils/statsEngine';

export type ChartMode = 'explore' | 'draw';

/**
 * Converts a freehand pointer trail into clean monotonic per-year DataPoints aligned to the
 * hidden zone, flagging sketches that covered less than 25% of the hidden span.
 */
export function normalizeSketchToYears(
  raw: DataPoint[],
  actualHidden: DataPoint[],
): { aligned: DataPoint[]; shortSketch: boolean } {
  if (raw.length === 0 || actualHidden.length === 0) {
    return { aligned: [], shortSketch: true };
  }
  const sorted = [...raw].sort((a, b) => a.x - b.x);
  const spanCovered =
    (sorted[sorted.length - 1].x - sorted[0].x) /
    Math.max(1, actualHidden[actualHidden.length - 1].x - actualHidden[0].x);

  const aligned: DataPoint[] = actualHidden.map((target) => {
    // Clamp/flat-extend ends if user stopped drawing early
    if (target.x <= sorted[0].x) return { x: target.x, y: sorted[0].y };
    if (target.x >= sorted[sorted.length - 1].x) {
      return { x: target.x, y: sorted[sorted.length - 1].y };
    }
    // Linear interpolation between bracketing drawn points
    let lo = 0;
    let hi = sorted.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid].x <= target.x) lo = mid;
      else hi = mid;
    }
    const p0 = sorted[lo];
    const p1 = sorted[hi];
    const t = p1.x === p0.x ? 0 : (target.x - p0.x) / (p1.x - p0.x);
    return { x: target.x, y: p0.y + t * (p1.y - p0.y) };
  });

  return { aligned, shortSketch: spanCovered < 0.25 };
}

/**
 * Slices every series and pin in `dataset` to `x <= hideAfter` so spoiler-masked views
 * (KPIs, captions, anomaly pins, and `/api/explain`) structurally cannot access hidden years.
 */
export function maskDatasetForReveal(dataset: ScienceDataset, hideAfter: number | null): ScienceDataset {
  if (hideAfter === null) return dataset;
  const visiblePins = resolvePins(dataset)
    .filter((entry) => entry.pin.x <= hideAfter)
    .map((entry) => entry.pin);
  return {
    ...dataset,
    endYear: Math.min(dataset.endYear, hideAfter),
    series: dataset.series.map((series) => ({
      ...series,
      points: series.points.filter((p) => p.x <= hideAfter),
    })),
    pins: visiblePins,
  };
}

export interface GapPolygon {
  direction: 'over' | 'under';
  points: string;
}

/**
 * Splits the region between the user's sketch and the real curve wherever the two cross,
 * producing simple non-self-intersecting SVG polygons shaded by over- vs under-estimation.
 */
export function buildGapPolygons(aligned: DataPoint[], actual: DataPoint[]): GapPolygon[] {
  const n = Math.min(aligned.length, actual.length);
  if (n < 2) return [];

  const round1 = (v: number) => Math.round(v * 10) / 10;
  const fmt = (x: number, y: number) => `${round1(x)} ${round1(y)}`;

  interface Vertex {
    x: number;
    userY: number;
    actualY: number;
  }

  const polygons: GapPolygon[] = [];
  let segment: Vertex[] = [];
  let sign: number = 0;

  const flush = (dir: number) => {
    if (segment.length < 2 || dir === 0) {
      segment = [];
      return;
    }
    const topEdge = segment.map((v) => fmt(v.x, v.userY)).join(' ');
    const bottomEdge = [...segment]
      .reverse()
      .map((v) => fmt(v.x, v.actualY))
      .join(' ');
    polygons.push({
      direction: dir > 0 ? 'over' : 'under',
      points: `${topEdge} ${bottomEdge}`,
    });
    segment = [];
  };

  for (let i = 0; i < n; i += 1) {
    const u = aligned[i];
    const a = actual[i];
    const diff = u.y - a.y;
    const curSign = Math.abs(diff) < 1e-9 ? 0 : Math.sign(diff);

    if (i === 0) {
      sign = curSign;
      segment = [{ x: u.x, userY: u.y, actualY: a.y }];
      continue;
    }

    const prev = segment[segment.length - 1] ?? { x: u.x, userY: u.y, actualY: a.y };
    if (sign !== 0 && curSign !== 0 && curSign !== sign) {
      // Exact linear crossing point between prev and current
      const prevDiff = prev.userY - prev.actualY;
      const denom = prevDiff - diff;
      const t = denom === 0 ? 0.5 : Math.min(1, Math.max(0, prevDiff / denom));
      const crossX = prev.x + t * (u.x - prev.x);
      const crossY = prev.userY + t * (u.y - prev.userY);
      segment.push({ x: crossX, userY: crossY, actualY: crossY });
      flush(sign);
      segment = [{ x: crossX, userY: crossY, actualY: crossY }, { x: u.x, userY: u.y, actualY: a.y }];
      sign = curSign;
    } else {
      if (sign === 0 && curSign !== 0) sign = curSign;
      segment.push({ x: u.x, userY: u.y, actualY: a.y });
    }
  }

  flush(sign);
  return polygons;
}

export interface UseSketchOptions {
  dataset: ScienceDataset;
  activeSeries: Series | undefined;
  active: boolean;
}

export interface SketchController {
  rawPoints: DataPoint[];
  alignedPoints: DataPoint[];
  actualHidden: DataPoint[];
  /** Hidden real curve prefixed with the last visible point so the revealed stroke connects cleanly. */
  revealedLinePoints: DataPoint[];
  revealed: boolean;
  shortSketch: boolean;
  result: SketchResult | null;
  canReveal: boolean;
  startStroke: (point: DataPoint) => void;
  appendPoint: (point: DataPoint) => void;
  endStroke: () => void;
  clearSketch: () => void;
  reveal: () => void;
}

export function useSketch({ dataset, activeSeries, active }: UseSketchOptions): SketchController {
  const [rawPoints, setRawPoints] = useState<DataPoint[]>([]);
  const [revealed, setRevealed] = useState(false);
  const drawingRef = useRef(false);

  const resetKey = `${dataset.id}|${dataset.activeSeriesId}|${dataset.place?.name ?? ''}|${dataset.revealCutoff}`;

  // Clear sketch state whenever the user switches dataset, toggles Temp/CO₂, or changes city.
  useEffect(() => {
    drawingRef.current = false;
    setRawPoints([]);
    setRevealed(false);
  }, [resetKey]);

  useEffect(() => {
    if (!active) {
      drawingRef.current = false;
    }
  }, [active]);

  const actualHidden = useMemo(() => {
    if (!activeSeries) return [];
    return activeSeries.points
      .filter((p) => p.x > dataset.revealCutoff && Number.isFinite(p.x) && Number.isFinite(p.y))
      .sort((a, b) => a.x - b.x);
  }, [activeSeries, dataset.revealCutoff]);

  const revealedLinePoints = useMemo(() => {
    if (!activeSeries || actualHidden.length === 0) return actualHidden;
    const cutoffPoint = [...activeSeries.points]
      .filter((p) => p.x <= dataset.revealCutoff && Number.isFinite(p.x) && Number.isFinite(p.y))
      .sort((a, b) => b.x - a.x)[0];
    return cutoffPoint ? [cutoffPoint, ...actualHidden] : actualHidden;
  }, [activeSeries, actualHidden, dataset.revealCutoff]);

  const { aligned: alignedPoints, shortSketch } = useMemo(
    () => normalizeSketchToYears(rawPoints, actualHidden),
    [rawPoints, actualHidden],
  );

  const result = useMemo<SketchResult | null>(() => {
    if (!revealed || alignedPoints.length === 0 || actualHidden.length === 0) return null;
    const start = actualHidden[0].x;
    const end = actualHidden[actualHidden.length - 1].x;
    return scoreUserSketch(alignedPoints, actualHidden, { start, end });
  }, [revealed, alignedPoints, actualHidden]);

  const startStroke = useCallback((point: DataPoint) => {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    drawingRef.current = true;
    setRevealed(false);
    setRawPoints([point]);
  }, []);

  const appendPoint = useCallback((point: DataPoint) => {
    if (!drawingRef.current || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    setRawPoints((prev) => {
      if (prev.length === 0) return [point];
      const last = prev[prev.length - 1];
      if (Math.abs(point.x - last.x) < 0.04 && Math.abs(point.y - last.y) < 1e-4) {
        return prev;
      }
      return [...prev, point];
    });
  }, []);

  const endStroke = useCallback(() => {
    drawingRef.current = false;
  }, []);

  const clearSketch = useCallback(() => {
    drawingRef.current = false;
    setRawPoints([]);
    setRevealed(false);
  }, []);

  const reveal = useCallback(() => {
    drawingRef.current = false;
    setRevealed((prev) => (rawPoints.length >= 2 ? true : prev));
  }, [rawPoints.length]);

  return {
    rawPoints,
    alignedPoints,
    actualHidden,
    revealedLinePoints,
    revealed,
    shortSketch,
    result,
    canReveal: active && rawPoints.length >= 2 && !revealed && actualHidden.length > 0,
    startStroke,
    appendPoint,
    endStroke,
    clearSketch,
    reveal,
  };
}

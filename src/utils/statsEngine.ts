/**
 * Deterministic statistics. Pure functions, no side effects, never NaN or Infinity.
 * Everything here runs before any AI call: the AI only ever sees this output.
 */
import type {
  AnomalyMark,
  CorrelationInfo,
  DataPoint,
  DeltaSinceYear,
  Regression,
  SketchResult,
  StatsSummary,
} from '../../shared/types';

const EPSILON = 1e-9;

const mean = (values: number[]): number => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

const isFinitePoint = (point: DataPoint): boolean => Number.isFinite(point.x) && Number.isFinite(point.y);

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Ordinary least squares over valid points. Safe for n < 2 and for a constant series. */
export function linearRegression(points: DataPoint[]): Regression {
  const data = points.filter(isFinitePoint);
  const n = data.length;
  const from = n ? Math.min(...data.map((p) => p.x)) : 0;
  const to = n ? Math.max(...data.map((p) => p.x)) : 0;

  if (n < 2) {
    return { slope: 0, slopePerDecade: 0, intercept: n ? data[0].y : 0, rSquared: 0, pearsonR: null, n, from, to };
  }

  const meanX = mean(data.map((p) => p.x));
  const meanY = mean(data.map((p) => p.y));
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const point of data) {
    const dx = point.x - meanX;
    const dy = point.y - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  if (sxx < EPSILON) {
    return { slope: 0, slopePerDecade: 0, intercept: meanY, rSquared: 0, pearsonR: null, n, from, to };
  }

  const slope = sxy / sxx;
  const pearsonR = syy < EPSILON ? null : sxy / Math.sqrt(sxx * syy);
  return {
    slope,
    slopePerDecade: slope * 10,
    intercept: meanY - slope * meanX,
    rSquared: pearsonR === null ? 0 : pearsonR * pearsonR,
    pearsonR,
    n,
    from,
    to,
  };
}

/** Pearson r between two series, aligned on integer year. Returns null when undefined. */
export function pearsonCorrelation(seriesA: DataPoint[], seriesB: DataPoint[]): number | null {
  const mapB = new Map(seriesB.map((p) => [Math.round(p.x), p.y]));
  const pairs: [number, number][] = [];
  for (const p of seriesA) {
    const bVal = mapB.get(Math.round(p.x));
    if (bVal !== undefined && Number.isFinite(p.y) && Number.isFinite(bVal)) {
      pairs.push([p.y, bVal]);
    }
  }
  if (pairs.length < 3) return null;
  const meanA = pairs.reduce((s, [a]) => s + a, 0) / pairs.length;
  const meanB = pairs.reduce((s, [, b]) => s + b, 0) / pairs.length;
  let num = 0,
    denA = 0,
    denB = 0;
  for (const [a, b] of pairs) {
    const da = a - meanA;
    const db = b - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den < 1e-9 ? null : Number((num / den).toFixed(3));
}

/** Correlation of a base series with another series, overall and since 1980. */
export function correlationInfo(base: DataPoint[], otherId: string, otherLabel: string, other: DataPoint[]): CorrelationInfo {
  const since1980 = base.filter((p) => p.x >= 1980);
  const yearsB = new Set(other.map((p) => Math.round(p.x)));
  return {
    seriesId: otherId,
    label: otherLabel,
    rAll: pearsonCorrelation(base, other),
    rPost1980: pearsonCorrelation(since1980, other),
    n: base.filter((p) => yearsB.has(Math.round(p.x))).length,
  };
}

/** Exact change from `year` to the most recent point. */
export function deltaSinceYear(points: DataPoint[], year: number): DeltaSinceYear | null {
  if (!Number.isFinite(year)) return null;
  const data = points.filter(isFinitePoint);
  const startIndex = data.findIndex((p) => Math.round(p.x) === year);
  if (startIndex < 0) return { year, error: 'no-data' };

  const start = data[startIndex];
  const last = data[data.length - 1];
  const change = last.y - start.y;
  const pct = start.y === 0 ? null : (change / Math.abs(start.y)) * 100;
  return { year, from: start.y, to: last.y, change, pct, span: last.x - start.x };
}

/**
 * Z-score outliers (|z| >= threshold) computed on residuals from the linear trend, so a strong
 * warming trend does not flag every recent year as "unusual". Needs at least 6 points.
 */
export function detectAnomalies(points: DataPoint[], zThreshold = 1.8): AnomalyMark[] {
  const data = points.filter(isFinitePoint);
  if (data.length < 6) return [];
  const { slope, intercept } = linearRegression(data);
  const residuals = data.map((p) => p.y - (slope * p.x + intercept));
  const residualMean = residuals.reduce((a, b) => a + b, 0) / residuals.length;
  const variance = residuals.reduce((a, r) => a + (r - residualMean) ** 2, 0) / residuals.length;
  const std = Math.sqrt(variance);
  if (std < 1e-9) return []; // zero-variance guard

  return data
    .map((p, i) => ({ x: p.x, y: p.y, zScore: Number(((residuals[i] - residualMean) / std).toFixed(2)) }))
    .filter((item) => Math.abs(item.zScore) >= zThreshold)
    .sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore));
}

/** Linear interpolation along a sketch sorted by x; flat extension past either end. */
function interpolateAt(sketch: DataPoint[], x: number): number {
  if (sketch.length === 0) return 0;
  if (x <= sketch[0].x) return sketch[0].y;
  if (x >= sketch[sketch.length - 1].x) return sketch[sketch.length - 1].y;

  let lo = 0;
  let hi = sketch.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (sketch[mid].x <= x) lo = mid;
    else hi = mid;
  }
  const a = sketch[lo];
  const b = sketch[hi];
  const span = b.x - a.x;
  if (span < EPSILON) return b.y;
  return a.y + ((x - a.x) / span) * (b.y - a.y);
}

/**
 * Scores a sketched prediction against the real series.
 *
 *   nRMSE = RMSE / (real range inside the hidden zone)        (clamped to 0–1)
 *   score = 100 × clamp(0.75 × (1 − nRMSE) + 0.25 × directionMatch)
 *
 * directionMatch is 1 when the slopes agree, 0 when they oppose, and 0.5 when the real series is
 * flat but the guess was not.
 */
export function scoreUserSketch(
  drawn: DataPoint[],
  actual: DataPoint[],
  range?: { start: number; end: number },
): SketchResult {
  const sketch = drawn.filter(isFinitePoint).sort((a, b) => a.x - b.x);
  const truth = actual.filter(isFinitePoint).sort((a, b) => a.x - b.x);
  const allX = [...sketch.map((p) => p.x), ...truth.map((p) => p.x)];
  const hiddenStart = range?.start ?? (allX.length ? Math.min(...allX) : 0);
  const hiddenEnd = range?.end ?? (allX.length ? Math.max(...allX) : 0);

  const empty: SketchResult = {
    score: 0,
    nrmse: 1,
    rmse: 0,
    directionMatch: 0,
    bias: 'accurate',
    meanError: 0,
    largestGap: { x: hiddenStart, gap: 0 },
    userSlopePerDecade: 0,
    actualSlopePerDecade: 0,
    hiddenStart,
    hiddenEnd,
    pointsDrawn: sketch.length,
  };

  const scored = truth.filter((p) => p.x >= hiddenStart - EPSILON && p.x <= hiddenEnd + EPSILON);
  if (sketch.length === 0 || scored.length === 0) return empty;

  const realRange = Math.max(Math.max(...scored.map((p) => p.y)) - Math.min(...scored.map((p) => p.y)), 1e-6);
  const prediction = scored.map((p) => ({ x: p.x, y: interpolateAt(sketch, p.x) }));
  const errors = prediction.map((p, i) => p.y - scored[i].y);
  const rmse = Math.sqrt(mean(errors.map((e) => e * e)));
  const nrmse = clamp(rmse / realRange, 0, 1);

  const userRegression = linearRegression(prediction);
  const actualRegression = linearRegression(scored);
  const flatBand = 1e-9 * Math.max(1, realRange);
  const userFlat = Math.abs(userRegression.slope) < flatBand;
  const actualFlat = Math.abs(actualRegression.slope) < flatBand;
  const directionMatch = actualFlat
    ? userFlat
      ? 1
      : 0.5
    : userFlat
      ? 0
      : Math.sign(userRegression.slope) === Math.sign(actualRegression.slope)
        ? 1
        : 0;

  const meanError = mean(errors);
  let largestGap = { x: scored[0].x, gap: Math.abs(errors[0]) };
  errors.forEach((error, i) => {
    const gap = Math.abs(error);
    if (gap > largestGap.gap) largestGap = { x: scored[i].x, gap };
  });

  return {
    score: Math.round(100 * clamp(0.75 * (1 - nrmse) + 0.25 * directionMatch, 0, 1)),
    nrmse,
    rmse,
    directionMatch,
    bias: Math.abs(meanError) <= 0.15 * realRange ? 'accurate' : meanError < 0 ? 'underestimated' : 'overestimated',
    meanError,
    largestGap,
    userSlopePerDecade: userRegression.slopePerDecade,
    actualSlopePerDecade: actualRegression.slopePerDecade,
    hiddenStart,
    hiddenEnd,
    pointsDrawn: sketch.length,
  };
}

/** Regression over the recent part of a series: since 1980 when the series is long enough, else the last third. */
function recentRegression(data: DataPoint[]): Regression | null {
  if (data.length === 0) return null;
  const last = data[data.length - 1].x;
  const recent = last - 1980 >= 10 ? data.filter((p) => p.x >= 1980) : data.slice(-Math.ceil(data.length / 3));
  if (recent.length < 5 || recent.length >= data.length) return null;
  return linearRegression(recent);
}

export interface SummarizeOptions {
  seriesId?: string;
  unit?: string;
  birthYear?: number | null;
  correlations?: CorrelationInfo[];
}

/** Full deterministic summary of one series. Every number shown in the UI or sent to the AI comes from here. */
export function summarizeSeries(points: DataPoint[], options: SummarizeOptions = {}): StatsSummary {
  const data = points.filter(isFinitePoint).sort((a, b) => a.x - b.x);
  const n = data.length;
  const values = data.map((p) => p.y);
  const average = mean(values);
  const sd = n > 1 ? Math.sqrt(mean(values.map((v) => (v - average) ** 2))) : 0;

  let min = data[0] ?? { x: 0, y: 0 };
  let max = data[0] ?? { x: 0, y: 0 };
  for (const point of data) {
    if (point.y < min.y) min = point;
    if (point.y > max.y) max = point;
  }

  return {
    seriesId: options.seriesId ?? '',
    unit: options.unit ?? '',
    n,
    mean: average,
    sd,
    min: { x: min.x, y: min.y },
    max: { x: max.x, y: max.y },
    first: { x: data[0]?.x ?? 0, y: data[0]?.y ?? 0 },
    last: { x: data[n - 1]?.x ?? 0, y: data[n - 1]?.y ?? 0 },
    regression: linearRegression(data),
    regressionRecent: recentRegression(data),
    deltaSinceYear: options.birthYear === undefined || options.birthYear === null ? null : deltaSinceYear(data, options.birthYear),
    anomalies: detectAnomalies(data),
    correlations: options.correlations ?? [],
  };
}

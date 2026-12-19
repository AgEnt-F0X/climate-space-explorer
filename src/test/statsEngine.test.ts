import { describe, expect, it } from 'vitest';
import type { DataPoint } from '../../shared/types';
import {
  correlationInfo,
  deltaSinceYear,
  detectAnomalies,
  linearRegression,
  pearsonCorrelation,
  scoreUserSketch,
  summarizeSeries,
} from '../utils/statsEngine';

const series = (values: number[], x0 = 0): DataPoint[] => values.map((y, i) => ({ x: x0 + i, y }));

describe('linearRegression', () => {
  it('recovers y = 2x + 1 exactly', () => {
    const regression = linearRegression(series([1, 3, 5, 7, 9]));
    expect(regression.slope).toBeCloseTo(2, 10);
    expect(regression.intercept).toBeCloseTo(1, 10);
    expect(regression.rSquared).toBeCloseTo(1, 10);
    expect(regression.pearsonR).toBeCloseTo(1, 10);
    expect(regression.slopePerDecade).toBeCloseTo(20, 10);
    expect(regression.n).toBe(5);
  });

  it('reports a negative slope for a cooling series', () => {
    const regression = linearRegression(series([5, 4, 3, 2, 1]));
    expect(regression.slope).toBeCloseTo(-1, 10);
    expect(regression.pearsonR).toBeCloseTo(-1, 10);
    expect(regression.rSquared).toBeCloseTo(1, 10);
  });

  it('never returns NaN or Infinity for tiny or constant inputs', () => {
    const cases: DataPoint[][] = [[], series([4]), series([2, 2, 2, 2]), [{ x: 1, y: 2 }, { x: 1, y: 5 }]];
    for (const points of cases) {
      const regression = linearRegression(points);
      for (const value of [regression.slope, regression.slopePerDecade, regression.intercept, regression.rSquared]) {
        expect(Number.isFinite(value)).toBe(true);
      }
    }
    expect(linearRegression(series([2, 2, 2, 2])).rSquared).toBe(0);
    expect(linearRegression(series([2, 2, 2, 2])).pearsonR).toBeNull();
  });
});

describe('pearsonCorrelation', () => {
  it('returns +1 for a perfect positive relationship', () => {
    expect(pearsonCorrelation(series([1, 2, 3]), series([2, 4, 6]))).toBe(1);
  });

  it('returns -1 for a perfect negative relationship', () => {
    expect(pearsonCorrelation(series([1, 2, 3]), series([6, 4, 2]))).toBe(-1);
  });

  it('returns 0 for an uncorrelated pair', () => {
    expect(pearsonCorrelation(series([1, 2, 3, 4]), series([1, -1, -1, 1]))).toBe(0);
  });

  it('returns null when either series has zero variance', () => {
    expect(pearsonCorrelation(series([1, 2, 3]), series([5, 5, 5]))).toBeNull();
    expect(pearsonCorrelation(series([5, 5, 5]), series([1, 2, 3]))).toBeNull();
  });

  it('returns null with fewer than three aligned years', () => {
    expect(pearsonCorrelation(series([1, 2]), series([3, 4]))).toBeNull();
  });

  it('aligns on integer year when the series cover different ranges', () => {
    const a = series([1, 2, 3, 4, 5], 1950);
    const b = series([10, 20, 30, 40, 50], 1952);
    expect(pearsonCorrelation(a, b)).toBe(1);
    expect(correlationInfo(a, 'b', 'B', b).n).toBe(3);
  });
});

describe('correlationInfo', () => {
  it('reports the overall and post-1980 correlation separately', () => {
    const base = series([1, 2, 3, 4, 5, 6, 7], 1974); // 1974..1980
    const rising = series([1, 2, 3, 4, 5, 6, 7], 1974);
    const info = correlationInfo(base, 'x', 'X', rising);
    expect(info.rAll).toBe(1);
    expect(info.rPost1980).toBeNull(); // only one aligned year since 1980
    expect(info.label).toBe('X');
  });
});

describe('deltaSinceYear', () => {
  const points = series([10, 12, 14, 16], 2000); // 2000..2003

  it('measures the exact change from a year that is present to the latest point', () => {
    const delta = deltaSinceYear(points, 2001);
    expect(delta).toEqual({ year: 2001, from: 12, to: 16, change: 4, pct: expect.closeTo(33.33, 2), span: 2 });
  });

  it('reports no-data for a missing year and for a year before the series starts', () => {
    expect(deltaSinceYear(points, 2005)).toEqual({ year: 2005, error: 'no-data' });
    expect(deltaSinceYear(points, 1999)).toEqual({ year: 1999, error: 'no-data' });
    const gappy: DataPoint[] = [
      { x: 2000, y: 1 },
      { x: 2001, y: 2 },
      { x: 2003, y: 4 },
    ];
    expect(deltaSinceYear(gappy, 2002)).toEqual({ year: 2002, error: 'no-data' });
  });

  it('returns null for a non-finite year and null pct when the start value is zero', () => {
    expect(deltaSinceYear(points, Number.NaN)).toBeNull();
    const delta = deltaSinceYear(series([0, 5], 2000), 2000);
    if (delta && 'pct' in delta) expect(delta.pct).toBeNull();
    else throw new Error('expected a measured delta');
  });
});

describe('detectAnomalies', () => {
  const trend: DataPoint[] = Array.from({ length: 40 }, (_, i) => ({ x: 1950 + i, y: 0.2 * i }));

  it('catches an injected spike sitting on a steep upward trend', () => {
    const spiked = trend.map((point, i) => (i === 30 ? { ...point, y: point.y + 5 } : point));
    const marks = detectAnomalies(spiked);
    expect(marks[0]).toMatchObject({ x: 1980, y: 11 });
    expect(marks[0].zScore).toBeGreaterThan(3);
    // A raw z-score would flag every recent year as "unusually hot"; detrending does not.
    expect(marks.some((mark) => mark.x >= 1985)).toBe(false);
  });

  it('flags nothing on a clean trend (zero residual variance)', () => {
    expect(detectAnomalies(trend)).toEqual([]);
  });

  it('needs at least six points', () => {
    expect(detectAnomalies(series([1, 2, 100, 3, 4]))).toEqual([]);
  });

  it('sorts by absolute z-score, descending', () => {
    const values = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const marks = detectAnomalies(series(values.map((v, i) => (i === 4 ? v + 5 : i === 10 ? v - 9 : v))));
    expect(marks.map((mark) => mark.x)).toEqual([10, 4]);
  });
});

describe('scoreUserSketch', () => {
  const actual = series([10, 11, 12, 13, 14, 15, 16], 1996); // the hidden zone, 1996..2002

  it('gives 100 for a sketch identical to reality', () => {
    const result = scoreUserSketch(actual, actual);
    expect(result.score).toBe(100);
    expect(result.nrmse).toBeCloseTo(0, 10);
    expect(result.directionMatch).toBe(1);
    expect(result.bias).toBe('accurate');
  });

  it('scores a flat guess against a steep trend low, as underestimated, with no direction credit', () => {
    const result = scoreUserSketch(series([10, 10, 10, 10, 10, 10, 10], 1996), actual);
    expect(result.score).toBeLessThan(40);
    expect(result.score).toBeGreaterThan(0);
    expect(result.bias).toBe('underestimated');
    expect(result.directionMatch).toBe(0);
    expect(result.largestGap.x).toBe(2002);
    expect(result.userSlopePerDecade).toBeCloseTo(0, 10);
    expect(result.actualSlopePerDecade).toBeCloseTo(10, 10);
  });

  it('flags a guess that is too high as overestimated', () => {
    const result = scoreUserSketch(actual.map((p) => ({ ...p, y: p.y + 3 })), actual);
    expect(result.bias).toBe('overestimated');
    expect(result.directionMatch).toBe(1);
    expect(result.meanError).toBeCloseTo(3, 10);
  });

  it('rewards direction even when the level is off', () => {
    const shifted = scoreUserSketch(actual.map((p) => ({ ...p, y: p.y + 3 })), actual);
    const flat = scoreUserSketch(series([10, 10, 10, 10, 10, 10, 10], 1996), actual);
    expect(shifted.directionMatch).toBeGreaterThan(flat.directionMatch);
  });

  it('extends a short sketch flat and stays finite', () => {
    const short = scoreUserSketch(series([12, 12], 1996), actual);
    const full = scoreUserSketch(series([12, 12, 12, 12, 12, 12, 12], 1996), actual);
    expect(short).toEqual({ ...full, pointsDrawn: 2 });
    expect(short.nrmse).toBeGreaterThan(0);
    expect(short.nrmse).toBeLessThanOrEqual(1);
  });

  it('is safe for an empty sketch', () => {
    const result = scoreUserSketch([], actual);
    expect(result.score).toBe(0);
    expect(result.nrmse).toBe(1);
    expect(result.pointsDrawn).toBe(0);
    expect(Number.isFinite(result.meanError)).toBe(true);
  });

  it('only scores inside the requested range', () => {
    const drawn = series([13, 14, 15, 16, 17, 18, 19], 1996);
    const whole = scoreUserSketch(drawn, actual);
    const tail = scoreUserSketch(drawn, actual, { start: 1999, end: 2002 });
    expect(tail.hiddenStart).toBe(1999);
    // The same 3-unit miss is a bigger share of the real range once the slice narrows from 6 to 3.
    expect(whole.score).toBe(63);
    expect(tail.nrmse).toBe(1);
    expect(tail.score).toBe(25);
    expect(tail.directionMatch).toBe(1);
    expect(tail.largestGap.x).toBe(1999); // equal gaps keep the earliest year
  });
});

describe('summarizeSeries', () => {
  it('collects everything the UI needs in one pass', () => {
    const points = series([1, 2, 3, 4, 5], 2000);
    const summary = summarizeSeries(points, { seriesId: 'a', unit: 'u', birthYear: 2002 });
    expect(summary.n).toBe(5);
    expect(summary.mean).toBeCloseTo(3, 10);
    expect(summary.sd).toBeCloseTo(Math.sqrt(2), 10);
    expect(summary.min).toEqual({ x: 2000, y: 1 });
    expect(summary.max).toEqual({ x: 2004, y: 5 });
    expect(summary.first).toEqual({ x: 2000, y: 1 });
    expect(summary.last).toEqual({ x: 2004, y: 5 });
    expect(summary.regression.slope).toBeCloseTo(1, 10);
    expect(summary.deltaSinceYear).toMatchObject({ year: 2002, change: 2 });
    expect(summary.anomalies).toEqual([]);
    expect(summary.seriesId).toBe('a');
    expect(summary.unit).toBe('u');
  });

  it('uses post-1980 points for the recent regression of a long series', () => {
    const points: DataPoint[] = Array.from({ length: 76 }, (_, i) => ({ x: 1950 + i, y: i < 30 ? 0 : (i - 30) * 0.05 }));
    const summary = summarizeSeries(points);
    expect(summary.regressionRecent?.from).toBe(1980);
    expect(summary.regressionRecent?.n).toBe(46);
    expect(summary.regressionRecent?.slopePerDecade).toBeCloseTo(0.5, 10);
  });

  it('returns null recent regression for a short series', () => {
    expect(summarizeSeries(series([1, 2, 3])).regressionRecent).toBeNull();
    expect(summarizeSeries([]).n).toBe(0);
    expect(summarizeSeries([]).regression.pearsonR).toBeNull();
  });
});

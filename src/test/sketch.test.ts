import { describe, expect, it } from 'vitest';
import { buildCityDataset, buildEarthSunDataset, resolvePins } from '../datasets/registry';
import {
  buildGapPolygons,
  maskDatasetForReveal,
  normalizeSketchToYears,
} from '../hooks/useSketch';
import { scoreUserSketch, summarizeSeries } from '../utils/statsEngine';

describe('Draw It First sketch math & spoiler masking', () => {
  const hiddenActual = Array.from({ length: 30 }, (_, i) => ({
    x: 1996 + i,
    y: 0.3 + i * 0.03,
  }));

  it('returns empty and shortSketch=true for empty inputs', () => {
    expect(normalizeSketchToYears([], hiddenActual)).toEqual({ aligned: [], shortSketch: true });
    expect(normalizeSketchToYears([{ x: 2000, y: 0.5 }], [])).toEqual({ aligned: [], shortSketch: true });
  });

  it('bins unsorted freehand points onto monotonic integer years and flags short sketches', () => {
    const rawShort = [
      { x: 2002, y: 0.6 },
      { x: 1998, y: 0.4 },
      { x: 2000, y: 0.5 },
    ];
    const short = normalizeSketchToYears(rawShort, hiddenActual);
    expect(short.aligned).toHaveLength(30);
    expect(short.shortSketch).toBe(true);
    // Flat extension before start
    expect(short.aligned[0]).toEqual({ x: 1996, y: 0.4 });
    // Mid interpolation at 2000
    expect(short.aligned.find((p) => p.x === 2000)?.y).toBeCloseTo(0.5, 5);
    // Flat extension after end
    expect(short.aligned[short.aligned.length - 1]).toEqual({ x: 2025, y: 0.6 });

    // Scoring a perfect normalized sketch yields 100
    const exact = normalizeSketchToYears(hiddenActual, hiddenActual);
    expect(exact.shortSketch).toBe(false);
    const result = scoreUserSketch(exact.aligned, hiddenActual, { start: 1996, end: 2025 });
    expect(result.score).toBe(100);
    expect(result.bias).toBe('accurate');
  });

  it('splits gap polygons cleanly at sign crossings', () => {
    const actual = [
      { x: 1996, y: 1 },
      { x: 1997, y: 1 },
      { x: 1998, y: 1 },
    ];
    const aligned = [
      { x: 1996, y: 2 }, // over
      { x: 1997, y: 0 }, // under (crosses at 1996.5)
      { x: 1998, y: 0 }, // under
    ];
    const polys = buildGapPolygons(aligned, actual);
    expect(polys).toHaveLength(2);
    expect(polys[0].direction).toBe('over');
    expect(polys[1].direction).toBe('under');
  });

  it('masks hidden-zone points, peak, endYear, and post-cutoff pins pre-reveal', () => {
    const mumbai = buildCityDataset();
    const maskedMumbai = maskDatasetForReveal(mumbai, mumbai.revealCutoff);
    expect(maskedMumbai.endYear).toBe(1995);
    expect(Math.max(...maskedMumbai.series[0].points.map((p) => p.x))).toBeLessThanOrEqual(1995);

    const maskedStats = summarizeSeries(maskedMumbai.series[0].points, {
      seriesId: maskedMumbai.series[0].meta.id,
      unit: maskedMumbai.series[0].meta.unit,
    });
    expect(maskedStats.last.x).toBe(1995);
    expect(maskedStats.max.x).toBeLessThanOrEqual(1995);

    const earthSun = buildEarthSunDataset({ active: 'temp', overlay: true });
    const maskedEarth = maskDatasetForReveal(earthSun, earthSun.revealCutoff);
    const pins = resolvePins(maskedEarth).map((p) => p.pin.id);
    expect(pins).toContain('pinatubo');
    expect(pins).not.toContain('record-warmth');
  });
});

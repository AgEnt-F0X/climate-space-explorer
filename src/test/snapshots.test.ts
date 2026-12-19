import { describe, expect, it } from 'vitest';
import gistempJson from '../data/gistemp.json';
import co2Json from '../data/co2-mauna-loa.json';
import sunspotsJson from '../data/sunspots-silso.json';
import asteroidsJson from '../data/asteroids-cad.json';
import mumbaiJson from '../data/mumbai-era5.json';
import type {
  AsteroidSnapshot,
  CitySnapshot,
  YearValue,
  YearValueSnapshot,
} from '../datasets/snapshotShapes';
import { formatDayFromDecimalYear } from '../datasets/dateMath';
import { linearRegression } from '../utils/statsEngine';

const gistemp = gistempJson as unknown as YearValueSnapshot;
const co2 = co2Json as unknown as YearValueSnapshot;
const sunspots = sunspotsJson as unknown as YearValueSnapshot;
const asteroids = asteroidsJson as unknown as AsteroidSnapshot;
const mumbai = mumbaiJson as unknown as CitySnapshot;

const yearsOf = (points: YearValue[]) => points.map(([year]) => year);
const valueAt = (points: YearValue[], year: number) => points.find(([y]) => y === year)?.[1];

function expectConsecutive(points: YearValue[], first: number, last: number) {
  const years = yearsOf(points);
  expect(years[0]).toBe(first);
  expect(years[years.length - 1]).toBe(last);
  expect(years).toHaveLength(last - first + 1);
  years.forEach((year, i) => expect(year).toBe(first + i));
  points.forEach(([, value]) => expect(Number.isFinite(value)).toBe(true));
}

describe('bundled snapshots are real, complete data', () => {
  it('NASA GISS: every year 1880–2025, anchored on the 1951–1980 baseline', () => {
    expectConsecutive(gistemp.points, 1880, 2025);
    const baseline = gistemp.points.filter(([year]) => year >= 1951 && year <= 1980).map(([, v]) => v);
    const baselineMean = baseline.reduce((a, b) => a + b, 0) / baseline.length;
    expect(Math.abs(baselineMean)).toBeLessThan(0.01);
    // Anchors published by NASA GISS.
    expect(valueAt(gistemp.points, 1992)).toBe(0.22); // year after Mt. Pinatubo
    expect(valueAt(gistemp.points, 2016)).toBe(1.01);
    expect(valueAt(gistemp.points, 2024)).toBe(1.28);
    expect(linearRegression(gistemp.points.map(([x, y]) => ({ x, y }))).slopePerDecade).toBeGreaterThan(0.08);
  });

  it('NOAA Mauna Loa CO2: every year 1959–2025 and never a year-over-year drop', () => {
    expectConsecutive(co2.points, 1959, 2025);
    expect(valueAt(co2.points, 1959)).toBe(315.98);
    co2.points.forEach(([, value], i) => {
      if (i > 0) expect(value).toBeGreaterThan(co2.points[i - 1][1]);
    });
  });

  it('SILSO sunspots: every year 1749–2025 with maxima in the known cycle years', () => {
    expectConsecutive(sunspots.points, 1749, 2025);
    const peakWithin = (from: number, to: number) =>
      sunspots.points.filter(([year]) => year >= from && year <= to).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    // Yearly means: the highest on record is 1957 (the famous monthly peak came in March 1958).
    expect(peakWithin(1956, 1960)).toBe(1957);
    expect(peakWithin(1987, 1992)).toBe(1989);
    expect(peakWithin(2012, 2016)).toBe(2014);
    sunspots.points.forEach(([, value]) => expect(value).toBeGreaterThanOrEqual(0));
  });

  it('Mumbai ERA5: every year 1950–2025 within a plausible temperature range', () => {
    expectConsecutive(mumbai.points, 1950, 2025);
    mumbai.points.forEach(([, value]) => {
      expect(value).toBeGreaterThan(24);
      expect(value).toBeLessThan(30);
    });
    const points = mumbai.points.map(([x, y]) => ({ x, y }));
    expect(linearRegression(points).slopePerDecade).toBeGreaterThan(0);
    expect(mumbai.meta.model).toBe('era5');
  });

  it('CNEOS close approaches: consistent event list and per-year counts', () => {
    const { events, approachesPerYear } = asteroids;
    expect(events.length).toBeGreaterThan(5000);
    expect(events.length).toBeLessThan(10000);

    const counts = new Map<number, number>();
    let lastX = -Infinity;
    for (const [x, distance, diameter, estimated, name] of events) {
      expect(x).toBeGreaterThanOrEqual(1900);
      expect(x).toBeLessThan(2026);
      expect(x).toBeGreaterThanOrEqual(lastX);
      lastX = x;
      expect(distance).toBeGreaterThan(0);
      expect(distance).toBeLessThanOrEqual(5);
      if (diameter === null) expect(estimated).toBe(0);
      else {
        expect(diameter).toBeGreaterThan(0);
        expect(estimated === 0 || estimated === 1).toBe(true);
      }
      expect(name.length).toBeGreaterThan(0);
      const year = Math.floor(x);
      counts.set(year, (counts.get(year) ?? 0) + 1);
    }
    expectConsecutive(approachesPerYear, 1900, 2025);
    approachesPerYear.forEach(([year, count]) => expect(count).toBe(counts.get(year) ?? 0));
    expect(approachesPerYear.reduce((sum, [, count]) => sum + count, 0)).toBe(events.length);
  });

  it('CNEOS: known close approaches appear on the right day', () => {
    // The table lists every pass of each object (1918 and 2004 for Duende), so match on year too.
    const duende = asteroids.events.find((event) => event[4].includes('2012 DA14') && event[0] >= 2013 && event[0] < 2014);
    expect(duende?.[4]).toContain('2012 DA14');
    expect(formatDayFromDecimalYear(duende![0])).toBe('15 Feb 2013');
    // 2012 DA14 passed about 27,700 km above Earth: ≈ 0.072 lunar distances.
    expect(duende![1]).toBeGreaterThan(0.05);
    expect(duende![1]).toBeLessThan(0.1);
    expect(duende![3]).toBe(1); // its diameter comes from the magnitude fallback
  });
});

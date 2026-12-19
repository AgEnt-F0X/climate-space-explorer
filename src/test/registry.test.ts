import { describe, expect, it } from 'vitest';
import asteroidsJson from '../data/asteroids-cad.json';
import type { AsteroidSnapshot } from '../datasets/snapshotShapes';
import {
  buildAsteroidsDataset,
  buildCityDataset,
  buildEarthSunDataset,
  getSeries,
  resolvePins,
} from '../datasets/registry';
import { chartCaption, birthYearNote, parseBirthYear } from '../utils/captions';
import { summarizeSeries } from '../utils/statsEngine';
import type { ExplainTier } from '../../shared/types';

describe('curated datasets', () => {
  it('builds the Mumbai climate dataset from the bundled snapshot', () => {
    const city = buildCityDataset();
    expect(city.kind).toBe('city');
    expect(city.startYear).toBe(1950);
    expect(city.endYear).toBe(2025);
    expect(city.place?.name).toBe('Mumbai');
    expect(getSeries(city, city.activeSeriesId)?.points).toHaveLength(76);
    expect(city.revealCutoff).toBe(1995);
  });

  it('does not attach global-temperature pins to the city series', () => {
    expect(resolvePins(buildCityDataset())).toEqual([]);
  });

  it('slices the sunspot overlay to the active series range', () => {
    const temp = buildEarthSunDataset({ active: 'temp', overlay: true });
    const co2 = buildEarthSunDataset({ active: 'co2', overlay: true });
    expect(temp.startYear).toBe(1880);
    expect(co2.startYear).toBe(1959);
    expect(temp.overlaySeriesId).toBe('sunspots');
    expect(getSeries(temp, 'sunspots')?.points[0].x).toBeGreaterThanOrEqual(1879);
    expect(getSeries(co2, 'sunspots')?.points[0].x).toBeGreaterThanOrEqual(1958);
    expect(buildEarthSunDataset({ active: 'temp', overlay: false }).overlaySeriesId).toBeUndefined();
  });

  it('places each curated pin on the real curve with numbers taken from the data', () => {
    const temp = resolvePins(buildEarthSunDataset({ active: 'temp', overlay: true }));
    const byId = Object.fromEntries(temp.map((entry) => [entry.pin.id, entry]));

    expect(byId.pinatubo.y).toBe(0.22);
    expect(Math.round(byId.pinatubo.pin.x)).toBe(1992);
    expect(byId.pinatubo.pin.summary).toContain('0.22 °C');
    expect(byId.pinatubo.pin.summary).toContain('the coolest year since 1986');

    expect(Math.round(byId['record-warmth'].pin.x)).toBe(2024);
    expect(byId['record-warmth'].pin.summary).toContain('2024, 2025 and 2023');
    expect(byId['record-warmth'].pin.summary).toContain('1.28 °C');

    expect(Math.round(byId['halloween-2003'].pin.x)).toBe(2003);
    expect(Math.round(byId['quiet-sun'].pin.x)).toBe(2019);
    expect(byId['quiet-sun'].pin.summary).toContain('the lowest since 1913');

    const co2 = resolvePins(buildEarthSunDataset({ active: 'co2', overlay: false }));
    const first420 = co2.find((entry) => entry.pin.id === 'first-above-420');
    expect(Math.round(first420!.pin.x)).toBe(2023);
    expect(first420!.pin.summary).toContain('421.08 ppm');
    expect(first420!.pin.summary).toContain('33%');
    const keeling = co2.find((entry) => entry.pin.id === 'keeling-curve');
    expect(Math.round(keeling!.pin.x)).toBe(1959);
    expect(keeling!.pin.summary).toContain('315.98 ppm');
  });

  it('builds the asteroid dataset with both series and matches pins on name and date', () => {
    const asteroids = buildAsteroidsDataset(asteroidsJson as unknown as AsteroidSnapshot);
    const events = getSeries(asteroids, 'asteroidEvents');
    const perYear = getSeries(asteroids, 'approachesPerYear');
    expect(events?.meta.kind).toBe('bubble');
    expect(events?.points).toHaveLength(7727);
    expect(perYear?.points).toHaveLength(126);
    expect(events?.points.every((p) => p.y <= 5 && p.y > 0)).toBe(true);

    const pins = resolvePins(asteroids);
    const duende = pins.find((entry) => entry.pin.id === 'duende-2013');
    expect(Math.round(duende!.pin.x * 1000)).toBe(Math.round(2013.125506 * 1000));
    expect(duende!.y).toBeCloseTo(0.089, 5);
    expect(duende!.pin.summary).toContain('27,700 km');

    const closest = pins.find((entry) => entry.pin.id === 'closest-pass');
    const minDistance = Math.min(...events!.points.map((p) => p.y));
    expect(closest!.y).toBe(minDistance);
    expect(closest!.pin.title).toMatch(/closest pass in this chart/);
  });
});

describe('tier-aware captions', () => {
  const stats = summarizeSeries(
    [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020].map((x, i) => ({ x, y: 25 + i * 0.1 })),
    { unit: '°C', seriesId: 'cityTemp' },
  );

  it('changes vocabulary with the tier but keeps the same numbers', () => {
    const explorer = chartCaption({ stats, seriesLabel: 'Annual mean temperature', place: 'Mumbai', tier: 'explorer' });
    const student = chartCaption({ stats, seriesLabel: 'Annual mean temperature', place: 'Mumbai', tier: 'student' });
    const scientist = chartCaption({ stats, seriesLabel: 'Annual mean temperature', tier: 'scientist' });
    expect(explorer).toBe(
      "Mumbai's annual mean temperature was 25.00 °C in 1950 and 25.70 °C in 2020. It has gone up since then.",
    );
    expect(student).toContain('rose by +0.70 °C');
    expect(scientist).toContain('R² =');
    for (const text of [explorer, student, scientist]) expect(text).not.toMatch(/NaN|undefined/);
  });

  it('handles a flat series without grammar slips', () => {
    const flat = summarizeSeries([1, 2, 3, 4].map((x) => ({ x, y: 5 })), { unit: 'ppm' });
    const text = chartCaption({ stats: flat, seriesLabel: 'CO₂', tier: 'explorer' });
    expect(text).toContain('It has stayed about the same');
    expect(text).not.toContain('gone stayed');
  });
});

describe('birth year', () => {
  it.each([
    ['', null, null],
    ['2009', 2009, null],
    [' 2012 ', 2012, null],
    ['1800', null, 'Pick a year between 1950 and 2024.'],
    ['2035', null, 'Pick a year between 1950 and 2024.'],
    ['2009.5', null, 'Use a whole year, like 2009.'],
    ['abcd', null, 'Use a whole year, like 2009.'],
  ] as const)('parses %j → year %s, error %s', (raw, year, error) => {
    const state = parseBirthYear(raw);
    expect(state.year).toBe(year);
    expect(state.error).toBe(error);
  });

  it('explains why a valid year cannot be marked on a series', () => {
    expect(birthYearNote(1950, 1950, 2025, 'Annual mean temperature', true)).toBeNull();
    expect(birthYearNote(1950, 1959, 2025, 'Atmospheric CO₂', true)).toMatch(/starts in 1959/);
    expect(birthYearNote(2024, 1900, 2025, 'Close approaches', true)).toBeNull();
    expect(birthYearNote(2024, 1900, 2023, 'Close approaches', true)).toMatch(/ends in 2023/);
    expect(birthYearNote(1975, 1950, 2025, 'Annual mean temperature', false)).toMatch(/no data point/);
  });

  it('covers all three tiers', () => {
    const tiers: ExplainTier[] = ['explorer', 'student', 'scientist'];
    expect(tiers.map((tier) => chartCaption({ stats: summarizeSeries([]), seriesLabel: 'x', tier })[0])).toEqual([
      'N',
      'N',
      'N',
    ]);
  });
});

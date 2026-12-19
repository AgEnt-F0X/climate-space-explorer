/**
 * Curated, verified context: event pins, data sources and glossary.
 *
 * Every number in a pin card is filled in from the bundled snapshot at load time (never typed by
 * hand), so a card can never drift from the curve it sits on. Narrative facts carry a source link.
 */
import type { DataPoint, SourceRef } from '../../shared/types';
import { formatDayFromDecimalYear } from '../datasets/dateMath';

const valueAt = (points: DataPoint[], year: number): number | undefined =>
  points.find((p) => Math.round(p.x) === year)?.y;

/** The most recent year before `year` whose value is lower than the value in `year`. */
const lastLowerYear = (points: DataPoint[], year: number): { year: number; value: number } | undefined => {
  const value = valueAt(points, year);
  if (value === undefined) return undefined;
  for (let i = points.length - 1; i >= 0; i -= 1) {
    if (points[i].x < year && points[i].y < value) return { year: Math.round(points[i].x), value: points[i].y };
  }
  return undefined;
};

/** The `count` highest years, warmest first. */
const topYears = (points: DataPoint[], count: number): DataPoint[] =>
  [...points].sort((a, b) => b.y - a.y).slice(0, count);

const lowestSince = (points: DataPoint[], fromYear: number): { low: DataPoint; since: DataPoint } | undefined => {
  const recent = points.filter((p) => p.x >= fromYear);
  if (recent.length === 0) return undefined;
  const low = recent.reduce((a, b) => (b.y < a.y ? b : a));
  const earlier = points.filter((p) => p.x < low.x && p.y < low.y);
  const since = earlier.length ? earlier[earlier.length - 1] : points[0];
  return { low, since };
};

export interface PinSpec {
  id: string;
  /** Only shown while this series is active or overlaid. */
  seriesId: string;
  /** Year on the x axis. A function returns undefined to drop the pin (e.g. threshold never reached). */
  x: number | ((points: DataPoint[]) => number | undefined);
  /** Bubble series: the exact event the pin belongs to. */
  locate?: (points: DataPoint[]) => DataPoint | undefined;
  title: string | ((points: DataPoint[]) => string);
  summary: (points: DataPoint[]) => string;
  sourceUrl: string;
  sourceLabel: string;
}

const f = (value: number | undefined, digits = 2): string =>
  value === undefined ? '—' : value.toFixed(digits);

export const PIN_SPECS: PinSpec[] = [
  // ── Global temperature anomaly ──────────────────────────────────────────────────────────────
  {
    id: 'pinatubo',
    seriesId: 'temp',
    x: 1992,
    title: '1991 Mt. Pinatubo eruption',
    summary: (points) => {
      const value = valueAt(points, 1992);
      const since = lastLowerYear(points, 1992);
      const tail = since ? `, the coolest year since ${since.year}` : '';
      return (
        `Mount Pinatubo in the Philippines erupted on 15 June 1991, sending nearly 20 million tons of ` +
        `sulfur dioxide into the stratosphere. The haze dimmed sunlight worldwide: 1992 reads ` +
        `${f(value)} °C above the 1951–1980 average${tail}.`
      );
    },
    sourceUrl: 'https://pubs.usgs.gov/fs/1997/fs113-97/',
    sourceLabel: 'USGS Fact Sheet 113-97',
  },
  {
    id: 'record-warmth',
    seriesId: 'temp',
    x: (points) => (points.length ? points.reduce((a, b) => (b.y > a.y ? b : a)).x : undefined),
    title: () => 'The three warmest years on record',
    summary: (points) => {
      const [a, b, c] = topYears(points, 3);
      return (
        `The warmest years in the whole record are ${Math.round(a.x)}, ${Math.round(b.x)} and ` +
        `${Math.round(c.x)}, led by ${Math.round(a.x)} at ${f(a.y)} °C above the 1951–1980 average. ` +
        `A strong El Niño added extra heat in 2023–24 on top of long-term, human-driven warming.`
      );    },
    sourceUrl: 'https://www.nasa.gov/news-release/temperatures-rising-nasa-confirms-2024-warmest-year-on-record',
    sourceLabel: 'NASA (2025)',
  },

  // ── Mauna Loa CO₂ ──────────────────────────────────────────────────────────────────────────
  {
    id: 'keeling-curve',
    seriesId: 'co2',
    x: (points) => points[0]?.x,
    title: 'The Keeling Curve begins',
    summary: (points) => {
      const first = points[0];
      return (
        `C. David Keeling started measuring CO₂ at Mauna Loa, Hawaii, in March 1958. ` +
        `The first full annual mean, ${Math.round(first.x)}, was ${f(first.y)} ppm.`
      );
    },
    sourceUrl: 'https://gml.noaa.gov/ccgg/trends/',
    sourceLabel: 'NOAA Global Monitoring Laboratory',
  },
  {
    id: 'first-above-420',
    seriesId: 'co2',
    x: (points) => points.find((p) => p.y >= 420)?.x,
    title: (points) => {
      const year = points.find((p) => p.y >= 420)?.x;
      return year === undefined ? '' : `${Math.round(year)}: past 420 ppm`;
    },
    summary: (points) => {
      const hit = points.find((p) => p.y >= 420);
      const first = points[0];
      const pct = hit && first ? ((hit.y / first.y - 1) * 100).toFixed(0) : '—';
      return (
        `In ${Math.round(hit?.x ?? 0)} the annual mean passed 420 ppm for the first time: ${f(hit?.y)} ppm, ` +
        `about ${pct}% higher than the first measurement in ${Math.round(first?.x ?? 0)}.`
      );
    },
    sourceUrl: 'https://gml.noaa.gov/ccgg/trends/',
    sourceLabel: 'NOAA Global Monitoring Laboratory',
  },

  // ── Sunspots ───────────────────────────────────────────────────────────────────────────────
  {
    id: 'halloween-2003',
    seriesId: 'sunspots',
    x: 2003,
    title: '2003 Halloween solar storms',
    summary: (points) => (
      `In late October and early November 2003 the Sun unleashed a series of huge flares, including ` +
      `the most powerful ever measured, on 4 November 2003. The storms disturbed satellites and radio ` +
      `communication on Earth. Yearly sunspot number in 2003: ${f(valueAt(points, 2003), 1)}.`
    ),
    sourceUrl: 'https://science.nasa.gov/sun/solar-storms-and-flares',
    sourceLabel: 'NASA Science',
  },
  {
    id: 'quiet-sun',
    seriesId: 'sunspots',
    x: (points) => lowestSince(points, 1950)?.low.x,
    title: (points) => {
      const found = lowestSince(points, 1950);
      return found ? `${Math.round(found.low.x)}: the quietest Sun in a century` : '';
    },
    summary: (points) => {
      const found = lowestSince(points, 1950);
      if (!found) return 'Sunspots fade to near zero about every 11 years.';
      return (
        `Sunspots fade to near zero about every 11 years. In ${Math.round(found.low.x)} the yearly mean ` +
        `dropped to ${f(found.low.y, 1)} — the lowest since ${Math.round(found.since.x)} (${f(found.since.y, 1)}).`
      );
    },
    sourceUrl: 'https://www.sidc.be/SILSO/datafiles',
    sourceLabel: 'SILSO',
  },

  // ── Asteroid close approaches ──────────────────────────────────────────────────────────────
  {
    id: 'duende-2013',
    seriesId: 'asteroidEvents',
    x: (points) => points.find((p) => p.label?.includes('Duende') && Math.floor(p.x) === 2013)?.x,
    locate: (points) => points.find((p) => p.label?.includes('Duende') && Math.floor(p.x) === 2013),
    title: '15 Feb 2013: asteroid Duende flies past',
    summary: () => (
      `The ~50-metre asteroid 2012 DA14, now named Duende, passed about 27,700 km above Earth's surface — ` +
      `inside the ring of communications satellites. Hours earlier an unrelated small asteroid had ` +
      `exploded over Chelyabinsk, Russia.`
    ),
    sourceUrl: 'https://cneos.jpl.nasa.gov/news/news177.html',
    sourceLabel: 'NASA CNEOS',
  },
  {
    id: 'closest-pass',
    seriesId: 'asteroidEvents',
    x: (points) => (points.length ? points.reduce((a, b) => (b.y < a.y ? b : a)).x : undefined),
    locate: (points) => (points.length ? points.reduce((a, b) => (b.y < a.y ? b : a)) : undefined),
    title: (points) => {
      const closest = points.length ? points.reduce((a, b) => (b.y < a.y ? b : a)) : undefined;
      return closest ? `${formatDayFromDecimalYear(closest.x)}: the closest pass in this chart` : '';
    },
    summary: (points) => {
      const closest = points.length ? points.reduce((a, b) => (b.y < a.y ? b : a)) : undefined;
      if (!closest) return 'No close approach found.';
      const size = closest.size ? `roughly ${Math.max(1, Math.round(closest.size))} m across` : 'of unknown size';
      return (
        `${closest.label ?? 'This asteroid'}, ${size}, swept by at a nominal ${f(closest.y, 3)} lunar ` +
        `distances — far inside the orbits of weather and TV satellites.`
      );
    },
    sourceUrl: 'https://cneos.jpl.nasa.gov/ca/',
    sourceLabel: 'NASA CNEOS close approaches',
  },
];

export const SOURCES: Record<'gistemp' | 'noaa' | 'silso' | 'cneos' | 'openMeteo' | 'ecmwf', SourceRef> = {
  gistemp: {
    id: 'gistemp',
    label: 'NASA GISS — GISTEMP v4',
    url: 'https://data.giss.nasa.gov/gistemp/',
    note: 'Global surface temperature anomaly vs the 1951–1980 average, 1880–2025',
  },
  noaa: {
    id: 'noaa-co2',
    label: 'NOAA Global Monitoring Laboratory — Mauna Loa CO₂',
    url: 'https://gml.noaa.gov/ccgg/trends/data.html',
    note: 'Annual mean CO₂, parts per million, 1959–2025',
  },
  silso: {
    id: 'silso',
    label: 'SILSO, Royal Observatory of Belgium — Sunspot Number v2.0',
    url: 'https://www.sidc.be/SILSO/datafiles',
    note: 'Yearly mean total sunspot number, 1749–2025',
  },
  cneos: {
    id: 'cneos-cad',
    label: 'NASA JPL CNEOS — Close Approach Data',
    url: 'https://cneos.jpl.nasa.gov/ca/',
    note: 'Close approaches within 5 lunar distances, 1900–2025',
  },
  openMeteo: {
    id: 'open-meteo',
    label: 'Open-Meteo Historical Weather API (ERA5)',
    url: 'https://open-meteo.com/en/docs/historical-weather-api',
    note: 'Daily mean temperature, aggregated to annual means',
  },
  ecmwf: {
    id: 'ecmwf-era5',
    label: 'ECMWF ERA5 reanalysis',
    url: 'https://www.ecmwf.int/en/forecasts/dataset/ecmwf-reanalysis-v5',
    note: 'The underlying climate reanalysis (1940–present)',
  },
};

/** Plain-English mini-glossary, keyed by the unit currently on screen. */
export const GLOSSARY: Record<string, { term: string; plain: string }> = {
  '°C': { term: '°C', plain: 'Degrees Celsius. Here: the average of every day’s mean temperature in the year.' },
  '°C anomaly': {
    term: '°C anomaly',
    plain: 'How far a year was above or below the 1951–1980 average. +1.0 means 1 degree warmer.',
  },
  ppm: { term: 'ppm', plain: 'Parts per million: out of every million air molecules, how many are CO₂.' },
  sunspots: { term: 'Sunspot number', plain: 'A daily count of dark spots on the Sun. More spots = a more active Sun.' },
  LD: {
    term: 'LD (lunar distance)',
    plain: 'The average Earth–Moon distance, about 384,400 km. 0.5 LD = halfway to the Moon.',
  },
  approaches: { term: 'Close approach', plain: 'An asteroid passing nearer than 5 lunar distances from Earth.' },
  R2: { term: 'R²', plain: 'How well a straight line fits the data, from 0 (no fit) to 1 (perfect fit).' },
};

/**
 * Turns the bundled snapshots into `ScienceDataset` objects.
 * All three curated datasets flow through the same shape as live city data and uploaded CSVs.
 */
import gistempJson from '../data/gistemp.json';
import co2Json from '../data/co2-mauna-loa.json';
import sunspotsJson from '../data/sunspots-silso.json';
import mumbaiJson from '../data/mumbai-era5.json';
import { PIN_SPECS, SOURCES, type PinSpec } from '../data/curated';
import type {
  AnomalyPin,
  DataPoint,
  DatasetOrigin,
  Place,
  ScienceDataset,
  Series,
  SeriesMeta,
} from '../../shared/types';
import type {
  AsteroidEvent,
  AsteroidSnapshot,
  CitySnapshot,
  YearValue,
  YearValueSnapshot,
} from './snapshotShapes';

const gistemp = gistempJson as unknown as YearValueSnapshot;
const co2 = co2Json as unknown as YearValueSnapshot;
const sunspots = sunspotsJson as unknown as YearValueSnapshot;
const mumbai = mumbaiJson as unknown as CitySnapshot;

export type CuratedId = 'city' | 'earth-sun' | 'asteroids';
export type EarthSeriesId = 'temp' | 'co2';

export const CURATED_IDS: readonly CuratedId[] = ['city', 'earth-sun', 'asteroids'];

/** Years after this are hidden in Draw It First for every curated dataset. */
export const CURATED_REVEAL_CUTOFF = 1995;

const toPoints = (pairs: YearValue[]): DataPoint[] => pairs.map(([x, y]) => ({ x, y }));

/** Whole-year range of a sorted series: the last year that actually has data, never the year after. */
const rangeOf = (points: DataPoint[]): { startYear: number; endYear: number } => {
  const last = points[points.length - 1]?.x ?? 0;
  return { startYear: Math.floor(points[0]?.x ?? 0), endYear: Number.isInteger(last) ? last : Math.floor(last) };
};

// ── Series metadata ───────────────────────────────────────────────────────────────────────────

const CITY_TEMP: SeriesMeta = {
  id: 'cityTemp',
  label: 'Annual mean temperature',
  unit: '°C',
  unitLong: '°C (annual mean)',
  kind: 'line',
  axis: 'left',
  color: '#38bdf8',
};

const GLOBAL_TEMP: SeriesMeta = {
  id: 'temp',
  label: 'Global temperature anomaly',
  unit: '°C anomaly',
  unitLong: '°C vs 1951–1980 average',
  kind: 'line',
  axis: 'left',
  color: '#38bdf8',
};

const CO2: SeriesMeta = {
  id: 'co2',
  label: 'Atmospheric CO₂ (Mauna Loa)',
  unit: 'ppm',
  unitLong: 'CO₂ (parts per million)',
  kind: 'line',
  axis: 'left',
  color: '#34d399',
};

const SUNSPOTS: SeriesMeta = {
  id: 'sunspots',
  label: 'Sunspot number',
  unit: 'sunspots',
  unitLong: 'Yearly mean sunspot number',
  kind: 'line',
  axis: 'right',
  color: '#f59e0b',
};

const ASTEROID_EVENTS: SeriesMeta = {
  id: 'asteroidEvents',
  label: 'Asteroid close approaches',
  unit: 'LD',
  unitLong: 'Miss distance (Earth–Moon distances)',
  kind: 'bubble',
  axis: 'left',
  color: '#38bdf8',
};

const APPROACHES_PER_YEAR: SeriesMeta = {
  id: 'approachesPerYear',
  label: 'Close approaches per year',
  unit: 'approaches',
  unitLong: 'Close approaches per year (within 5 lunar distances)',
  kind: 'line',
  axis: 'left',
  color: '#f59e0b',
};

// ── Snapshots → series ───────────────────────────────────────────────────────────────────────

const TEMP_POINTS = toPoints(gistemp.points);
const CO2_POINTS = toPoints(co2.points);
const SUNSPOT_POINTS = toPoints(sunspots.points);
const CITY_POINTS = toPoints(mumbai.points);
// ── Dataset builders ──────────────────────────────────────────────────────────────────────────

/** The bundled city, used as the default view and as the offline fallback for any failed city load. */
export const MUMBAI_PLACE: Place = {
  name: mumbai.meta.city,
  latitude: mumbai.meta.latitude,
  longitude: mumbai.meta.longitude,
};
export const MUMBAI_CITY_KEY = 'city:mumbai';

/** True for search results that resolve to the bundled city, so no network call is needed. */
export function isBundledCity(latitude: number, longitude: number): boolean {
  return (
    Math.abs(latitude - MUMBAI_PLACE.latitude) < 0.1 &&
    Math.abs(longitude - MUMBAI_PLACE.longitude) < 0.1
  );
}

export interface CityDatasetOverride {
  place: Place;
  points: DataPoint[];
  origin: DatasetOrigin;
}

/** Bundled Mumbai snapshot, or a live city when an override is supplied. */
export function buildCityDataset(override?: CityDatasetOverride): ScienceDataset {
  const place = override?.place ?? MUMBAI_PLACE;
  return {
    id: override ? `city:${place.latitude.toFixed(3)},${place.longitude.toFixed(3)}` : MUMBAI_CITY_KEY,
    kind: 'city',
    title: `${place.name} · Annual mean temperature`,
    subtitle: 'How the average temperature of each year has changed since 1950.',
    place,
    xUnit: 'year',
    series: [{ meta: CITY_TEMP, points: override?.points ?? CITY_POINTS }],
    activeSeriesId: CITY_TEMP.id,
    pins: [],
    sources: override ? [SOURCES.openMeteo] : [SOURCES.openMeteo, SOURCES.ecmwf],
    ...rangeOf(override?.points ?? CITY_POINTS),
    revealCutoff: CURATED_REVEAL_CUTOFF,
    origin: override?.origin ?? 'snapshot',
    notices: [],
    glossaryKeys: ['°C'],
  };
}

export function buildEarthSunDataset(options: { active: EarthSeriesId; overlay: boolean }): ScienceDataset {
  const activePoints = options.active === 'co2' ? CO2_POINTS : TEMP_POINTS;
  const { startYear, endYear } = rangeOf(activePoints);

  const series: Series[] = [
    { meta: GLOBAL_TEMP, points: TEMP_POINTS },
    { meta: CO2, points: CO2_POINTS },
    {
      meta: SUNSPOTS,
      // The overlay only needs the years the active series covers.
      points: SUNSPOT_POINTS.filter((p) => p.x >= startYear - 1 && p.x <= endYear + 1),
    },
  ];

  return {
    id: 'earth-sun',
    kind: 'earth-sun',
    title: options.active === 'co2' ? 'Earth × Sun · CO₂ and sunspots' : 'Earth × Sun · Temperature and sunspots',
    subtitle:
      options.active === 'co2'
        ? 'CO₂ measured in Hawaii, with the Sun’s 11-year activity cycle overlaid.'
        : 'How warm each year was compared with 1951–1980, with the Sun’s 11-year activity cycle overlaid.',
    xUnit: 'year',
    series,
    activeSeriesId: options.active,
    overlaySeriesId: options.overlay ? SUNSPOTS.id : undefined,
    pins: [],
    sources: options.active === 'co2' ? [SOURCES.noaa, SOURCES.silso] : [SOURCES.gistemp, SOURCES.silso],
    startYear,
    endYear,
    revealCutoff: CURATED_REVEAL_CUTOFF,
    origin: 'snapshot',
    notices: [],
    glossaryKeys: ['°C anomaly', 'ppm', 'sunspots'],
  };
}

/** `[decimalYear, missDistanceLD, diameterM | null, estimatedFromH, name]` → bubble points. */
export function asteroidEventsToPoints(events: AsteroidEvent[]): DataPoint[] {
  return events.map(([x, distance, diameter, estimated, name]) => ({
    x,
    y: distance,
    size: diameter,
    sizeEstimated: estimated === 1,
    label: name,
  }));
}

export function buildAsteroidsDataset(snapshot: AsteroidSnapshot): ScienceDataset {
  const eventPoints = asteroidEventsToPoints(snapshot.events);
  const perYearPoints = toPoints(snapshot.approachesPerYear);

  return {
    id: 'asteroids',
    kind: 'asteroids',
    title: 'Space: Asteroids · Close approaches to Earth',
    subtitle:
      'Every asteroid that passed within 5 Moon-distances of Earth, 1900–2025. Lower on the chart means a closer pass.',
    xUnit: 'date',
    series: [
      { meta: ASTEROID_EVENTS, points: eventPoints },
      { meta: APPROACHES_PER_YEAR, points: perYearPoints },
    ],
    activeSeriesId: ASTEROID_EVENTS.id,
    pins: [],
    sources: [SOURCES.cneos],
    ...rangeOf(eventPoints),
    revealCutoff: CURATED_REVEAL_CUTOFF,
    origin: 'snapshot',
    notices: [],
    glossaryKeys: ['LD', 'approaches'],
  };
}

let asteroidDatasetPromise: Promise<ScienceDataset> | null = null;

/**
 * The asteroid snapshot is ~300 KB, so it lives in its own chunk and is fetched on demand
 * (the app calls this once after first paint). The promise is cached; a failed load can be retried.
 */
export function loadAsteroidsDataset(): Promise<ScienceDataset> {
  asteroidDatasetPromise ??= import('../data/asteroids-cad.json')
    .then((module) => buildAsteroidsDataset((module.default ?? module) as unknown as AsteroidSnapshot))
    .catch((error: unknown) => {
      asteroidDatasetPromise = null;
      throw error;
    });
  return asteroidDatasetPromise;
}

// ── Accessors ─────────────────────────────────────────────────────────────────────────────────

export function getSeries(dataset: ScienceDataset, id: string | undefined): Series | undefined {
  return id ? dataset.series.find((series) => series.meta.id === id) : undefined;
}

/** A pin plus its resolved position on the chart. */
export interface ResolvedPin {
  pin: AnomalyPin;
  y: number;
}

/**
 * Materializes curated pins with their y position taken from the series they belong to.
 * Pins whose lookup fails (threshold never reached, event missing) are dropped.
 */
export function resolvePins(dataset: ScienceDataset, specs: PinSpec[] = PIN_SPECS): ResolvedPin[] {
  if (specs === PIN_SPECS && dataset.pins.length > 0) {
    return dataset.pins.map((pin) => ({ pin, y: pin.y ?? 0 }));
  }

  const resolved: ResolvedPin[] = [];

  for (const spec of specs) {
    const series = getSeries(dataset, spec.seriesId);
    if (!series) continue;

    const x = typeof spec.x === 'function' ? spec.x(series.points) : spec.x;
    if (x === undefined || !Number.isFinite(x)) continue;

    const target = spec.locate
      ? spec.locate(series.points)
      : series.points.find((p) => Math.round(p.x) === Math.round(x));
    if (!target) continue;

    resolved.push({
      y: target.y,
      pin: {
        id: spec.id,
        x: target.x,
        y: target.y,
        seriesId: spec.seriesId,
        title: typeof spec.title === 'function' ? spec.title(series.points) : spec.title,
        summary: spec.summary(series.points),
        sourceUrl: spec.sourceUrl,
        sourceLabel: spec.sourceLabel,
      },
    });
  }

  return resolved;
}

export { mumbai as MUMBAI_SNAPSHOT };

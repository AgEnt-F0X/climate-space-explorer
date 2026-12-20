import type { DataPoint } from '../../shared/types';
import { aggregateAnnualDaily } from './aggregate';
import { cityCacheKey as makeCacheKey } from './geocoding';

/**
 * Live annual temperature for any city, from the Open-Meteo ERA5 archive (no key, CORS-enabled).
 * Daily means are aggregated with the same `>= 330` valid-day rule as the bundled snapshot,
 * so live and offline cities are computed identically.
 */

export const ARCHIVE_ENDPOINT = 'https://archive-api.open-meteo.com/v1/archive';
export const CITY_START_DATE = '1950-01-01';
export const CITY_END_DATE = '2025-12-31';
export const CITY_REQUEST_TIMEOUT_MS = 30_000;

/** Three sequential ~25-year windows, used when the full 76-year request is rejected (HTTP 400/413). */
export const CITY_CHUNKS: readonly (readonly [string, string])[] = [
  ['1950-01-01', '1974-12-31'],
  ['1975-01-01', '1999-12-31'],
  ['2000-01-01', CITY_END_DATE],
];

/** Statuses that mean "this request is too big" and are worth retrying in smaller pieces. */
const CHUNK_FALLBACK_STATUSES: readonly number[] = [400, 413];

export type CityClimateErrorCode = 'timeout' | 'http' | 'network' | 'invalid' | 'empty';

export class CityClimateError extends Error {
  readonly code: CityClimateErrorCode;

  constructor(message: string, code: CityClimateErrorCode) {
    super(message);
    this.name = 'CityClimateError';
    this.code = code;
  }
}

export function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

const abortError = (): DOMException => new DOMException('Aborted', 'AbortError');

export function buildCityUrl(latitude: number, longitude: number, startDate: string, endDate: string): string {
  return (
    `${ARCHIVE_ENDPOINT}?latitude=${latitude}&longitude=${longitude}` +
    `&start_date=${startDate}&end_date=${endDate}&daily=temperature_2m_mean&models=era5`
  );
}

export { makeCacheKey as cityCacheKey };

/** Daily means → one point per calendar year that has at least 330 valid days. */
export function aggregateDailyToAnnual(
  times: readonly (string | null)[],
  values: readonly (number | null)[],
): DataPoint[] {
  return aggregateAnnualDaily(times, values).map(({ year, mean }) => ({ x: year, y: mean }));
}

interface DailySeries {
  times: (string | null)[];
  values: (number | null)[];
}

const CACHE_PREFIX = 'sc5_city_v1_';

function safeGetCache(key: string): DataPoint[] | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length >= 10 ? parsed : null;
  } catch {
    return null;
  }
}

function safeSetCache(key: string, points: DataPoint[]): void {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(points));
  } catch {
    // Ignore QuotaExceededError or restricted storage
  }
}

export function clearCityCache(): void {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(CACHE_PREFIX))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Restricted storage: nothing to clear
  }
}

/** True when a previously loaded series for this city is stored, so showing it needs no network. */
export function hasCachedCitySeries(cityKey: string): boolean {
  return safeGetCache(cityKey) !== null;
}

async function fetchDailyWindow(
  latitude: number,
  longitude: number,
  startDate: string,
  endDate: string,
  signal: AbortSignal,
): Promise<DailySeries> {
  const res = await fetch(buildCityUrl(latitude, longitude, startDate, endDate), { signal });
  if (!res.ok) throw new CityClimateError(`Open-Meteo HTTP ${res.status}`, 'http');

  const json = (await res.json()) as { daily?: { time?: unknown; temperature_2m_mean?: unknown } };
  const { time, temperature_2m_mean } = json.daily ?? {};
  if (!Array.isArray(time) || !Array.isArray(temperature_2m_mean)) {
    throw new CityClimateError('Open-Meteo returned no daily data', 'invalid');
  }
  return {
    times: time.map((day) => (typeof day === 'string' ? day : null)),
    values: temperature_2m_mean.map((value) => (typeof value === 'number' && Number.isFinite(value) ? value : null)),
  };
}

/** Merges chunked windows in order, dropping any overlap so no day is counted twice. */
export function mergeDailyWindows(windows: readonly DailySeries[]): DailySeries {
  const seen = new Set<string>();
  const times: (string | null)[] = [];
  const values: (number | null)[] = [];
  for (const window of windows) {
    const length = Math.min(window.times.length, window.values.length);
    for (let i = 0; i < length; i += 1) {
      const day = window.times[i];
      if (day === null || seen.has(day)) continue;
      seen.add(day);
      times.push(day);
      values.push(window.values[i]);
    }
  }
  return { times, values };
}

/** HTTP status carried by a `CityClimateError('http')`, or null for any other failure. */
function httpStatusOf(error: unknown): number | null {
  if (!(error instanceof CityClimateError) || error.code !== 'http') return null;
  const match = /HTTP (\d{3})$/.exec(error.message);
  return match ? Number(match[1]) : null;
}

/**
 * Fetches (or restores from localStorage) the annual mean temperature series for one city.
 *
 * Race safety: an `externalSignal` abort (the user switched cities) is forwarded to `fetch` and
 * re-thrown as `AbortError` so the caller can ignore it; the 30 s timeout aborts the same request
 * but surfaces as `CityClimateError('timeout')` so the caller can fall back to the snapshot.
 */
export async function fetchCityAnnualSeries(
  cityKey: string,
  lat: number,
  lon: number,
  externalSignal?: AbortSignal,
): Promise<{ points: DataPoint[]; fromCache: boolean }> {
  const cached = safeGetCache(cityKey);
  if (cached) return { points: cached, fromCache: true };

  // An already-aborted caller never fires the listener below: bail out before arming anything.
  if (externalSignal?.aborted) throw abortError();

  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, CITY_REQUEST_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort);

  try {
    let daily: DailySeries;
    try {
      daily = await fetchDailyWindow(lat, lon, CITY_START_DATE, CITY_END_DATE, controller.signal);
    } catch (error) {
      // The caller moved on: let the AbortError through untouched.
      if (externalSignal?.aborted) throw error;
      if (timedOut) throw new CityClimateError('Open-Meteo request timed out', 'timeout');

      const status = httpStatusOf(error);
      if (status === null || !CHUNK_FALLBACK_STATUSES.includes(status)) {
        if (error instanceof CityClimateError) throw error;
        if (isAbortError(error)) throw error;
        throw new CityClimateError('Could not reach Open-Meteo', 'network');
      }

      // Single 76-year request rejected: retry as three sequential ~25-year chunks, then merge.
      const windows: DailySeries[] = [];
      for (const [startDate, endDate] of CITY_CHUNKS) {
        try {
          windows.push(await fetchDailyWindow(lat, lon, startDate, endDate, controller.signal));
        } catch (chunkError) {
          if (externalSignal?.aborted) throw chunkError;
          if (timedOut) throw new CityClimateError('Open-Meteo request timed out', 'timeout');
          if (chunkError instanceof CityClimateError || isAbortError(chunkError)) throw chunkError;
          throw new CityClimateError('Could not reach Open-Meteo', 'network');
        }
      }
      daily = mergeDailyWindows(windows);
    }

    const points = aggregateDailyToAnnual(daily.times, daily.values);
    if (points.length < 10) throw new CityClimateError('Insufficient annual records', 'empty');
    safeSetCache(cityKey, points);
    return { points, fromCache: false };
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

/** Short, human-readable reason for a failed city load; null when the request was simply superseded. */
export function describeCityError(error: unknown): string | null {
  if (isAbortError(error)) return null;
  if (error instanceof CityClimateError) {
    switch (error.code) {
      case 'timeout':
        return 'The request timed out.';
      case 'network':
        return 'The data service could not be reached.';
      case 'empty':
        return 'Not enough recorded years for this place.';
      case 'invalid':
        return 'The data service returned an unexpected response.';
      default:
        // HTTP 429: Open-Meteo throttles short bursts of requests (e.g. quickly switching cities).
        return /HTTP 429\b/.test(error.message)
          ? 'The data service is busy right now. Try again in a minute.'
          : 'The data service is unavailable right now.';
    }
  }
  return 'Something went wrong loading this city.';
}

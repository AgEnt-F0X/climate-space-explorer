/**
 * City search against the free Open-Meteo geocoding API (no key, CORS-enabled).
 * The combobox debounces calls; this module stays pure so it can be unit-tested with a mocked fetch.
 */

export interface GeoPlace {
  name: string;
  admin1?: string;
  country?: string;
  latitude: number;
  longitude: number;
}

export const GEOCODING_ENDPOINT = 'https://geocoding-api.open-meteo.com/v1/search';
export const SEARCH_DEBOUNCE_MS = 300;
export const MIN_QUERY_CHARS = 2;
const SEARCH_TIMEOUT_MS = 8_000;
const MAX_RESULTS = 5;

/** True when a query is long enough to be worth a network call ("" and "a" → false). */
export function isSearchableQuery(query: string): boolean {
  return query.trim().length >= MIN_QUERY_CHARS;
}

/** "Pune, Maharashtra, India" — trailing parts are dropped when the API omits them. */
export function formatPlaceName(place: Pick<GeoPlace, 'name' | 'admin1' | 'country'>): string {
  return [place.name, place.admin1, place.country].filter((part) => part && part.trim().length > 0).join(', ');
}

/**
 * Cache key for a place. Open-Meteo resolves coordinates to a ~0.1° grid, so three decimals
 * (~110 m) is exact enough and keeps nearby searches for the same city on one entry.
 */
export function cityCacheKey(latitude: number, longitude: number): string {
  return `${latitude.toFixed(3)},${longitude.toFixed(3)}`;
}

const isFiniteCoordinate = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Reads `{ results: [...] }`; an error body or a miss (`{}`) both yield an empty list. */
export function parseGeocodingResponse(json: unknown): GeoPlace[] {
  if (!json || typeof json !== 'object') return [];
  const results = (json as { results?: unknown }).results;
  if (!Array.isArray(results)) return [];

  const places: GeoPlace[] = [];
  for (const item of results) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.name !== 'string' || record.name.trim() === '') continue;
    if (!isFiniteCoordinate(record.latitude) || !isFiniteCoordinate(record.longitude)) continue;

    places.push({
      name: record.name.trim(),
      ...(typeof record.admin1 === 'string' && record.admin1 ? { admin1: record.admin1 } : {}),
      ...(typeof record.country === 'string' && record.country ? { country: record.country } : {}),
      latitude: record.latitude,
      longitude: record.longitude,
    });
    if (places.length >= MAX_RESULTS) break;
  }
  return places;
}

export function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

const abortError = (): DOMException => new DOMException('Aborted', 'AbortError');

// Successful lookups are memoized for the session (a miss for "asdfghjkl" stays a miss);
// failed requests are not cached so a retry can succeed.
const queryCache = new Map<string, GeoPlace[]>();

export async function searchCities(query: string, externalSignal?: AbortSignal): Promise<GeoPlace[]> {
  const text = query.trim();
  if (!isSearchableQuery(text)) return [];

  const cacheKey = text.toLowerCase();
  const cached = queryCache.get(cacheKey);
  if (cached) return cached;

  // An already-aborted caller never fires the listener below: bail out before arming anything.
  if (externalSignal?.aborted) throw abortError();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort);

  try {
    const url = `${GEOCODING_ENDPOINT}?name=${encodeURIComponent(text)}&count=${MAX_RESULTS}&language=en&format=json`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`Geocoding HTTP ${res.status}`);
    const places = parseGeocodingResponse(await res.json());
    queryCache.set(cacheKey, places);
    return places;
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

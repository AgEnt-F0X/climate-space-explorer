import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CITY_CHUNKS,
  CITY_REQUEST_TIMEOUT_MS,
  CityClimateError,
  aggregateDailyToAnnual,
  clearCityCache,
  describeCityError,
  fetchCityAnnualSeries,
  isAbortError,
} from '../datasets/cityClimate';
import {
  MIN_QUERY_CHARS,
  SEARCH_DEBOUNCE_MS,
  cityCacheKey,
  formatPlaceName,
  isSearchableQuery,
  parseGeocodingResponse,
  searchCities,
  type GeoPlace,
} from '../datasets/geocoding';
import {
  cityDatasetFor,
  citySelectionFromPlace,
  DEFAULT_CITY,
  initialCitySelection,
  OFFLINE_SNAPSHOT_NOTICE,
  type CityLoadState,
  type CitySelection,
} from '../hooks/useDataset';
import { MUMBAI_CITY_KEY, MUMBAI_PLACE, buildCityDataset, getSeries } from '../datasets/registry';
import { cityFallbackNotice } from '../utils/captions';

// ── Test helpers ──────────────────────────────────────────────────────────────────────────────

/** Map-backed localStorage that also exposes stored keys as own properties, like the real one. */
function installLocalStorage(options: { getThrows?: boolean; setThrows?: boolean } = {}) {
  const store = new Map<string, string>();
  const api = {
    getItem: vi.fn((key: string) => {
      if (options.getThrows) throw new DOMException('Access is denied', 'SecurityError');
      return store.get(key) ?? null;
    }),
    setItem: vi.fn((key: string, value: string) => {
      if (options.setThrows) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      store.set(key, value);
      Object.defineProperty(api, key, { value, enumerable: true, configurable: true });
    }),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
      delete (api as Record<string, unknown>)[key];
    }),
  };
  Object.defineProperty(api, 'length', { get: () => store.size });
  vi.stubGlobal('localStorage', api);
  return { api, store };
}

const isLeap = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Synthetic daily means ("Mumbai-like" 27 °C with a seasonal swing and a slight warming trend). */
function dailyRange(startYear: number, endYear: number, lastYearDays?: number) {
  const times: string[] = [];
  const values: (number | null)[] = [];
  for (let year = startYear; year <= endYear; year += 1) {
    const limit = year === endYear && lastYearDays !== undefined ? lastYearDays : isLeap(year) ? 366 : 365;
    for (let day = 0; day < limit; day += 1) {
      times.push(new Date(Date.UTC(year, 0, 1 + day)).toISOString().slice(0, 10));
      values.push(27 + 1.5 * Math.sin((2 * Math.PI * day) / 365) + (year - 1950) * 0.015);
    }
  }
  return { times, values };
}

const dailyBody = (startYear: number, endYear: number, lastYearDays?: number) => ({
  daily: { time: dailyRange(startYear, endYear, lastYearDays).times, temperature_2m_mean: dailyRange(startYear, endYear, lastYearDays).values },
});

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const REYKJAVIK: CitySelection = { key: cityCacheKey(64.15, -21.94), name: 'Reykjavik', latitude: 64.15, longitude: -21.94 };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ── Live city climate ─────────────────────────────────────────────────────────────────────────

describe('fetchCityAnnualSeries', () => {
  it('fetches the full window with lowercase models=era5, aggregates per year, and caches in localStorage', async () => {
    const { api } = installLocalStorage();
    const fetchMock = vi.fn(async (_url: string) => jsonResponse(dailyBody(1950, 2024)));
    vi.stubGlobal('fetch', fetchMock);

    const first = await fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude);
    expect(first.fromCache).toBe(false);
    expect(first.points).toHaveLength(75); // 1950–2024, one mean per calendar year
    expect(first.points[0].x).toBe(1950);
    expect(first.points[0].y).toBeGreaterThan(26.5);
    expect(first.points[0].y).toBeLessThan(27.5);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.origin + url.pathname).toBe('https://archive-api.open-meteo.com/v1/archive');
    expect(url.searchParams.get('models')).toBe('era5');
    expect(url.searchParams.get('daily')).toBe('temperature_2m_mean');
    expect(url.searchParams.get('start_date')).toBe('1950-01-01');
    expect(url.searchParams.get('end_date')).toBe('2025-12-31');
    expect(url.searchParams.get('latitude')).toBe('64.15');

    expect(api.setItem).toHaveBeenCalledTimes(1);
    expect(api.setItem.mock.calls[0][0]).toBe(`sc5_city_v1_${REYKJAVIK.key}`);

    // Second call is served from the cache: no network.
    const second = await fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude);
    expect(second.fromCache).toBe(true);
    expect(second.points).toEqual(first.points);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('drops years with fewer than 330 valid days so a half-finished year never masquerades as an annual mean', () => {
    const { times, values } = dailyRange(2018, 2021, 120); // 2021 only has 120 days
    const points = aggregateDailyToAnnual(times, values);
    expect(points.map((p) => p.x)).toEqual([2018, 2019, 2020]);

    // Sentinel-style gaps count against the threshold too.
    const gappy = values.map((value, index) => (index % 2 === 0 ? null : value));
    expect(aggregateDailyToAnnual(times, gappy)).toEqual([]);
  });

  it('falls back to three ~25-year sequential chunks and merges them when the full request is rejected with HTTP 400', async () => {
    installLocalStorage();
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.searchParams.get('start_date') === '1950-01-01' && url.searchParams.get('end_date') === '2025-12-31') {
        return jsonResponse({ error: true, reason: 'Too many days requested' }, 400);
      }
      const start = Number(url.searchParams.get('start_date')?.slice(0, 4));
      const end = Number(url.searchParams.get('end_date')?.slice(0, 4));
      return jsonResponse(dailyBody(start, end));
    });
    vi.stubGlobal('fetch', fetchMock);

    const { points, fromCache } = await fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude);

    expect(fetchMock).toHaveBeenCalledTimes(4);
    const windows = fetchMock.mock.calls.slice(1).map((call) => {
      const url = new URL(String(call[0]));
      return [url.searchParams.get('start_date'), url.searchParams.get('end_date')];
    });
    expect(windows).toEqual(CITY_CHUNKS);
    expect(fromCache).toBe(false);
    expect(points).toHaveLength(76); // 1950–2025, merged without gaps or duplicates
    expect(points[0].x).toBe(1950);
    expect(points[75].x).toBe(2025);
  });

  it('keeps working when localStorage is unavailable (private browsing, quota exceeded)', async () => {
    const { api } = installLocalStorage({ getThrows: true, setThrows: true });
    const fetchMock = vi.fn(async () => jsonResponse(dailyBody(1950, 2024)));
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude);
    expect(result.points).toHaveLength(75);
    expect(api.setItem).toHaveBeenCalledTimes(1); // attempted, swallowed

    // Nothing was stored, so the next call fetches again instead of crashing.
    const again = await fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude);
    expect(again.fromCache).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(() => clearCityCache()).not.toThrow();
  });

  it('rejects with AbortError and caches nothing when the user switches cities mid-fetch', async () => {
    const { api } = installLocalStorage();
    const fetchMock = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    const pending = fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude, controller.signal);
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(api.setItem).not.toHaveBeenCalled();
    expect(isAbortError(new DOMException('Aborted', 'AbortError'))).toBe(true);
    expect(isAbortError(new CityClimateError('x', 'http'))).toBe(false);
  });

  it('does not touch the network for a signal that is already aborted', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    controller.abort();

    await expect(
      fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude, controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('turns the 15 s timeout into a timeout error (not AbortError) so the UI can fall back', async () => {
    installLocalStorage();
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const pending = fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude);
    const assertion = expect(pending).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(CITY_REQUEST_TIMEOUT_MS);
    await assertion;
  });

  it('surfaces HTTP 500 as a CityClimateError without chunk retries or caching', async () => {
    const { api } = installLocalStorage();
    const fetchMock = vi.fn(async (_url: string) => jsonResponse({ error: true }, 500));
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude)).rejects.toBeInstanceOf(
      CityClimateError,
    );
    await expect(fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude)).rejects.toMatchObject({
      code: 'http',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(api.setItem).not.toHaveBeenCalled();
  });

  it('explains a rate-limited (HTTP 429) burst without retrying in chunks', async () => {
    installLocalStorage();
    const fetchMock = vi.fn(async (_url: string) => jsonResponse({ error: true, reason: 'limit' }, 429));
    vi.stubGlobal('fetch', fetchMock);

    let failure: unknown;
    try {
      await fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude);
    } catch (error) {
      failure = error;
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(describeCityError(failure)).toBe('The data service is busy right now. Try again in a minute.');
    expect(describeCityError(new DOMException('Aborted', 'AbortError'))).toBeNull();
  });

  it('treats a successful response with too few annual records as an error and caches nothing', async () => {
    const { api } = installLocalStorage();
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(dailyBody(2020, 2024))));
    await expect(
      fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude),
    ).rejects.toMatchObject({ code: 'empty' });
    expect(api.setItem).not.toHaveBeenCalled();
  });
});

// ── Graceful fallback to the bundled snapshot ─────────────────────────────────────────────────

describe('city dataset fallback (never a blank chart)', () => {
  it('keeps the snapshot on screen while loading, then swaps in the live series once it arrives', async () => {
    installLocalStorage();
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(dailyBody(1950, 2024))));
    const loading: CityLoadState = { status: 'loading', name: 'Reykjavik' };

    const duringLoad = cityDatasetFor(REYKJAVIK, null, loading);
    expect(duringLoad.id).toBe(MUMBAI_CITY_KEY);
    expect(duringLoad.origin).toBe('snapshot');
    expect(getSeries(duringLoad, duringLoad.activeSeriesId)?.points.length).toBeGreaterThan(10);

    const { points, fromCache } = await fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude);
    const live = cityDatasetFor(REYKJAVIK, { key: REYKJAVIK.key, place: REYKJAVIK, points, fromCache }, {
      status: 'ready',
      name: 'Reykjavik',
      fromCache,
    });
    expect(live.id).toBe(`city:${REYKJAVIK.key}`);
    expect(live.origin).toBe('live');
    expect(live.place?.name).toBe('Reykjavik');
    expect(live.title).toBe('Reykjavik · Annual mean temperature');
    expect(getSeries(live, live.activeSeriesId)?.points).toHaveLength(75);
    expect(live.revealCutoff).toBe(1995);

    // Switching to a third city keeps the last loaded chart until the new one is ready.
    const tokyo: CitySelection = { key: cityCacheKey(35.69, 139.69), name: 'Tokyo', latitude: 35.69, longitude: 139.69 };
    const liveReykjavik = { key: REYKJAVIK.key, place: REYKJAVIK, points, fromCache };
    expect(cityDatasetFor(tokyo, liveReykjavik, { status: 'loading', name: 'Tokyo' }).place?.name).toBe('Reykjavik');
    // Going back to the bundled city never shows a stale live series.
    expect(cityDatasetFor(DEFAULT_CITY, liveReykjavik, { status: 'idle', name: 'Mumbai' }).id).toBe(MUMBAI_CITY_KEY);
  });

  it('falls back to the bundled Mumbai snapshot with an "Offline snapshot" notice after HTTP 500', async () => {
    installLocalStorage();
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: true }, 500)));

    let failure: unknown;
    try {
      await fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(CityClimateError);

    const failed: CityLoadState = { status: 'error', name: 'Reykjavik', message: 'The data service is unavailable right now.' };
    const dataset = cityDatasetFor(REYKJAVIK, null, failed);

    expect(dataset.id).toBe(MUMBAI_CITY_KEY);
    expect(dataset.title).toBe('Mumbai · Annual mean temperature');
    expect(dataset.origin).toBe('snapshot');
    expect(dataset.notices).toEqual([OFFLINE_SNAPSHOT_NOTICE]);
    expect(getSeries(dataset, dataset.activeSeriesId)?.points).toEqual(
      getSeries(buildCityDataset(), dataset.activeSeriesId)?.points,
    );

    const notice = cityFallbackNotice(failed, DEFAULT_CITY.name);
    expect(notice?.tone).toBe('error');
    expect(notice?.text).toContain('Reykjavik');
    expect(notice?.text).toContain('offline Mumbai snapshot');
    expect(cityFallbackNotice({ status: 'loading', name: 'Reykjavik' }, 'Mumbai')).toBeNull();
    expect(cityFallbackNotice({ status: 'ready', name: 'Reykjavik', fromCache: false }, 'Mumbai')).toBeNull();  });
});

// ── Geocoding ─────────────────────────────────────────────────────────────────────────────────

describe('city geocoding', () => {
  it('never fetches for an empty or 1-character query', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(isSearchableQuery('')).toBe(false);
    expect(isSearchableQuery('a')).toBe(false);
    expect(isSearchableQuery(' a ')).toBe(false);
    expect(isSearchableQuery('pu')).toBe(true);
    expect(MIN_QUERY_CHARS).toBe(2);
    expect(SEARCH_DEBOUNCE_MS).toBe(300);

    expect(await searchCities('')).toEqual([]);
    expect(await searchCities('a')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns an empty list for a non-existent city so the UI can show "No city found"', async () => {
    const fetchMock = vi.fn(async (_url: string) => jsonResponse({ generationtime_ms: 0.04 }));
    vi.stubGlobal('fetch', fetchMock);

    expect(await searchCities('asdfghjkl-zz')).toEqual([]);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.origin + url.pathname).toBe('https://geocoding-api.open-meteo.com/v1/search');
    expect(url.searchParams.get('name')).toBe('asdfghjkl-zz');
    expect(url.searchParams.get('count')).toBe('5');
    expect(url.searchParams.get('language')).toBe('en');
    expect(url.searchParams.get('format')).toBe('json');
  });

  it('parses up to five clean results and formats labels', () => {
    const results = Array.from({ length: 8 }, (_, i) => ({
      name: `City ${i}`,
      latitude: 10 + i,
      longitude: 20 - i,
      admin1: 'Somewhere',
      country: 'Countryland',
      country_code: 'XX',
    }));
    const places = parseGeocodingResponse({ results: [...results, { name: '' }, { latitude: 'x' }, null] });
    expect(places).toHaveLength(5);
    expect(places[0]).toEqual({
      name: 'City 0',
      admin1: 'Somewhere',
      country: 'Countryland',
      latitude: 10,
      longitude: 20,
    });
    expect(formatPlaceName(places[0])).toBe('City 0, Somewhere, Countryland');
    expect(formatPlaceName({ name: 'Pune' })).toBe('Pune');
    expect(parseGeocodingResponse({ error: true, reason: 'bad' })).toEqual([]);
    expect(parseGeocodingResponse(null)).toEqual([]);
  });

  it('reuses the bundled snapshot for results on the bundled city and keys every other place by coordinates', () => {
    const here: GeoPlace = { name: 'Mumbai', latitude: MUMBAI_PLACE.latitude + 0.01, longitude: MUMBAI_PLACE.longitude - 0.01 };
    expect(citySelectionFromPlace(here).key).toBe(MUMBAI_CITY_KEY);
    expect(citySelectionFromPlace(REYKJAVIK).key).toBe(cityCacheKey(64.15, -21.94));
    expect(cityCacheKey(64.1512345, -21.939876)).toBe('64.151,-21.940');
    expect(DEFAULT_CITY.key).toBe(MUMBAI_CITY_KEY);
  });

  it('opens on the bundled 1950–2025 snapshot without any live fetch unless a saved city is already cached', async () => {
    installLocalStorage();
    const fetchMock = vi.fn(async (_url: string) => jsonResponse(dailyBody(1950, 2024)));
    vi.stubGlobal('fetch', fetchMock);

    const bundled = cityDatasetFor(DEFAULT_CITY, null, { status: 'idle', name: DEFAULT_CITY.name });
    expect(bundled).toMatchObject({ id: MUMBAI_CITY_KEY, origin: 'snapshot', startYear: 1950, endYear: 2025 });
    expect(getSeries(bundled, bundled.activeSeriesId)?.points).toHaveLength(76);

    expect(initialCitySelection(null)).toEqual(DEFAULT_CITY);
    expect(initialCitySelection(DEFAULT_CITY)).toEqual(DEFAULT_CITY);
    // A saved city with no cached series (e.g. its load was throttled last time) must not refetch on load.
    expect(initialCitySelection(REYKJAVIK)).toEqual(DEFAULT_CITY);
    expect(fetchMock).not.toHaveBeenCalled();

    // Once the user has loaded that city, the next visit reopens it — from the cache, still no network.
    await fetchCityAnnualSeries(REYKJAVIK.key, REYKJAVIK.latitude, REYKJAVIK.longitude);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(initialCitySelection(REYKJAVIK)).toEqual(REYKJAVIK);
  });

  it('rejects with AbortError when the lookup is cancelled', async () => {
    const fetchMock = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const pending = searchCities('cancelled-place', controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

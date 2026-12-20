import { useEffect, useMemo, useRef, useState } from 'react';
import type { DataPoint, ScienceDataset } from '../../shared/types';
import { describeCityError, fetchCityAnnualSeries, hasCachedCitySeries, isAbortError } from '../datasets/cityClimate';
import { cityCacheKey, formatPlaceName, type GeoPlace } from '../datasets/geocoding';
import {
  buildCityDataset,
  isBundledCity,
  MUMBAI_CITY_KEY,
  MUMBAI_PLACE,
} from '../datasets/registry';

/** A resolved place plus the cache key its live series is stored under. */
export interface CitySelection extends GeoPlace {
  key: string;
}

export type CityLoadState =
  /** The bundled snapshot, or a previously loaded city while its replacement is still loading. */
  | { status: 'idle'; name: string }
  | { status: 'loading'; name: string }
  | { status: 'ready'; name: string; fromCache: boolean }
  | { status: 'error'; name: string; message: string };

export const OFFLINE_SNAPSHOT_NOTICE = 'Offline snapshot';

export const DEFAULT_CITY: CitySelection = {
  key: MUMBAI_CITY_KEY,
  name: MUMBAI_PLACE.name,
  country: 'India',
  latitude: MUMBAI_PLACE.latitude,
  longitude: MUMBAI_PLACE.longitude,
};

/** Turns a geocoding result into a selection; results on the bundled city reuse the snapshot. */
export function citySelectionFromPlace(place: GeoPlace): CitySelection {
  if (isBundledCity(place.latitude, place.longitude)) {
    return { ...place, key: MUMBAI_CITY_KEY };
  }
  return { ...place, key: cityCacheKey(place.latitude, place.longitude) };
}

/**
 * The city a fresh page opens on: the bundled city, or another saved city only when its series
 * is already cached — so loading the page never calls Open-Meteo (only an explicit search does).
 */
export function initialCitySelection(saved: CitySelection | null | undefined): CitySelection {
  if (saved && (saved.key === MUMBAI_CITY_KEY || hasCachedCitySeries(saved.key))) return saved;
  return DEFAULT_CITY;
}

/** Guards what comes back from `localStorage` so a corrupt preference can never crash the app. */
export function isCitySelection(value: unknown): value is CitySelection {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.key === 'string' &&
    candidate.key.length > 0 &&
    typeof candidate.name === 'string' &&
    candidate.name.length > 0 &&
    typeof candidate.latitude === 'number' &&
    Number.isFinite(candidate.latitude) &&
    typeof candidate.longitude === 'number' &&
    Number.isFinite(candidate.longitude)
  );
}

export function cityLabel(city: CitySelection): string {
  return formatPlaceName(city);
}

interface LiveSeries {
  key: string;
  place: CitySelection;
  points: DataPoint[];
  fromCache: boolean;
}

/**
 * Chooses the dataset to draw from the current selection and the last live result.
 * A failed load always lands on the bundled snapshot (never a blank chart); a load still in
 * flight keeps whatever was on screen.
 */
export function cityDatasetFor(
  city: CitySelection,
  live: LiveSeries | null,
  load: CityLoadState,
): ScienceDataset {
  if (load.status === 'error') {
    return { ...buildCityDataset(), notices: [OFFLINE_SNAPSHOT_NOTICE] };
  }

  const shown = live && (live.key === city.key || load.status === 'loading') ? live : null;
  if (shown) {
    return buildCityDataset({ place: shown.place, points: shown.points, origin: 'live' });
  }
  return buildCityDataset();
}

/**
 * Live city climate with race-safe loading:
 * - switching cities aborts the in-flight request (effect cleanup) so stale data can never win;
 * - loaded cities are kept in memory, so going back to one is instant;
 * - any network error or timeout falls back to the bundled snapshot with an `Offline snapshot` notice.
 */
export function useCityDataset(city: CitySelection): { dataset: ScienceDataset; load: CityLoadState } {
  const [live, setLive] = useState<LiveSeries | null>(null);
  const [load, setLoad] = useState<CityLoadState>({ status: 'idle', name: city.name });
  const memoryRef = useRef(new Map<string, { points: DataPoint[]; fromCache: boolean }>());
  const cityRef = useRef(city);
  cityRef.current = city;

  useEffect(() => {
    const active = cityRef.current;
    if (city.key === MUMBAI_CITY_KEY) {
      setLoad({ status: 'idle', name: active.name });
      return;
    }

    const known = memoryRef.current.get(city.key);
    if (known) {
      setLive({ key: city.key, place: active, fromCache: true, points: known.points });
      setLoad({ status: 'ready', name: active.name, fromCache: true });
      return;
    }

    let superseded = false;
    const controller = new AbortController();
    setLoad({ status: 'loading', name: active.name });

    fetchCityAnnualSeries(city.key, city.latitude, city.longitude, controller.signal).then(
      ({ points, fromCache }) => {
        if (superseded) return;
        const latest = cityRef.current;
        memoryRef.current.set(city.key, { points, fromCache });
        setLive({ key: city.key, place: latest, points, fromCache });
        setLoad({ status: 'ready', name: latest.name, fromCache });
      },
      (error: unknown) => {
        if (superseded || isAbortError(error)) return;
        const latest = cityRef.current;
        const reason = describeCityError(error);
        setLoad({
          status: 'error',
          name: latest.name,
          message: reason ?? 'Something went wrong loading this city.',
        });
      },
    );

    return () => {
      superseded = true;
      controller.abort();
    };
  }, [city.key, city.latitude, city.longitude]);

  useEffect(() => {
    const latest = cityRef.current;
    setLive((prev) => (prev && prev.key === city.key ? { ...prev, place: latest } : prev));
    setLoad((prev) => (prev.name !== city.name ? { ...prev, name: city.name } : prev));
  }, [city.key, city.name, city.admin1, city.country]);

  const dataset = useMemo(() => cityDatasetFor(city, live, load), [city, live, load]);
  return { dataset, load };
}

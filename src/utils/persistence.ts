/**
 * Last-visit settings and the first-visit coach tip, kept in `localStorage`.
 * Every read is validated and every write is wrapped: private browsing, quota limits and a
 * corrupt record must never break the app — the defaults simply come back.
 */

import { EXPLAIN_TIERS, type ExplainTier } from '../../shared/types';
import type { CuratedId } from '../datasets/registry';
import { cityCacheKey } from '../datasets/geocoding';
import { isCitySelection, DEFAULT_CITY, type CitySelection } from '../hooks/useDataset';
import { parseBirthYear } from './captions';

export const PREFS_KEY = 'sc5_prefs_v1';
export const COACH_KEY = 'sc5_coach_v1';

export interface Preferences {
  /** A curated dataset; an uploaded CSV is never restored because the file is gone. */
  datasetId: CuratedId;
  tier: ExplainTier;
  /** Raw text of the birth-year box. */
  birthYear: string;
  city: CitySelection;
}

export const DEFAULT_PREFERENCES: Preferences = {
  datasetId: 'city',
  tier: 'student',
  /** 2008 sits +0.45 °C below 2025 on the bundled Mumbai series (2009 tied 2025 and read "+0.00 °C"). */
  birthYear: '2008',
  city: DEFAULT_CITY,
};

const CURATED_IDS: readonly string[] = ['city', 'earth-sun', 'asteroids'];

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** Validates one stored preference object; anything malformed falls back field by field. */
export function normalizePreferences(raw: unknown): Preferences {
  const defaults = DEFAULT_PREFERENCES;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;
  const record = raw as Record<string, unknown>;

  const datasetId =
    typeof record.datasetId === 'string' && CURATED_IDS.includes(record.datasetId)
      ? (record.datasetId as CuratedId)
      : defaults.datasetId;

  const tier =
    typeof record.tier === 'string' && (EXPLAIN_TIERS as readonly string[]).includes(record.tier)
      ? (record.tier as ExplainTier)
      : defaults.tier;

  const birthYear =
    typeof record.birthYear === 'string' && record.birthYear.length <= 4 && parseBirthYear(record.birthYear).error === null
      ? record.birthYear
      : defaults.birthYear;

  // A saved city must carry coordinates that match its own cache key, so it can be re-fetched.
  const city =
    isCitySelection(record.city) &&
    (record.city.key === DEFAULT_CITY.key || record.city.key === cityCacheKey(record.city.latitude, record.city.longitude))
      ? record.city
      : defaults.city;

  return { datasetId, tier, birthYear, city };
}

/** The last selection, or null when nothing was ever saved. */
export function loadPreferences(): Preferences | null {
  const raw = readStorage(PREFS_KEY);
  if (!raw) return null;
  try {
    return normalizePreferences(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function savePreferences(prefs: Preferences): boolean {
  return writeStorage(PREFS_KEY, JSON.stringify(prefs));
}

export function isCoachDismissed(): boolean {
  return readStorage(COACH_KEY) === '1';
}

export function dismissCoach(): boolean {
  return writeStorage(COACH_KEY, '1');
}

import { afterEach, describe, expect, it, vi } from 'vitest';
import { EXPLAIN_TIERS } from '../../shared/types';
import {
  COACH_KEY,
  DEFAULT_PREFERENCES,
  PREFS_KEY,
  dismissCoach,
  isCoachDismissed,
  loadPreferences,
  normalizePreferences,
  savePreferences,
} from '../utils/persistence';
import { citySelectionFromPlace, DEFAULT_CITY, type CitySelection } from '../hooks/useDataset';
import { MUMBAI_PLACE, buildCityDataset } from '../datasets/registry';
import { summarizeSeries } from '../utils/statsEngine';

function installLocalStorage(options: { throw?: boolean } = {}) {
  const store = new Map<string, string>();
  const api = {
    getItem: vi.fn((key: string) => {
      if (options.throw) throw new DOMException('Access is denied', 'SecurityError');
      return store.get(key) ?? null;
    }),
    setItem: vi.fn((key: string, value: string) => {
      if (options.throw) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      store.set(key, value);
    }),
  };
  Object.defineProperty(api, 'length', { get: () => store.size });
  vi.stubGlobal('localStorage', api);
  return { api, store };
}

const REYKJAVIK: CitySelection = citySelectionFromPlace({ name: 'Reykjavik', latitude: 64.15, longitude: -21.94 });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('preferences persistence', () => {
  it('returns null on a first visit and after every save → load round trip', () => {
    installLocalStorage();
    expect(loadPreferences()).toBeNull();

    const restored: unknown[] = [];
    for (const datasetId of ['city', 'earth-sun', 'asteroids'] as const) {
      for (const tier of EXPLAIN_TIERS) {
        const prefs = { datasetId, tier, birthYear: '2011', city: REYKJAVIK };
        expect(savePreferences(prefs)).toBe(true);
        const loaded = loadPreferences();
        expect(loaded).toEqual(prefs);
        restored.push(loaded);
      }
    }
    expect(restored).toHaveLength(9);
    expect(localStorage.getItem(PREFS_KEY)).toBe(JSON.stringify({ datasetId: 'asteroids', tier: 'scientist', birthYear: '2011', city: REYKJAVIK }));
  });

  it('keeps an empty birth-year box empty and restores the default city', () => {
    installLocalStorage();
    savePreferences({ datasetId: 'asteroids', tier: 'explorer', birthYear: '', city: DEFAULT_CITY });
    expect(loadPreferences()).toEqual({ datasetId: 'asteroids', tier: 'explorer', birthYear: '', city: DEFAULT_CITY });
    expect(loadPreferences()?.city.key).toBe(DEFAULT_CITY.key);
  });

  it('defaults to a birth year whose Mumbai delta to the latest year is clearly positive', () => {
    // 2009 read "+0.00 °C" on the first visit because it ties 2025 on the bundled series.
    const dataset = buildCityDataset();
    const series = dataset.series[0];
    const stats = summarizeSeries(series.points, {
      seriesId: series.meta.id,
      unit: series.meta.unit,
      birthYear: Number(DEFAULT_PREFERENCES.birthYear),
    });
    const delta = stats.deltaSinceYear;
    expect(delta && !('error' in delta) ? delta.change : 0).toBeGreaterThanOrEqual(0.3);
  });

  it('falls back field by field when the saved record is corrupt or was tampered with', () => {
    const valid = { datasetId: 'earth-sun', tier: 'scientist', birthYear: '2004', city: REYKJAVIK };
    expect(normalizePreferences({ ...valid, datasetId: 'csv' })).toMatchObject({ datasetId: 'city', tier: 'scientist' });
    expect(normalizePreferences({ ...valid, tier: 'wizard' })).toMatchObject({ tier: 'student' });
    expect(normalizePreferences({ ...valid, birthYear: 'abc' })).toMatchObject({ birthYear: '2008' });
    expect(normalizePreferences({ ...valid, birthYear: '12345' })).toMatchObject({ birthYear: '2008' });
    expect(normalizePreferences({ ...valid, birthYear: '1899' })).toMatchObject({ birthYear: '2008' });
    expect(normalizePreferences({ ...valid, city: { key: '64.150,-21.940', name: 'x' } })).toMatchObject({ city: DEFAULT_CITY });
    // A city whose key does not match its coordinates cannot be re-fetched: ignored.
    expect(
      normalizePreferences({ ...valid, city: { ...REYKJAVIK, latitude: 35.69 } }).city,
    ).toEqual(DEFAULT_CITY);
    expect(normalizePreferences({ ...REYKJAVIK, latitude: MUMBAI_PLACE.latitude, longitude: MUMBAI_PLACE.longitude }).city.key).toBe(
      DEFAULT_CITY.key,
    );
    expect(normalizePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(normalizePreferences([1, 2])).toEqual(DEFAULT_PREFERENCES);
    expect(normalizePreferences('nope')).toEqual(DEFAULT_PREFERENCES);
  });

  it('never throws when storage is blocked, full or unreadable', () => {
    installLocalStorage({ throw: true });
    expect(() => loadPreferences()).not.toThrow();
    expect(loadPreferences()).toBeNull();
    expect(savePreferences(DEFAULT_PREFERENCES)).toBe(false);
    expect(isCoachDismissed()).toBe(false);
    expect(dismissCoach()).toBe(false);

    const { store } = installLocalStorage();
    store.set(PREFS_KEY, '{not json');
    expect(loadPreferences()).toBeNull();
    store.set(PREFS_KEY, 'null');
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);

    // Without any localStorage global at all (server-side rendering, locked-down webviews).
    vi.stubGlobal('localStorage', undefined);
    expect(loadPreferences()).toBeNull();
    expect(savePreferences(DEFAULT_PREFERENCES)).toBe(false);
  });
});

describe('first-visit coach tip', () => {
  it('is shown until dismissed once, then stays dismissed', () => {
    installLocalStorage();
    expect(isCoachDismissed()).toBe(false);
    expect(dismissCoach()).toBe(true);
    expect(localStorage.getItem(COACH_KEY)).toBe('1');
    expect(isCoachDismissed()).toBe(true);
  });

  it('ignores any value other than the dismissal flag', () => {
    const { store } = installLocalStorage();
    store.set(COACH_KEY, '0');
    expect(isCoachDismissed()).toBe(false);
    store.set(COACH_KEY, 'yes');
    expect(isCoachDismissed()).toBe(false);
  });
});

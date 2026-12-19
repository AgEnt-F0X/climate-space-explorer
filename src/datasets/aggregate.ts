/**
 * Turns daily weather series into annual means.
 * Shared by the snapshot script (offline build) and the live Open-Meteo fetch (runtime),
 * so the bundled fallback is computed exactly like live data.
 */

export const MIN_VALID_DAYS_PER_YEAR = 330;

/** Parses "1950-01-01" into the calendar year, or null when malformed. */
export function yearFromIsoDay(isoDay: string | null | undefined): number | null {
  if (!isoDay) return null;
  const year = Number(isoDay.slice(0, 4));
  return Number.isInteger(year) ? year : null;
}

export interface AnnualMean {
  year: number;
  mean: number;
  days: number;
}

/**
 * Groups daily values by calendar year and keeps only years with enough valid days,
 * so a half-finished year never masquerades as an annual mean.
 */
export function aggregateAnnualDaily(
  times: readonly (string | null)[],
  values: readonly (number | null)[],
  minValidDays: number = MIN_VALID_DAYS_PER_YEAR,
): AnnualMean[] {
  const buckets = new Map<number, { sum: number; count: number }>();
  const length = Math.min(times.length, values.length);

  for (let i = 0; i < length; i += 1) {
    const year = yearFromIsoDay(times[i]);
    const value = values[i];
    if (year === null || typeof value !== 'number' || !Number.isFinite(value)) continue;

    const bucket = buckets.get(year) ?? { sum: 0, count: 0 };
    bucket.sum += value;
    bucket.count += 1;
    buckets.set(year, bucket);
  }

  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([, bucket]) => bucket.count >= minValidDays)
    .map(([year, bucket]) => ({ year, mean: bucket.sum / bucket.count, days: bucket.count }));
}

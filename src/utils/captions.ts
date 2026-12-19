/**
 * Short, tier-aware chart captions generated from verified stats only.
 * (The full AI explainer arrives in Phase 4; these templates are also its offline fallback.)
 */
import type { ExplainTier, StatsSummary } from '../../shared/types';
import { formatChange, formatValue } from './chartMath';

export interface CaptionInput {
  stats: StatsSummary;
  seriesLabel: string;
  place?: string;
  tier: ExplainTier;
}

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);
const year = (x: number): number => Math.round(x);

/** One plain sentence about the whole series, tuned to the reader's level. */
export function chartCaption({ stats, seriesLabel, place, tier }: CaptionInput): string {
  const { first, last, regression } = stats;
  if (stats.n < 2) return 'Not enough data yet to describe a trend.';

  const change = last.y - first.y;
  const subject = place ? `${place}'s ${lowerFirst(seriesLabel)}` : lowerFirst(seriesLabel);

  if (tier === 'explorer') {
    const moved =
      change > 0 ? 'It has gone up' : change < 0 ? 'It has gone down' : 'It has stayed about the same';
    return (
      `${subject} was ${formatValue(first.y, stats.unit)} in ${year(first.x)} and ` +
      `${formatValue(last.y, stats.unit)} in ${year(last.x)}. ${moved} since then.`
    );
  }

  if (tier === 'scientist') {
    return (
      `OLS trend ${formatChange(regression.slopePerDecade, stats.unit)} per decade ` +
      `(R² = ${regression.rSquared.toFixed(2)}, n = ${stats.n}); peak ${formatValue(stats.max.y, stats.unit)} in ` +
      `${year(stats.max.x)}, minimum ${formatValue(stats.min.y, stats.unit)} in ${year(stats.min.x)}.`
    );
  }

  const verb = change > 0 ? 'rose' : change < 0 ? 'fell' : 'stayed level';
  const by = change === 0 ? '' : ` by ${formatChange(change, stats.unit)}`;
  return (
    `${subject} ${verb}${by} between ${year(first.x)} and ${year(last.x)} — about ` +
    `${formatChange(regression.slopePerDecade, stats.unit)} per decade.`
  );
}

/** Explains why a birth year cannot be marked on the current series; null when it can. */
export function birthYearNote(
  year: number,
  startYear: number,
  endYear: number,
  seriesLabel: string,
  hasPoint: boolean,
): string | null {
  if (year < startYear) {
    return `No ${lowerFirst(seriesLabel)} data for ${year} — this series starts in ${startYear}. Try a later year.`;
  }
  if (year > endYear) {
    return `No ${lowerFirst(seriesLabel)} data for ${year} — this series ends in ${endYear}. Try an earlier year.`;
  }
  if (!hasPoint) {
    return `This series has no data point for exactly ${year}, so there is nothing to measure from.`;
  }
  return null;
}

export interface BirthYearState {
  raw: string;
  year: number | null;
  error: string | null;
}

export const BIRTH_YEAR_MIN = 1950;
export const BIRTH_YEAR_MAX = 2024;

/** Validates the birth-year box. Empty is fine; anything else must be a whole year in range. */
export function parseBirthYear(raw: string): BirthYearState {
  const text = raw.trim();
  if (text === '') return { raw, year: null, error: null };
  if (!/^\d{1,4}$/.test(text)) {
    return { raw, year: null, error: 'Use a whole year, like 2009.' };
  }
  const value = Number(text);
  if (value < BIRTH_YEAR_MIN || value > BIRTH_YEAR_MAX) {
    return { raw, year: null, error: `Pick a year between ${BIRTH_YEAR_MIN} and ${BIRTH_YEAR_MAX}.` };
  }
  return { raw, year: value, error: null };
}

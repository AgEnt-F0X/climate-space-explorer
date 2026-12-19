/**
 * Short, tier-aware chart captions generated from verified stats only.
 * (The full AI explainer arrives in Phase 4; these templates are also its offline fallback.)
 */
import type { ExplainTier, StatsSummary, XUnit } from '../../shared/types';
import { formatChange, formatValue } from './chartMath';

export interface CaptionInput {
  stats: StatsSummary;
  seriesLabel: string;
  place?: string;
  tier: ExplainTier;
  /** `index` (uploaded CSV without a time column) reads "row 12" instead of a year. */
  xUnit?: XUnit;
}

export interface StatusNotice {
  tone: 'error' | 'note';
  text: string;
}

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);
const year = (x: number): number => Math.round(x);
const row = (x: number): number => Math.round(x);

/** Same caption for CSVs plotted against row number: no years, no "per decade". */
function indexCaption({ stats, seriesLabel, tier }: CaptionInput): string {
  const { first, last, regression } = stats;
  const change = last.y - first.y;
  const subject = lowerFirst(seriesLabel);
  const span = `between row ${row(first.x)} and row ${row(last.x)}`;

  if (tier === 'scientist') {
    return (
      `OLS slope ${formatChange(regression.slope * 10, stats.unit)} per 10 rows (R² = ${regression.rSquared.toFixed(2)}, ` +
      `n = ${stats.n}); peak ${formatValue(stats.max.y, stats.unit)} at row ${row(stats.max.x)}, ` +
      `minimum ${formatValue(stats.min.y, stats.unit)} at row ${row(stats.min.x)}.`
    );
  }

  const by = change === 0 ? '' : ` by ${formatChange(change, stats.unit)}`;
  if (tier === 'explorer') {
    const moved = change > 0 ? 'It went up' : change < 0 ? 'It went down' : 'It stayed about the same';
    return `${subject} was ${formatValue(first.y, stats.unit)} at row ${row(first.x)} and ${formatValue(last.y, stats.unit)} at row ${row(last.x)}. ${moved} across the rows.`;
  }
  return `${subject} ${change > 0 ? 'rose' : change < 0 ? 'fell' : 'stayed level'}${by} ${span} — about ${formatChange(regression.slope * 10, stats.unit)} per 10 rows.`;
}

/** One plain sentence about the whole series, tuned to the reader's level. */
export function chartCaption(input: CaptionInput): string {
  const { stats, seriesLabel, place, tier, xUnit = 'year' } = input;
  const { first, last, regression } = stats;
  if (stats.n < 2) return 'Not enough data yet to describe a trend.';
  if (xUnit === 'index') return indexCaption(input);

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

/** Explains a failed city load above the chart; null while idle, loading, or ready. */
export function cityFallbackNotice(
  load: { status: 'idle' | 'loading' | 'ready' | 'error'; name: string; message?: string; fromCache?: boolean },
  fallbackName: string,
): StatusNotice | null {
  if (load.status !== 'error') return null;
  const reason = load.message ? `${load.message.trim()} ` : '';
  return {
    tone: 'error',
    text: `Couldn’t load ${load.name}. ${reason}Showing the offline ${fallbackName} snapshot instead.`,
  };
}

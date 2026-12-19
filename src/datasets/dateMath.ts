/**
 * Decimal-year ↔ calendar-date helpers.
 * Time is stored as decimal years (2013.1257 ≈ mid-February 2013) so every dataset shares one x axis.
 */

const DAY_MS = 86_400_000;

export function dateFromDecimalYear(x: number): Date {
  const year = Math.floor(x);
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  return new Date(start + (x - year) * (end - start));
}

export function decimalYearFromDate(date: Date): number {
  const year = date.getUTCFullYear();
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  return year + (date.getTime() - start) / (end - start);
}

/** "2013-02-15" in UTC. */
export function isoDayFromDecimalYear(x: number): string {
  return dateFromDecimalYear(x).toISOString().slice(0, 10);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "15 Feb 2013" in UTC. */
export function formatDayFromDecimalYear(x: number): string {
  const date = dateFromDecimalYear(x);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** Whole days between two decimal years (used for "days ago" style notes). */
export function daysBetween(a: number, b: number): number {
  return Math.round((dateFromDecimalYear(b).getTime() - dateFromDecimalYear(a).getTime()) / DAY_MS);
}

import { describe, expect, it } from 'vitest';
import { aggregateAnnualDaily, MIN_VALID_DAYS_PER_YEAR, yearFromIsoDay } from '../datasets/aggregate';
import { dateFromDecimalYear, decimalYearFromDate, formatDayFromDecimalYear, isoDayFromDecimalYear } from '../datasets/dateMath';

/** Every calendar day of a year as ISO strings. */
function daysOf(year: number): string[] {
  const days: string[] = [];
  const cursor = new Date(Date.UTC(year, 0, 1));
  while (cursor.getUTCFullYear() === year) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

describe('aggregateAnnualDaily', () => {
  it('averages a full year of daily values', () => {
    const times = daysOf(2023);
    const values = times.map((_, i) => (i < 200 ? 20 : 30));
    const [annual] = aggregateAnnualDaily(times, values);
    expect(annual.year).toBe(2023);
    expect(annual.days).toBe(365);
    expect(annual.mean).toBeCloseTo((200 * 20 + 165 * 30) / 365, 10);
  });

  it('drops years with too few valid days instead of reporting a half-finished mean', () => {
    const times = [...daysOf(2024), ...daysOf(2025).slice(0, 100)];
    const values = times.map(() => 25);
    const result = aggregateAnnualDaily(times, values);
    expect(result.map((a) => a.year)).toEqual([2024]);
  });

  it('ignores nulls and non-finite values but still counts the year if enough days remain', () => {
    const times = daysOf(1999);
    const values = times.map((_, i) => (i < 20 ? null : i === 50 ? Number.NaN : 10));
    const [annual] = aggregateAnnualDaily(times, values);
    expect(annual.days).toBe(365 - 21);
    expect(annual.mean).toBe(10);
  });

  it('returns years in ascending order even for unsorted input', () => {
    const times = [...daysOf(2001), ...daysOf(2000)].reverse();
    const result = aggregateAnnualDaily(times, times.map(() => 1));
    expect(result.map((a) => a.year)).toEqual([2000, 2001]);
    expect(result[0].days).toBe(366); // 2000 is a leap year
    expect(result[1].days).toBe(365);
  });

  it('tolerates mismatched array lengths and empty input', () => {
    expect(aggregateAnnualDaily(['2000-01-01', '2000-01-02'], [1])).toEqual([]);
    expect(aggregateAnnualDaily([], [])).toEqual([]);
    expect(MIN_VALID_DAYS_PER_YEAR).toBe(330);
  });

  it('parses only well-formed ISO days', () => {
    expect(yearFromIsoDay('1950-01-01')).toBe(1950);
    expect(yearFromIsoDay(null)).toBeNull();
    expect(yearFromIsoDay('n/a')).toBeNull();
  });
});

describe('decimal-year date math', () => {
  it('round-trips a date through a decimal year within a minute', () => {
    const date = new Date(Date.UTC(2013, 1, 15, 3, 20));
    const x = decimalYearFromDate(date);
    expect(x).toBeGreaterThan(2013.12);
    expect(x).toBeLessThan(2013.13);
    expect(dateFromDecimalYear(x).getTime()).toBeCloseTo(date.getTime(), -3);
  });

  it('formats the calendar day in UTC', () => {
    const x = decimalYearFromDate(new Date(Date.UTC(2024, 0, 21, 21, 8)));
    expect(isoDayFromDecimalYear(x)).toBe('2024-01-21');
    expect(formatDayFromDecimalYear(x)).toBe('21 Jan 2024');
  });

  it('handles leap years and year boundaries', () => {
    const leap = decimalYearFromDate(new Date(Date.UTC(2000, 11, 31)));
    expect(leap).toBeLessThan(2001);
    expect(formatDayFromDecimalYear(leap)).toBe('31 Dec 2000');
    expect(formatDayFromDecimalYear(2000)).toBe('1 Jan 2000');
    expect(formatDayFromDecimalYear(1999.9999)).toBe('31 Dec 1999');
  });
});

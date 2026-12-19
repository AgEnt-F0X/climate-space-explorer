import Papa from 'papaparse';
import type { CsvRow, CsvXKind, ParsedCsv } from './csvDataset';
import { decimalYearFromDate } from './dateMath';

/**
 * Resilient CSV import: hard pre-checks (size, emptiness, binary sniff), sentinel cleaning with
 * papaparse, and smart x/y column detection. Imported on demand so papaparse stays out of the first bundle.
 */

export const MAX_CSV_BYTES = 5 * 1024 * 1024;
export const SNIFF_BYTES = 4096;
export const MIN_VALID_ROWS = 3;
/** Treated as missing wherever they appear (compared case-insensitively after trimming). */
export const SENTINELS: ReadonlySet<string> = new Set(['', 'na', 'n/a', 'nan', 'null', 'none', '***', '-999', '-9999']);
const NUMERIC_SENTINELS: ReadonlySet<number> = new Set([-999, -9999]);
const MAX_HEADER_CHARS = 60;
const MAX_CELL_SAMPLE_CHARS = 40;

export class CsvImportError extends Error {
  /** How to recover, shown under the message. */
  readonly hint: string;

  constructor(message: string, hint: string) {
    super(message);
    this.name = 'CsvImportError';
    this.hint = hint;
  }
}

export const CSV_ERRORS = {
  tooLarge: new CsvImportError(
    'File is over 5 MB. Please upload a smaller CSV.',
    'Export only the columns and rows you need, or sample every nth row.',
  ),
  empty: new CsvImportError('This file is empty.', 'Re-export the file — it contains no data.'),
  binary: new CsvImportError(
    'This looks like a binary file (e.g., an image), not a plain-text CSV.',
    'Save or export the data as a plain-text CSV and upload that file.',
  ),
  tooFewRows: new CsvImportError(
    'Found fewer than 3 valid numeric rows to plot.',
    'Upload a file with at least 3 rows that contain numbers.',
  ),
} as const;

const isControlByte = (byte: number): boolean =>
  (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d) || byte === 0x7f;

const hasUtf16Bom = (bytes: Uint8Array): boolean =>
  (bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0xff && bytes[1] === 0xfe);

/** True when the first 4 KB contain a NUL byte or more than 20% non-printable control bytes. */
export function looksBinary(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, SNIFF_BYTES);
  if (sample.length === 0) return false;
  let control = 0;
  for (const byte of sample) {
    if (byte === 0x00) return true;
    if (isControlByte(byte)) control += 1;
  }
  return control / sample.length > 0.2;
}

/** UTF-8 by default; UTF-16 when the file starts with its byte-order mark (some spreadsheet exports). */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  return new TextDecoder('utf-8').decode(bytes);
}

// ── Cell parsing ───────────────────────────────────────────────────────────────────────────────

const isSentinel = (raw: string): boolean => SENTINELS.has(raw.trim().toLowerCase());

/**
 * "1,234.5" / "1.234,5" / "1e-5" / "+3" → a string `Number()` understands, or null when not numeric.
 * A single ".123" group is a decimal point (0.108), never a thousands separator: European grouping is
 * only recognised with two or more dot groups ("1.234.567") or a trailing decimal comma ("1.234,5").
 * `commaDecimal` applies to files whose delimiter is `;` or a tab, where a bare comma is a decimal mark.
 */
function normalizeNumber(text: string, commaDecimal: boolean): string | null {
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) return text.replace(/,/g, '');
  if (/^[+-]?\d{1,3}(\.\d{3}){2,}(,\d+)?$/.test(text) || /^[+-]?\d{1,3}\.\d{3},\d+$/.test(text)) {
    return text.replace(/\./g, '').replace(',', '.');
  }
  if (commaDecimal && /^[+-]?\d+,\d+$/.test(text)) return text.replace(',', '.');
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return text;
  return null;
}

/** Numeric value of a cell, or null for blanks, sentinels (`-999`, `N/A`, `null`, …) and non-numeric text. */
export function parseNumericCell(raw: string | undefined, commaDecimal = false): number | null {
  if (raw === undefined) return null;
  const text = raw.trim();
  if (text === '' || isSentinel(text)) return null;
  const normalized = normalizeNumber(text, commaDecimal);
  if (normalized === null) return null;
  const value = Number(normalized);
  if (!Number.isFinite(value) || NUMERIC_SENTINELS.has(value)) return null;
  return value;
}

const ISO_DATE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ](\d{1,2})(?::(\d{2}))?)?$/;
const COMPACT_DATE = /^(\d{4})(\d{2})(\d{2})$/;
const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_FIRST = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/;
const DAY_FIRST = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/;

function validDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const monthIndex = (name: string): number => MONTH_NAMES.indexOf(name.slice(0, 3).toLowerCase());

/** Decimal year for ISO dates (`2020-03-15`, `2020/3/15`, `20200315`) and month names (`15 Mar 2020`, `Mar 15, 2020`). */
export function parseDateValue(raw: string): number | null {
  const text = raw.trim();

  const iso = ISO_DATE.exec(text);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (!validDate(year, month, day)) return null;
    return decimalYearFromDate(new Date(Date.UTC(year, month - 1, day, Number(iso[4] ?? 0), Number(iso[5] ?? 0))));
  }

  const compact = COMPACT_DATE.exec(text);
  if (compact) {
    const year = Number(compact[1]);
    const month = Number(compact[2]);
    const day = Number(compact[3]);
    return validDate(year, month, day) ? decimalYearFromDate(new Date(Date.UTC(year, month - 1, day))) : null;
  }

  const monthFirst = MONTH_FIRST.exec(text);
  if (monthFirst) {
    const month = monthIndex(monthFirst[1]);
    const year = Number(monthFirst[3]);
    const day = Number(monthFirst[2]);
    if (month === -1 || !validDate(year, month + 1, day)) return null;
    return decimalYearFromDate(new Date(Date.UTC(year, month, day)));
  }

  const dayFirst = DAY_FIRST.exec(text);
  if (dayFirst) {
    const day = Number(dayFirst[1]);
    const month = monthIndex(dayFirst[2]);
    const year = Number(dayFirst[3]);
    if (month === -1 || !validDate(year, month + 1, day)) return null;
    return decimalYearFromDate(new Date(Date.UTC(year, month, day)));
  }

  return null;
}

// ── Column detection ──────────────────────────────────────────────────────────────────────────

const TIME_HEADER = /year|date|time/i;
const YEAR_MIN = 1000;
const YEAR_MAX = 3000;
/** Share of a column's cells that must parse for it to be used as the x axis. */
const PARSE_ACCEPT = 0.8;
/** Share of consecutive pairs that must not decrease for a time column to count as monotonic. */
const MONOTONIC_ACCEPT = 0.8;

function normalizeHeader(raw: string, index: number, used: Set<string>): string {
  const cleaned = raw.replace(/^\uFEFF/, '').trim().slice(0, MAX_HEADER_CHARS);
  const base = cleaned || `Column ${index + 1}`;
  let name = base;
  let suffix = 2;
  while (used.has(name)) name = `${base} (${suffix++})`;
  used.add(name);
  return name;
}

const countNumeric = (rows: CsvRow[], header: string): number => {
  let count = 0;
  for (const row of rows) if (typeof row.cells[header] === 'number') count += 1;
  return count;
};

/** The x axis: the first header matching year/date/time whose values parse and run forwards; else the row index. */
function detectXAxis(headers: string[], padded: string[][]): { kind: CsvXKind; header: string | null; index: number } {
  for (let column = 0; column < headers.length; column += 1) {
    if (!TIME_HEADER.test(headers[column])) continue;

    const values = padded.map((row) => row[column] ?? '').filter((raw) => raw.trim() !== '' && !isSentinel(raw));
    if (values.length < MIN_VALID_ROWS) continue;

    let kind: CsvXKind | null = null;
    let parsed = values.map((raw) => {
      const value = parseNumericCell(raw);
      return value !== null && value >= YEAR_MIN && value <= YEAR_MAX ? value : null;
    });
    if (parsed.filter((value) => value !== null).length / values.length >= 0.9) {
      kind = 'year';
    } else {
      parsed = values.map(parseDateValue);
      if (parsed.filter((value) => value !== null).length / values.length >= PARSE_ACCEPT) kind = 'date';
    }
    if (kind === null) continue;

    const usable = parsed.filter((value): value is number => value !== null);
    let forward = 0;
    for (let i = 1; i < usable.length; i += 1) if (usable[i] >= usable[i - 1]) forward += 1;
    if (usable.length >= 2 && forward / (usable.length - 1) < MONOTONIC_ACCEPT) continue;

    return { kind, header: headers[column], index: column };
  }
  return { kind: 'index', header: null, index: -1 };
}

// ── Public API ────────────────────────────────────────────────────────────────────────────────

/**
 * Full pipeline for a dropped or picked file. Order of the hard pre-checks: size → empty → binary
 * sniff → parse. Throws `CsvImportError` with a recovery hint for every rejection.
 */
export async function importCsvFile(file: Blob | File): Promise<ParsedCsv> {
  const name = 'name' in file && typeof file.name === 'string' && file.name.trim() !== '' ? file.name.trim() : 'uploaded.csv';
  if (file.size > MAX_CSV_BYTES) throw CSV_ERRORS.tooLarge;
  if (file.size === 0) throw CSV_ERRORS.empty;

  // Let the "Reading…" state paint before the synchronous parse of a large file.
  await new Promise((resolve) => setTimeout(resolve, 0));
  return importCsvBytes(new Uint8Array(await file.arrayBuffer()), name);
}

export function importCsvBytes(bytes: Uint8Array, fileName = 'uploaded.csv'): ParsedCsv {
  if (bytes.byteLength > MAX_CSV_BYTES) throw CSV_ERRORS.tooLarge;
  if (bytes.byteLength === 0) throw CSV_ERRORS.empty;
  // UTF-16 files legitimately contain NUL bytes, so they are decoded instead of sniffed.
  if (!hasUtf16Bom(bytes) && looksBinary(bytes)) throw CSV_ERRORS.binary;
  return parseCsvText(decodeText(bytes), fileName);
}

export function parseCsvText(text: string, fileName = 'uploaded.csv'): ParsedCsv {
  if (text.trim() === '') throw CSV_ERRORS.empty;

  const result = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' });
  const delimiter = result.meta?.delimiter;
  const commaDecimal = delimiter === ';' || delimiter === '\t';

  const table: string[][] = [];
  for (const row of result.data) {
    if (Array.isArray(row) && row.some((cell) => typeof cell === 'string' && cell.trim() !== '')) table.push(row);
  }
  // A header and nothing else has nothing to plot.
  if (table.length < 2) throw CSV_ERRORS.tooFewRows;

  const used = new Set<string>();
  const headers = table[0].map((raw, index) => normalizeHeader(raw, index, used));
  const body = table.slice(1);
  let width = headers.length;
  for (const row of body) width = Math.max(width, row.length);
  for (let column = headers.length; column < width; column += 1) headers.push(normalizeHeader('', column, used));
  const padded = body.map((row) => {
    const out = row.slice(0, width);
    while (out.length < width) out.push('');
    return out;
  });

  // Which columns are numeric: at least 3 numbers and strictly more numbers than text.
  const numericColumns = new Set<number>();
  for (let column = 0; column < width; column += 1) {
    let numbers = 0;
    let textCells = 0;
    for (const row of padded) {
      const raw = row[column] ?? '';
      if (parseNumericCell(raw, commaDecimal) !== null) numbers += 1;
      else if (raw.trim() !== '' && !isSentinel(raw)) textCells += 1;
    }
    if (numbers >= MIN_VALID_ROWS && numbers > textCells) numericColumns.add(column);
  }

  const axis = detectXAxis(headers, padded);
  const xAxisValue = (raw: string): number | null => {
    if (axis.kind === 'index') return null;
    if (axis.kind === 'date') return parseDateValue(raw);
    const value = parseNumericCell(raw, commaDecimal);
    return value !== null && value >= YEAR_MIN && value <= YEAR_MAX ? value : null;
  };

  // Clean every cell; rows without a usable x or without any plottable number are dropped.
  const rows: CsvRow[] = [];
  let cleanedCount = 0;
  padded.forEach((row, index) => {
    const cells: Record<string, string | number | null> = {};
    let x: number | null = axis.kind === 'index' ? index + 1 : null;
    let cleaned = false;

    for (let column = 0; column < width; column += 1) {
      const header = headers[column];
      const raw = row[column] ?? '';
      if (column === axis.index) {
        const value = xAxisValue(raw);
        if (value === null) cleaned = true;
        else x = value;
        cells[header] = axis.kind === 'year' && value !== null ? value : raw.trim();
        continue;
      }
      if (numericColumns.has(column)) {
        const value = parseNumericCell(raw, commaDecimal);
        if (value === null) cleaned = true;
        cells[header] = value;
      } else {
        cells[header] = raw.trim();
      }
    }

    if (cleaned) cleanedCount += 1;
    const plottable = axis.kind === 'index' || x !== null;
    if (!plottable) return;
    for (const column of numericColumns) {
      if (column !== axis.index && typeof cells[headers[column]] === 'number') {
        rows.push({ cells, row: index + 1, x });
        return;
      }
    }
  });

  const numericHeaders = headers.filter(
    (header, column) => column !== axis.index && numericColumns.has(column) && countNumeric(rows, header) >= MIN_VALID_ROWS,
  );
  if (rows.length < MIN_VALID_ROWS || numericHeaders.length === 0) throw CSV_ERRORS.tooFewRows;

  const notices: string[] = [];
  if (cleanedCount > 0) notices.push(`Cleaned ${cleanedCount} missing/invalid rows.`);
  if (axis.index !== -1) {
    let sorted = true;
    for (let i = 1; i < rows.length; i += 1) {
      if ((rows[i].x ?? 0) < (rows[i - 1].x ?? 0)) {
        sorted = false;
        break;
      }
    }
    if (!sorted) {
      rows.sort((a, b) => (a.x ?? 0) - (b.x ?? 0));
      notices.push(`Rows sorted by ${axis.header}.`);
    }
  }

  const sampleRows = padded.slice(0, 3).map((row) =>
    Object.fromEntries(headers.map((header, column) => [header, (row[column] ?? '').trim().slice(0, MAX_CELL_SAMPLE_CHARS)])),
  );
  const pointCounts: Record<string, number> = {};
  for (const header of numericHeaders) pointCounts[header] = countNumeric(rows, header);

  return {
    fileName: fileName.split(/[\\/]/).pop() || 'uploaded.csv',
    headers,
    sampleRows,
    rows,
    x: { kind: axis.kind, header: axis.header },
    numericHeaders,
    cleanedCount,
    pointCounts,
    notices,
  };
}

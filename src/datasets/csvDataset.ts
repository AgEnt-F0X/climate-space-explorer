import type { AnomalyPin, DataPoint, ScienceDataset, Series, SeriesMeta, XUnit } from '../../shared/types';
import { translateHeader, translateHeaders, type JargonLabel } from '../../shared/jargonDictionary';
import { formatDayFromDecimalYear } from './dateMath';
import { formatValue } from '../utils/chartMath';
import { detectAnomalies } from '../utils/statsEngine';

/**
 * Turns a cleaned CSV table (see `csvImport.ts`) into the same `ScienceDataset` shape the
 * curated datasets use, so the chart, stats, Draw It First and the AI panel work unchanged.
 * Kept free of the parser so it can be imported statically while papaparse loads on demand.
 */

export type CsvXKind = Extract<XUnit, 'year' | 'date' | 'index'>;

export interface CsvRow {
  /** Cleaned cells: numbers where the column is numeric, `null` for sentinels and invalid values. */
  cells: Record<string, string | number | null>;
  /** 1-based position among the data rows of the file (header excluded). */
  row: number;
  /** x position: the year, decimal date, or the row number. Null when the time cell is unusable. */
  x: number | null;
}

export interface ParsedCsv {
  fileName: string;
  headers: string[];
  /** Raw text of the first rows, sentinels included, so the jargon translator sees the file as it is. */
  sampleRows: Record<string, string>[];
  /** Valid rows in plotting order. */
  rows: CsvRow[];
  x: { kind: CsvXKind; header: string | null };
  /** Headers holding at least 3 numbers that are not the x column, in file order. */
  numericHeaders: string[];
  /** Rows that had at least one missing or invalid cell in a numeric or time column. */
  cleanedCount: number;
  /** Number of clean points each numeric column contributes, before any sampling. */
  pointCounts: Record<string, number>;
  notices: string[];
}

/** Draw It First keeps this share of the points visible and hides the rest. */
export const REVEAL_VISIBLE_FRACTION = 0.6;
/** Long series are evenly sampled so the SVG path (and every hover) stays fast. */
export const MAX_PLOTTED_POINTS = 2000;
const MAX_AUTO_PINS = 3;

export const CSV_COLOR = '#38bdf8';

/** Human-readable position on the x axis: "1998", "15 Feb 2013", or "row 12". */
export function csvPointLabel(x: number, kind: CsvXKind): string {
  if (kind === 'index') return `row ${Math.round(x)}`;
  if (kind === 'date') return formatDayFromDecimalYear(x);
  return String(Math.round(x));
}

export function csvSeriesLabel(header: string, labels: Record<string, JargonLabel>): string {
  return labels[header]?.label ?? translateHeader(header).label;
}

/** Evenly samples `points` down to `limit`, always keeping the first and last point. */
export function samplePoints(points: DataPoint[], limit = MAX_PLOTTED_POINTS): DataPoint[] {
  const kept = Math.min(limit, points.length);
  if (kept === points.length) return points;
  const last = points.length - 1;
  const sampled: DataPoint[] = [];
  for (let i = 0; i < kept - 1; i += 1) sampled.push(points[Math.round((i * last) / (kept - 1))]);
  sampled.push(points[last]);
  return sampled;
}

function buildSeriesMeta(header: string, labels: Record<string, JargonLabel>): SeriesMeta {
  const translated = labels[header] ?? translateHeader(header);
  const unit = translated.unit ?? '';
  return {
    id: header,
    label: translated.label,
    rawLabel: header,
    unit,
    unitLong: unit ? `${translated.label} (${unit})` : translated.label,
    kind: 'line',
    axis: 'left',
    color: CSV_COLOR,
  };
}

/** One line series per plottable numeric column, in file order. */
export function buildCsvSeries(csv: ParsedCsv, labels: Record<string, JargonLabel>): Series[] {
  return csv.numericHeaders.map((header) => {
    const points: DataPoint[] = [];
    for (const { cells, x } of csv.rows) {
      const y = cells[header];
      if (x !== null && typeof y === 'number') points.push({ x, y });
    }
    return { meta: buildSeriesMeta(header, labels), points: samplePoints(points) };
  });
}

/** x of the point at the 60% mark, leaving at least two points hidden so there is something to sketch. */
export function csvRevealCutoff(points: DataPoint[]): number {
  const count = points.length;
  if (count === 0) return 0;
  const lastVisible = Math.min(Math.max(1, Math.ceil(count * REVEAL_VISIBLE_FRACTION)), Math.max(1, count - 2));
  return Math.floor(points[lastVisible - 1].x);
}

function autoPins(csv: ParsedCsv, series: Series): AnomalyPin[] {
  const { meta } = series;
  return detectAnomalies(series.points)
    .slice(0, MAX_AUTO_PINS)
    .map((mark, index) => {
      const where =
        csv.x.kind === 'index'
          ? `at ${csvPointLabel(mark.x, 'index')}`
          : csv.x.kind === 'date'
            ? `on ${csvPointLabel(mark.x, 'date')}`
            : `in ${csvPointLabel(mark.x, 'year')}`;
      return {
        id: `csv-anomaly-${index}`,
        x: mark.x,
        y: mark.y,
        seriesId: meta.id,
        detected: true,
        title: `Unusual value ${where}`,
        summary: `${meta.label} was ${formatValue(mark.y, meta.unit)} here — ${Math.abs(mark.zScore).toFixed(1)} standard deviations from this file’s overall trend. Detected automatically.`,
        sourceUrl: '',
        sourceLabel: 'Auto-detected in your uploaded file',
      };
    });
}

export function buildCsvDataset(csv: ParsedCsv, series: Series[], activeHeader: string): ScienceDataset {
  const active = series.find((entry) => entry.meta.id === activeHeader) ?? series[0];
  const points = active.points;
  const startYear = Math.floor(points[0]?.x ?? 0);
  const lastX = points[points.length - 1]?.x ?? 0;
  const endYear = Number.isInteger(lastX) ? lastX : Math.floor(lastX);

  const total = csv.pointCounts[active.meta.id] ?? points.length;
  const notices = [...csv.notices];
  if (total > points.length) notices.push(`Showing ${points.length} of ${total} points (evenly sampled).`);

  const axisNote = csv.x.kind === 'index' ? 'row number' : csv.x.kind === 'date' ? 'date' : 'year';
  // Keep the original header visible next to its translation so the file stays recognisable.
  const raw = active.meta.rawLabel;
  const seriesName = raw && raw !== active.meta.label ? `${active.meta.label} (${raw})` : active.meta.label;

  return {
    id: `csv:${csv.fileName}:${active.meta.id}`,
    kind: 'csv',
    title: csv.fileName,
    subtitle: `${seriesName} from your file · ${points.length} points · x axis is ${axisNote}.`,
    xUnit: csv.x.kind,
    series,
    activeSeriesId: active.meta.id,
    pins: autoPins(csv, active),
    sources: [
      {
        id: 'csv-upload',
        label: csv.fileName,
        url: '',
        note: 'Parsed and cleaned locally in your browser. Nothing is uploaded.',
      },
    ],
    startYear,
    endYear,
    revealCutoff: csvRevealCutoff(points),
    origin: 'upload',
    notices,
    glossaryKeys: [],
  };
}

/** Plain-English labels for every header before the AI answer arrives (deterministic, instant). */
export function dictionaryLabelsFor(csv: ParsedCsv): Record<string, JargonLabel> {
  return translateHeaders(csv.headers);
}

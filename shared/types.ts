/**
 * Contracts shared by the browser app and the serverless API.
 *
 * This folder must stay dependency-free (no React, no DOM, no Node APIs) and use static
 * relative imports only, so Vercel's Node bundler can import it without alias or ESM surprises.
 */

export type ExplainTier = 'explorer' | 'student' | 'scientist';
export const EXPLAIN_TIERS: readonly ExplainTier[] = ['explorer', 'student', 'scientist'];

export type SeriesKind = 'line' | 'bubble';
export type AxisSide = 'left' | 'right';
export type DatasetKind = 'city' | 'earth-sun' | 'asteroids' | 'csv';
export type XUnit = 'year' | 'date' | 'index';
export type DatasetOrigin = 'live' | 'snapshot' | 'upload';

export interface SeriesMeta {
  id: string;
  /** Plain-English label, e.g. "Annual mean temperature". */
  label: string;
  /** Original CSV header, for uploaded files. */
  rawLabel?: string;
  /** Short unit shown in tooltips and KPIs: "°C", "°C anomaly", "ppm", "sunspots", "LD". */
  unit: string;
  /** Axis label with the unit spelled out, e.g. "°C above the 1951–1980 average". */
  unitLong: string;
  kind: SeriesKind;
  axis: AxisSide;
  color: string;
}

export interface DataPoint {
  /** Decimal year for time series (1991.46 means mid-1991); running index otherwise. */
  x: number;
  y: number;
  /** Bubble series: estimated diameter in metres (null when unknown). */
  size?: number | null;
  /** True when `size` was derived from absolute magnitude instead of a reported diameter. */
  sizeEstimated?: boolean;
  /** Event series: object name for tooltips. */
  label?: string;
}

export interface Series {
  meta: SeriesMeta;
  points: DataPoint[];
}

export interface AnomalyPin {
  id: string;
  x: number;
  /** Y position; resolved from the series at `x` when omitted. */
  y?: number;
  /** Only shown while this series is active or overlaid. */
  seriesId?: string;
  title: string;
  /** Two sentences max, written for students. */
  summary: string;
  sourceUrl: string;
  sourceLabel: string;
  /** True for pins produced by `detectAnomalies` rather than curated by hand. */
  detected?: boolean;
}

export interface SourceRef {
  id: string;
  label: string;
  url: string;
  note?: string;
}

export interface Place {
  name: string;
  latitude: number;
  longitude: number;
}

export interface ScienceDataset {
  id: string;
  kind: DatasetKind;
  title: string;
  subtitle?: string;
  /** City datasets only. */
  place?: Place;
  xUnit: XUnit;
  series: Series[];
  /** Drives the chart, the stats, the KPI tiles and the AI payload. */
  activeSeriesId: string;
  /** Dual-layer overlay drawn on the right axis. */
  overlaySeriesId?: string;
  pins: AnomalyPin[];
  sources: SourceRef[];
  /** Range of the active series, in whole years. */
  startYear: number;
  endYear: number;
  /** Draw It First split: years after this are hidden until reveal. */
  revealCutoff: number;
  origin: DatasetOrigin;
  /** Small badges, e.g. "Cleaned 14 missing rows." */
  notices: string[];
  glossaryKeys: string[];
}

export interface Regression {
  slope: number;
  slopePerDecade: number;
  intercept: number;
  rSquared: number;
  pearsonR: number | null;
  n: number;
  from: number;
  to: number;
}

export interface AnomalyMark {
  x: number;
  y: number;
  zScore: number;
}

export type DeltaSinceYear =
  | {
      year: number;
      from: number;
      to: number;
      change: number;
      /** Null when the starting value is zero. */
      pct: number | null;
      /** Years between the start year and the latest point. */
      span: number;
    }
  | { year: number; error: 'no-data' };

export interface CorrelationInfo {
  seriesId: string;
  label: string;
  rAll: number | null;
  rPost1980: number | null;
  n: number;
}

/** Produced by `statsEngine.ts` before any AI call. Every number the LLM may quote lives here. */
export interface StatsSummary {
  seriesId: string;
  unit: string;
  n: number;
  mean: number;
  sd: number;
  min: { x: number; y: number };
  max: { x: number; y: number };
  first: { x: number; y: number };
  last: { x: number; y: number };
  regression: Regression;
  regressionRecent: Regression | null;
  deltaSinceYear: DeltaSinceYear | null;
  anomalies: AnomalyMark[];
  correlations: CorrelationInfo[];
}

export type BiasDirection = 'underestimated' | 'overestimated' | 'accurate';

export interface SketchResult {
  /** 0–100, whole number. */
  score: number;
  /** RMSE divided by the real range inside the hidden zone, clamped to 0–1. */
  nrmse: number;
  rmse: number;
  /** 1 = same direction, 0 = opposite, 0.5 = real series is flat and the guess was not. */
  directionMatch: number;
  bias: BiasDirection;
  /** mean(guess − reality), in series units. */
  meanError: number;
  largestGap: { x: number; gap: number };
  userSlopePerDecade: number;
  actualSlopePerDecade: number;
  hiddenStart: number;
  hiddenEnd: number;
  pointsDrawn: number;
}

export type ExplainKind = 'explain' | 'jargon' | 'qa';

export interface DatasetLite {
  id: string;
  title: string;
  seriesLabel: string;
  unit: string;
  from: number;
  to: number;
  origin: DatasetOrigin;
  /** `draw-hidden` means the model must not talk about years after `to`. */
  phase: 'explore' | 'draw-hidden' | 'draw-revealed';
}

/** Legacy jargon input: rows as arrays aligned with `headers`. */
export interface JargonInput {
  headers: string[];
  sampleRows: (string | number | null)[][];
}

/** Jargon input sent by the CSV uploader: rows keyed by header. */
export interface JargonHeadersInput {
  headers: string[];
  sampleRows: Record<string, string>[];
}

/** One translated column header. */
export interface JargonLabel {
  label: string;
  unit?: string;
}

export interface ExplainRequest {
  kind: ExplainKind;
  tier: ExplainTier;
  dataset: DatasetLite;
  stats: StatsSummary;
  sketch?: SketchResult | null;
  /** Curated event pins whose years the model is allowed to mention. */
  pins?: { x: number; title: string }[];
  question?: string;
  jargon?: JargonInput;
  /** Accepted alongside the legacy `jargon` field. */
  jargonHeaders?: JargonHeadersInput;
}

export interface ExplainResponse {
  headline: string;
  bullets: string[];
  takeaway: string;
  answer?: string;
  /**
   * Jargon kind only: original header → plain-English label. A plain string for legacy `jargon`
   * requests, `{ label, unit? }` for `jargonHeaders`.
   */
  labels?: Record<string, string | JargonLabel>;
  /** Indicates whether the response came from the live LLM or the deterministic template. */
  source?: 'ai' | 'fallback';
}

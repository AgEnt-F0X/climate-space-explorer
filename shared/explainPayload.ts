/**
 * Payload construction, rounding, request sanitization, and deterministic fallback templates.
 *
 * Dependency-free (no React, no DOM, no Node APIs) and static relative imports only, so both
 * the browser app and Vercel's Node bundler can share the exact same contracts and guardrails.
 */
import {
  EXPLAIN_TIERS,
  type CorrelationInfo,
  type DatasetLite,
  type DatasetOrigin,
  type DeltaSinceYear,
  type ExplainKind,
  type ExplainRequest,
  type ExplainResponse,
  type ExplainTier,
  type JargonHeadersInput,
  type JargonInput,
  type Regression,
  type ScienceDataset,
  type Series,
  type SketchResult,
  type StatsSummary,
} from './types.js';
import { translateHeader, translateHeaders } from './jargonDictionary.js';

export const MAX_QUESTION_CHARS = 200;
export const MAX_BODY_BYTES = 65_536;
/** Upper bound on translated headers per request: wide scientific tables stay well under the body limit. */
export const MAX_JARGON_HEADERS = 60;
const MAX_JARGON_CELL_CHARS = 40;

const COUNT_UNITS = new Set(['sunspots', 'approaches']);

const roundTo = (value: number, decimals: number): number => {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

const roundMetric = (value: number, unit: string): number =>
  roundTo(value, COUNT_UNITS.has(unit) ? 1 : 2);

const roundYear = (x: number): number => Math.round(x);

const roundRegression = (reg: Regression, unit: string): Regression => ({
  slope: roundTo(reg.slope, 4),
  slopePerDecade: roundMetric(reg.slopePerDecade, unit),
  intercept: roundMetric(reg.intercept, unit),
  rSquared: roundTo(reg.rSquared, 2),
  pearsonR: reg.pearsonR === null ? null : roundTo(reg.pearsonR, 2),
  n: Math.max(0, Math.round(reg.n)),
  from: roundYear(reg.from),
  to: roundYear(reg.to),
});

const roundDelta = (delta: DeltaSinceYear, unit: string): DeltaSinceYear => {
  if ('error' in delta) return { year: roundYear(delta.year), error: 'no-data' };
  return {
    year: roundYear(delta.year),
    from: roundMetric(delta.from, unit),
    to: roundMetric(delta.to, unit),
    change: roundMetric(delta.change, unit),
    pct: delta.pct === null ? null : roundTo(delta.pct, 1),
    span: roundTo(delta.span, 1),
  };
};

const roundCorrelation = (corr: CorrelationInfo): CorrelationInfo => ({
  seriesId: corr.seriesId,
  label: corr.label.slice(0, 80),
  rAll: corr.rAll === null ? null : roundTo(corr.rAll, 2),
  rPost1980: corr.rPost1980 === null ? null : roundTo(corr.rPost1980, 2),
  n: Math.max(0, Math.round(corr.n)),
});

const roundSketch = (sketch: SketchResult, unit: string): SketchResult => ({
  score: Math.max(0, Math.min(100, Math.round(sketch.score))),
  nrmse: roundTo(sketch.nrmse, 3),
  rmse: roundMetric(sketch.rmse, unit),
  directionMatch: roundTo(sketch.directionMatch, 2),
  bias: sketch.bias,
  meanError: roundMetric(sketch.meanError, unit),
  largestGap: {
    x: roundYear(sketch.largestGap.x),
    gap: roundMetric(sketch.largestGap.gap, unit),
  },
  userSlopePerDecade: roundMetric(sketch.userSlopePerDecade, unit),
  actualSlopePerDecade: roundMetric(sketch.actualSlopePerDecade, unit),
  hiddenStart: roundYear(sketch.hiddenStart),
  hiddenEnd: roundYear(sketch.hiddenEnd),
  pointsDrawn: Math.max(0, Math.round(sketch.pointsDrawn)),
});

export function roundStatsSummary(stats: StatsSummary): StatsSummary {
  const unit = stats.unit || '';
  return {
    seriesId: stats.seriesId,
    unit,
    n: Math.max(0, Math.round(stats.n)),
    mean: roundMetric(stats.mean, unit),
    sd: roundMetric(stats.sd, unit),
    min: { x: roundYear(stats.min.x), y: roundMetric(stats.min.y, unit) },
    max: { x: roundYear(stats.max.x), y: roundMetric(stats.max.y, unit) },
    first: { x: roundYear(stats.first.x), y: roundMetric(stats.first.y, unit) },
    last: { x: roundYear(stats.last.x), y: roundMetric(stats.last.y, unit) },
    regression: roundRegression(stats.regression, unit),
    regressionRecent: stats.regressionRecent ? roundRegression(stats.regressionRecent, unit) : null,
    deltaSinceYear: stats.deltaSinceYear ? roundDelta(stats.deltaSinceYear, unit) : null,
    anomalies: stats.anomalies.slice(0, 5).map((a) => ({
      x: roundYear(a.x),
      y: roundMetric(a.y, unit),
      zScore: roundTo(a.zScore, 2),
    })),
    correlations: stats.correlations.slice(0, 4).map(roundCorrelation),
  };
}

export interface BuildExplainerPayloadInput {
  kind: ExplainKind;
  tier: ExplainTier;
  dataset: ScienceDataset;
  series: Series;
  stats: StatsSummary;
  phase: DatasetLite['phase'];
  windowStart?: number;
  windowEnd?: number;
  pins?: { x: number; title: string }[];
  sketch?: SketchResult | null;
  question?: string;
  jargon?: JargonInput;
  jargonHeaders?: JargonHeadersInput;
}

/** Headers a jargon request asks about, whichever input shape was used; empty for other kinds. */
export function requestedJargonHeaders(req: ExplainRequest): string[] {
  if (req.kind !== 'jargon') return [];
  if (req.jargonHeaders) return req.jargonHeaders.headers;
  return req.jargon ? req.jargon.headers : [];
}

const clipJargonCell = (cell: unknown): string => {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'number') return Number.isFinite(cell) ? String(cell).slice(0, MAX_JARGON_CELL_CHARS) : '';
  return typeof cell === 'string' ? cell.slice(0, MAX_JARGON_CELL_CHARS) : '';
};

/** Object-row jargon input with unknown keys, blank headers and oversized cells stripped. */
export function cleanJargonHeadersInput(raw: unknown): JargonHeadersInput | null {
  if (!isRecord(raw) || !Array.isArray(raw.headers)) return null;
  const headers: string[] = [];
  for (const header of raw.headers.slice(0, MAX_JARGON_HEADERS)) {
    const text = typeof header === 'string' ? header.trim().slice(0, 60) : '';
    if (text.length > 0 && !headers.includes(text)) headers.push(text);
  }
  if (headers.length === 0) return null;

  const sampleRows: Record<string, string>[] = [];
  if (Array.isArray(raw.sampleRows)) {
    for (const row of raw.sampleRows.slice(0, 3)) {
      if (!isRecord(row)) continue;
      const cleanRow: Record<string, string> = {};
      for (const header of headers) cleanRow[header] = clipJargonCell(row[header]);
      sampleRows.push(cleanRow);
    }
  }
  return { headers, sampleRows };
}

/**
 * Builds the strict, grounded `ExplainRequest` payload sent to `/api/explain`.
 * Sends ONLY dataset metadata, active tier, rounded `StatsSummary` numbers, visible
 * `[from, to]` window, visible pin years/titles, optional `SketchResult`, and optional
 * `question` (<= 200 chars). NEVER includes raw `DataPoint[]` arrays.
 */
export function buildExplainerPayload(input: BuildExplainerPayloadInput): ExplainRequest {
  const roundedStats = roundStatsSummary(input.stats);
  const from = Math.round(input.windowStart ?? input.stats.first.x);
  const to = Math.round(input.windowEnd ?? input.stats.last.x);

  const datasetLite: DatasetLite = {
    id: input.dataset.id,
    title: input.dataset.title,
    seriesLabel: input.series.meta.label,
    unit: input.series.meta.unit,
    from,
    to,
    origin: input.dataset.origin as DatasetOrigin,
    phase: input.phase,
  };

  const pins = (input.pins ?? [])
    .filter((p) => Number.isFinite(p.x) && p.x >= from && p.x <= to)
    .slice(0, 8)
    .map((p) => ({ x: Math.round(p.x), title: p.title.slice(0, 100) }));

  const cleanQuestion = input.question
    ? input.question.replace(/\s+/g, ' ').trim().slice(0, MAX_QUESTION_CHARS)
    : undefined;

  const payload: ExplainRequest = {
    kind: input.kind,
    tier: input.tier,
    dataset: datasetLite,
    stats: roundedStats,
  };

  if (pins.length > 0) payload.pins = pins;
  if (input.sketch) payload.sketch = roundSketch(input.sketch, input.series.meta.unit);
  if (cleanQuestion) payload.question = cleanQuestion;
  if (input.kind === 'jargon' && input.jargon) {
    payload.jargon = {
      headers: input.jargon.headers.slice(0, 20).map((h) => String(h).slice(0, 60)),
      sampleRows: input.jargon.sampleRows.slice(0, 3).map((row) =>
        row.slice(0, 20).map((cell) => (cell === null ? null : typeof cell === 'number' ? cell : String(cell).slice(0, 40))),
      ),
    };
  }

  if (input.kind === 'jargon' && input.jargonHeaders) {
    const cleaned = cleanJargonHeadersInput(input.jargonHeaders);
    if (cleaned) payload.jargonHeaders = cleaned;
  }

  return payload;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const asFinite = (v: unknown, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

const asPoint = (v: unknown): { x: number; y: number } => {
  if (!isRecord(v)) return { x: 0, y: 0 };
  return { x: asFinite(v.x), y: asFinite(v.y) };
};

const asRegression = (v: unknown): Regression => {
  if (!isRecord(v)) {
    return { slope: 0, slopePerDecade: 0, intercept: 0, rSquared: 0, pearsonR: null, n: 0, from: 0, to: 0 };
  }
  return {
    slope: asFinite(v.slope),
    slopePerDecade: asFinite(v.slopePerDecade),
    intercept: asFinite(v.intercept),
    rSquared: asFinite(v.rSquared),
    pearsonR: v.pearsonR === null ? null : asFinite(v.pearsonR, 0),
    n: asFinite(v.n),
    from: asFinite(v.from),
    to: asFinite(v.to),
  };
};

/**
 * Server-side allowlist sanitizer: strips unknown properties, validates enums, caps `question`
 * at 200 chars, and guarantees raw data arrays can never sneak into the prompt.
 */
export function sanitizeExplainRequest(raw: unknown): ExplainRequest | null {
  if (!isRecord(raw)) return null;

  const kind = raw.kind;
  if (kind !== 'explain' && kind !== 'qa' && kind !== 'jargon') return null;

  const tier = raw.tier;
  if (typeof tier !== 'string' || !(EXPLAIN_TIERS as readonly string[]).includes(tier)) return null;

  if (!isRecord(raw.dataset) || !isRecord(raw.stats)) return null;

  const ds = raw.dataset;
  const st = raw.stats;
  const validOrigins: readonly DatasetOrigin[] = ['live', 'snapshot', 'upload'];
  const validPhases: readonly DatasetLite['phase'][] = ['explore', 'draw-hidden', 'draw-revealed'];

  const origin = typeof ds.origin === 'string' && (validOrigins as readonly string[]).includes(ds.origin)
    ? (ds.origin as DatasetOrigin)
    : 'snapshot';
  const phase = typeof ds.phase === 'string' && (validPhases as readonly string[]).includes(ds.phase)
    ? (ds.phase as DatasetLite['phase'])
    : 'explore';

  const dataset: DatasetLite = {
    id: typeof ds.id === 'string' ? ds.id.slice(0, 80) : 'unknown',
    title: typeof ds.title === 'string' ? ds.title.slice(0, 140) : 'Science dataset',
    seriesLabel: typeof ds.seriesLabel === 'string' ? ds.seriesLabel.slice(0, 120) : 'Series',
    unit: typeof ds.unit === 'string' ? ds.unit.slice(0, 32) : '',
    from: Math.round(asFinite(ds.from)),
    to: Math.round(asFinite(ds.to)),
    origin,
    phase,
  };

  const deltaRaw = st.deltaSinceYear;
  let deltaSinceYear: DeltaSinceYear | null = null;
  if (isRecord(deltaRaw)) {
    if (deltaRaw.error === 'no-data') {
      deltaSinceYear = { year: Math.round(asFinite(deltaRaw.year)), error: 'no-data' };
    } else {
      deltaSinceYear = {
        year: Math.round(asFinite(deltaRaw.year)),
        from: asFinite(deltaRaw.from),
        to: asFinite(deltaRaw.to),
        change: asFinite(deltaRaw.change),
        pct: deltaRaw.pct === null ? null : asFinite(deltaRaw.pct, 0),
        span: asFinite(deltaRaw.span),
      };
    }
  }

  const stats: StatsSummary = {
    seriesId: typeof st.seriesId === 'string' ? st.seriesId.slice(0, 60) : '',
    unit: typeof st.unit === 'string' ? st.unit.slice(0, 32) : dataset.unit,
    n: Math.max(0, Math.round(asFinite(st.n))),
    mean: asFinite(st.mean),
    sd: asFinite(st.sd),
    min: asPoint(st.min),
    max: asPoint(st.max),
    first: asPoint(st.first),
    last: asPoint(st.last),
    regression: asRegression(st.regression),
    regressionRecent: st.regressionRecent ? asRegression(st.regressionRecent) : null,
    deltaSinceYear,
    anomalies: Array.isArray(st.anomalies)
      ? st.anomalies.slice(0, 5).map((a) => {
          const rec = isRecord(a) ? a : {};
          return { x: Math.round(asFinite(rec.x)), y: asFinite(rec.y), zScore: asFinite(rec.zScore) };
        })
      : [],
    correlations: Array.isArray(st.correlations)
      ? st.correlations.slice(0, 4).map((c) => {
          const rec = isRecord(c) ? c : {};
          return {
            seriesId: typeof rec.seriesId === 'string' ? rec.seriesId.slice(0, 60) : '',
            label: typeof rec.label === 'string' ? rec.label.slice(0, 80) : '',
            rAll: rec.rAll === null ? null : asFinite(rec.rAll, 0),
            rPost1980: rec.rPost1980 === null ? null : asFinite(rec.rPost1980, 0),
            n: Math.max(0, Math.round(asFinite(rec.n))),
          };
        })
      : [],
  };

  const clean: ExplainRequest = { kind, tier: tier as ExplainTier, dataset, stats };

  if (Array.isArray(raw.pins)) {
    const pins = raw.pins
      .slice(0, 8)
      .filter(isRecord)
      .map((p) => ({
        x: Math.round(asFinite(p.x)),
        title: typeof p.title === 'string' ? p.title.slice(0, 100) : '',
      }))
      .filter((p) => p.title.length > 0);
    if (pins.length > 0) clean.pins = pins;
  }

  if (isRecord(raw.sketch)) {
    const sk = raw.sketch;
    const bias = sk.bias === 'underestimated' || sk.bias === 'overestimated' || sk.bias === 'accurate'
      ? sk.bias
      : 'accurate';
    const lg = isRecord(sk.largestGap) ? sk.largestGap : {};
    clean.sketch = {
      score: Math.max(0, Math.min(100, Math.round(asFinite(sk.score)))),
      nrmse: asFinite(sk.nrmse, 1),
      rmse: asFinite(sk.rmse),
      directionMatch: asFinite(sk.directionMatch),
      bias,
      meanError: asFinite(sk.meanError),
      largestGap: { x: Math.round(asFinite(lg.x)), gap: asFinite(lg.gap) },
      userSlopePerDecade: asFinite(sk.userSlopePerDecade),
      actualSlopePerDecade: asFinite(sk.actualSlopePerDecade),
      hiddenStart: Math.round(asFinite(sk.hiddenStart)),
      hiddenEnd: Math.round(asFinite(sk.hiddenEnd)),
      pointsDrawn: Math.max(0, Math.round(asFinite(sk.pointsDrawn))),
    };
  }

  if (typeof raw.question === 'string' && raw.question.trim().length > 0) {
    clean.question = raw.question.replace(/\s+/g, ' ').trim().slice(0, MAX_QUESTION_CHARS);
  }

  if (kind === 'jargon' && isRecord(raw.jargon) && Array.isArray(raw.jargon.headers)) {
    clean.jargon = {
      headers: raw.jargon.headers.slice(0, 20).map((h) => String(h).slice(0, 60)),
      sampleRows: Array.isArray(raw.jargon.sampleRows)
        ? raw.jargon.sampleRows.slice(0, 3).map((row) =>
            Array.isArray(row) ? row.slice(0, 20).map((c) => (c === null ? null : typeof c === 'number' ? c : String(c).slice(0, 40))) : [],
          )
        : [],
    };
  }

  if (kind === 'jargon') {
    const jargonHeaders = cleanJargonHeadersInput(raw.jargonHeaders);
    if (jargonHeaders) clean.jargonHeaders = jargonHeaders;
  }

  return clean;
}

/** Collects every numeric value present in a sanitized `ExplainRequest` for grounding verification. */
export function collectAllowedNumbers(req: ExplainRequest): number[] {
  const nums: number[] = [];
  const push = (v: number | null | undefined) => {
    if (typeof v === 'number' && Number.isFinite(v)) {
      nums.push(v);
      nums.push(Math.abs(v));
    }
  };

  const { stats, dataset, sketch, pins } = req;
  push(dataset.from);
  push(dataset.to);
  push(stats.n);
  push(stats.mean);
  push(stats.sd);
  push(stats.min.x);
  push(stats.min.y);
  push(stats.max.x);
  push(stats.max.y);
  push(stats.first.x);
  push(stats.first.y);
  push(stats.last.x);
  push(stats.last.y);
  push(stats.last.y - stats.first.y);
  push(stats.last.x - stats.first.x);
  push(stats.max.y - stats.min.y);
  push(stats.max.y - stats.mean);
  push(stats.mean - stats.min.y);
  push(stats.regression.rSquared * 100);
  if (stats.regressionRecent) {
    push(stats.regressionRecent.to - stats.regressionRecent.from);
    push(stats.regressionRecent.rSquared * 100);
  }

  const pushReg = (reg: Regression | null) => {
    if (!reg) return;
    push(reg.slope);
    push(reg.slopePerDecade);
    push(reg.intercept);
    push(reg.rSquared);
    push(reg.pearsonR);
    push(reg.n);
    push(reg.from);
    push(reg.to);
  };
  pushReg(stats.regression);
  pushReg(stats.regressionRecent);

  if (stats.deltaSinceYear && !('error' in stats.deltaSinceYear)) {
    push(stats.deltaSinceYear.year);
    push(stats.deltaSinceYear.from);
    push(stats.deltaSinceYear.to);
    push(stats.deltaSinceYear.change);
    push(stats.deltaSinceYear.pct);
    push(stats.deltaSinceYear.span);
  }

  for (const anomaly of stats.anomalies) {
    push(anomaly.x);
    push(anomaly.y);
    push(anomaly.zScore);
  }

  for (const corr of stats.correlations) {
    push(corr.rAll);
    push(corr.rPost1980);
    push(corr.n);
  }

  if (pins) {
    for (const pin of pins) push(pin.x);
  }

  if (sketch) {
    push(sketch.score);
    push(sketch.nrmse);
    push(sketch.rmse);
    push(sketch.directionMatch);
    push(sketch.meanError);
    push(sketch.largestGap.x);
    push(sketch.largestGap.gap);
    push(sketch.userSlopePerDecade);
    push(sketch.actualSlopePerDecade);
    push(sketch.hiddenStart);
    push(sketch.hiddenEnd);
    push(sketch.pointsDrawn);
  }

  return nums;
}

// ── Deterministic template fallback (used offline, optimistically, and on grounding failure) ──

const fmtSigned = (v: number, unit: string): string => {
  const digits = COUNT_UNITS.has(unit) ? 1 : 2;
  const abs = Math.abs(v).toFixed(digits);
  const body = unit === '°C' || unit === '°C anomaly' ? `${abs} °C` : unit === 'ppm' ? `${abs} ppm` : unit ? `${abs} ${unit}` : abs;
  if (v > 0) return `+${body}`;
  if (v < 0) return `−${body}`;
  return body;
};

const fmtVal = (v: number, unit: string): string => {
  const digits = COUNT_UNITS.has(unit) ? 1 : 2;
  const abs = Math.abs(v).toFixed(digits);
  if (unit === '°C' || unit === '°C anomaly') return `${v < 0 ? '−' : ''}${abs} °C`;
  if (unit === 'ppm') return `${abs} ppm`;
  if (unit === 'approaches') return `${Math.round(Math.abs(v))}`;
  if (unit === 'sunspots') return `${abs}`;
  return unit ? `${abs} ${unit}` : abs;
};

const OFF_TOPIC_PATTERN =
  /\b(recipe|cook|pasta|pizza|football|soccer|cricket|ipl|nba|nfl|movie|film|actor|song|lyrics|bitcoin|crypto|stock price|invest|buy|lottery|poem|joke|homework essay|write code|javascript|python|president|election|capital of|translate)\b/i;

const JARGON_MAP: Record<string, string> = {
  tas: 'Air temperature',
  tavg: 'Average temperature',
  tmean: 'Mean temperature',
  temp: 'Temperature',
  anom: 'Temperature anomaly',
  co2: 'CO₂ concentration',
  co2_ppm: 'CO₂ (ppm)',
  ppm: 'Parts per million (ppm)',
  sn: 'Sunspot number',
  sunspots: 'Sunspot number',
  yr: 'Year',
  year: 'Year',
  date: 'Date',
  dist: 'Miss distance',
  dist_ld: 'Miss distance (lunar distances)',
  ld: 'Lunar distance (LD)',
  diam: 'Diameter',
  h_mag: 'Brightness (H magnitude)',
};

export function isOffTopicQuestion(question: string, req: ExplainRequest): boolean {
  if (OFF_TOPIC_PATTERN.test(question)) return true;
  if (req.kind === 'qa' && req.dataset.phase === 'draw-hidden') {
    // Check if the user explicitly asked about a hidden year > dataset.to
    const years = question.match(/\b(19\d{2}|20\d{2})\b/g);
    if (years && years.some((y) => Number(y) > req.dataset.to)) {
      return true;
    }
  }
  return false;
}

/**
 * Deterministic template explainer used both optimistically on the client (zero-lag UX)
 * and on the server whenever `LLM_API_KEY` is absent or the LLM fails grounding.
 */
export function buildDeterministicFallback(req: ExplainRequest): ExplainResponse {
  const { dataset, stats, tier, sketch, pins = [], question } = req;

  // CSV uploader (object rows): `{ label, unit? }` per header from the deterministic dictionary.
  if (req.kind === 'jargon' && req.jargonHeaders) {
    const labels = translateHeaders(req.jargonHeaders.headers);
    return {
      headline: 'Plain-English column labels',
      bullets: req.jargonHeaders.headers.slice(0, 3).map((h) => `${h} → ${labels[h].label}`),
      takeaway: 'Labels come from a built-in science dictionary, based on the column names.',
      labels,
      source: 'fallback',
    };
  }

  // Legacy (row arrays): header → plain string, unchanged.
  if (req.kind === 'jargon' && req.jargon) {
    const labels: Record<string, string> = {};
    for (const header of req.jargon.headers) {
      const key = header.trim().toLowerCase();
      const matchedKey = Object.keys(JARGON_MAP).find((k) => key === k || key.includes(k));
      // Headers the legacy table does not know still get the shared dictionary ("pl_rade" → "Planet radius").
      labels[header] = matchedKey ? JARGON_MAP[matchedKey] : translateHeader(header).label;
    }
    return {
      headline: 'Plain-English column labels',
      bullets: req.jargon.headers.slice(0, 3).map((h) => `${h} → ${labels[h]}`),
      takeaway: 'Labels were cleaned up into everyday science terms.',
      labels,
      source: 'fallback',
    };
  }

  const subject = dataset.seriesLabel.toLowerCase();
  const unit = stats.unit || dataset.unit;
  const from = dataset.from;
  const to = dataset.to;
  const peakYear = Math.round(stats.max.x);
  const peakVal = fmtVal(stats.max.y, unit);
  const rate = fmtSigned(stats.regression.slopePerDecade, unit);
  const r2 = stats.regression.rSquared.toFixed(2);
  const hiddenNote = dataset.phase === 'draw-hidden';

  if (req.kind === 'qa' && question) {
    if (isOffTopicQuestion(question, req)) {
      return {
        headline: "This dataset doesn't cover that.",
        bullets: [
          hiddenNote
            ? `While reality is hidden, this view only covers ${from}–${to}.`
            : `This dataset covers ${subject} from ${from} to ${to}.`,
        ],
        takeaway: `Try asking about the trend, peak in ${peakYear}, or a visible event pin.`,
        answer: "This dataset doesn't cover that.",
        source: 'fallback',
      };
    }

    const qLower = question.toLowerCase();
    const matchedPin = pins.find((p) => qLower.includes(String(p.x)) || qLower.includes(p.title.toLowerCase().split(' ')[0]));

    if (matchedPin) {
      const answer = `${matchedPin.title} (${matchedPin.x}): this event stands out against the ${rate}/decade background trend in ${from}–${to}.`;
      return {
        headline: matchedPin.title,
        bullets: [
          `Marked at ${matchedPin.x} within the visible ${from}–${to} record.`,
          `Overall linear trend is ${rate} per decade (R² = ${r2}).`,
        ],
        takeaway: `Click the pin at ${matchedPin.x} on the chart for the primary source link.`,
        answer,
        source: 'fallback',
      };
    }

    if (/\b(natural|sun|cycle|variation|cause|co2|carbon|correlat)\b/i.test(question)) {
      const corrNote = stats.correlations
        .map((c) => `${c.label}: r = ${c.rAll !== null ? c.rAll.toFixed(2) : 'n/a'}`)
        .join('; ');
      const direction = stats.regression.slopePerDecade >= 0 ? 'upward' : 'downward';
      const answer =
        stats.regression.rSquared >= 0.7
          ? `A single 11-year solar cycle oscillates up and down, whereas ${subject} shows a sustained ${rate}/decade trend (R² = ${r2}) across ${from}–${to}.`
          : `${subject} shows a ${rate}/decade ${direction} linear trend (R² = ${r2}) alongside ±${fmtVal(stats.sd, unit)} year-to-year variability across ${from}–${to}. Short swings reflect natural weather/cycle variability, while the multi-decade slope tracks the underlying directional shift.`;
      return {
        headline: 'Trend vs. natural cycles',
        bullets: [
          `Linear trend: ${rate} per decade (R² = ${r2}) over ${from}–${to}.`,
          ...(corrNote ? [`Visible correlations: ${corrNote}.`] : []),
        ],
        takeaway: 'Natural cycles repeat up and down; sustained trends keep pushing in one direction.',
        answer,
        source: 'fallback',
      };
    }

    if (/\b(sketch|guess|score|bias|gap)\b/i.test(question) && sketch) {
      const gapYear = Math.round(sketch.largestGap.x);
      const answer = `Your Data Intuition Score is ${sketch.score}% (${sketch.bias}). Your slope was ${fmtSigned(sketch.userSlopePerDecade, unit)}/decade vs. actual ${fmtSigned(sketch.actualSlopePerDecade, unit)}/decade, with the largest gap in ${gapYear} (${fmtVal(sketch.largestGap.gap, unit)}).`;
      return {
        headline: `Sketch review: ${sketch.score}%`,
        bullets: [
          `Bias: ${sketch.bias} (mean error ${fmtSigned(sketch.meanError, unit)}).`,
          `Largest gap in ${gapYear}: ${fmtVal(sketch.largestGap.gap, unit)}.`,
        ],
        takeaway: 'Comparing your slope with the actual slope is the fastest way to calibrate intuition.',
        answer,
        source: 'fallback',
      };
    }

    if (/\b(asteroid|hit|impact|spike|more often|moon)\b/i.test(question)) {
      const answer = `Recorded close approaches rose from ${fmtVal(stats.first.y, unit)} in ${from} to ${fmtVal(stats.last.y, unit)} in ${to} (peaking at ${peakVal} in ${peakYear}), driven mainly by better sky surveys rather than more asteroids.`;
      return {
        headline: 'Better telescopes, more detections',
        bullets: [
          `Peak year in view: ${peakYear} (${peakVal}).`,
          `Rate of change: ${rate} per decade (R² = ${r2}).`,
        ],
        takeaway: 'An upward count mostly reflects modern survey telescopes spotting smaller passers-by.',
        answer,
        source: 'fallback',
      };
    }

    if (/\b(warmest|hottest|highest|peak|maximum|max)\b/i.test(question)) {
      const answer = `The highest value in ${from}–${to} was ${peakVal} in ${peakYear}, compared with a series average of ${fmtVal(stats.mean, unit)} and a ${rate}/decade trend (R² = ${r2}).`;
      return {
        headline: `Peak in ${peakYear}: ${peakVal}`,
        bullets: [
          `Highest value: ${peakVal} in ${peakYear}.`,
          `Series average: ${fmtVal(stats.mean, unit)}; linear trend: ${rate}/decade (R² = ${r2}).`,
        ],
        takeaway: `All numbers come directly from the visible ${from}–${to} record.`,
        answer,
        source: 'fallback',
      };
    }

    if (/\b(coldest|coolest|lowest|minimum|min)\b/i.test(question)) {
      const lowYear = Math.round(stats.min.x);
      const lowVal = fmtVal(stats.min.y, unit);
      const answer = `The lowest value in ${from}–${to} was ${lowVal} in ${lowYear}, compared with a series average of ${fmtVal(stats.mean, unit)} and a peak of ${peakVal} in ${peakYear}.`;
      return {
        headline: `Low in ${lowYear}: ${lowVal}`,
        bullets: [
          `Lowest value: ${lowVal} in ${lowYear}.`,
          `Series average: ${fmtVal(stats.mean, unit)}; peak: ${peakVal} in ${peakYear}.`,
        ],
        takeaway: `All numbers come directly from the visible ${from}–${to} record.`,
        answer,
        source: 'fallback',
      };
    }

    const delta = stats.deltaSinceYear && !('error' in stats.deltaSinceYear) ? stats.deltaSinceYear : null;
    const answer = delta
      ? `Since ${delta.year}, ${subject} changed by ${fmtSigned(delta.change, unit)} (${fmtVal(delta.from, unit)} → ${fmtVal(delta.to, unit)}). Across ${from}–${to}, the linear trend is ${rate} per decade (R² = ${r2}).`
      : `Across ${from}–${to}, ${subject} moved from ${fmtVal(stats.first.y, unit)} to ${fmtVal(stats.last.y, unit)}, with a linear trend of ${rate} per decade (R² = ${r2}) and a peak of ${peakVal} in ${peakYear}.`;
    return {
      headline: `${dataset.seriesLabel} (${from}–${to})`,
      bullets: [
        `Linear trend: ${rate} per decade (R² = ${r2}).`,
        `Peak in view: ${peakVal} in ${peakYear}.`,
      ],
      takeaway: `All numbers come directly from the visible ${from}–${to} record.`,
      answer,
      source: 'fallback',
    };
  }

  // Standard summary (`kind === 'explain'`)
  if (tier === 'explorer') {
    const direction = stats.last.y > stats.first.y ? 'went up' : stats.last.y < stats.first.y ? 'went down' : 'stayed steady';
    return {
      headline: `${dataset.seriesLabel} ${direction} from ${from} to ${to}`,
      bullets: [
        `Started at ${fmtVal(stats.first.y, unit)} in ${from} and reached ${fmtVal(stats.last.y, unit)} in ${to}.`,
        `The highest point in view is ${peakVal} in ${peakYear}.`,
        ...(sketch
          ? [`Your Draw It First guess scored ${sketch.score}% (${sketch.bias}).`]
          : [`Overall pace: about ${rate} every 10 years.`]),
      ],
      takeaway: hiddenNote
        ? `Reveal the hidden years after ${to} to test your prediction!`
        : `Look at the long-term direction rather than any single zig-zag year.`,
      source: 'fallback',
    };
  }

  if (tier === 'scientist') {
    const recent = stats.regressionRecent
      ? `Recent trend (${stats.regressionRecent.from}–${stats.regressionRecent.to}): ${fmtSigned(stats.regressionRecent.slopePerDecade, unit)}/decade (R² = ${stats.regressionRecent.rSquared.toFixed(2)}).`
      : `Series mean ${fmtVal(stats.mean, unit)}, SD ${fmtVal(stats.sd, unit)} across n = ${stats.n} points.`;
    return {
      headline: `OLS ${rate}/decade (R² = ${r2}) over ${from}–${to}`,
      bullets: [
        `Full window (${from}–${to}, n = ${stats.n}): slope ${rate}/decade, R² = ${r2}, range ${fmtVal(stats.min.y, unit)} (${Math.round(stats.min.x)}) to ${peakVal} (${peakYear}).`,
        recent,
        ...(sketch
          ? [
              `User sketch score ${sketch.score}% (${sketch.bias}, RMSE ${fmtVal(sketch.rmse, unit)}, largest gap ${fmtVal(sketch.largestGap.gap, unit)} in ${Math.round(sketch.largestGap.x)}).`,
            ]
          : stats.correlations.length > 0 && stats.correlations[0].rAll !== null
            ? [`Cross-series Pearson r(${stats.correlations[0].label}) = ${stats.correlations[0].rAll.toFixed(2)} (n = ${stats.correlations[0].n}).`]
            : [`Peak recorded value: ${peakVal} in ${peakYear}.`]),
      ],
      takeaway: `Residual variance reflects short-term variability around the ${rate}/decade linear trajectory.`,
      source: 'fallback',
    };
  }

  // Default tier: 'student' (Grades 7–12)
  const delta = stats.deltaSinceYear && !('error' in stats.deltaSinceYear) ? stats.deltaSinceYear : null;
  const firstBullet = delta
    ? `Since ${delta.year}, ${subject} shifted by ${fmtSigned(delta.change, unit)} (${fmtVal(delta.from, unit)} → ${fmtVal(delta.to, unit)}).`
    : `Between ${from} and ${to}, ${subject} moved from ${fmtVal(stats.first.y, unit)} to ${fmtVal(stats.last.y, unit)} (${fmtSigned(stats.last.y - stats.first.y, unit)}).`;

  const secondBullet =
    stats.regression.rSquared >= 0.7
      ? `The straight-line fit is strong (R² = ${r2}), climbing at ${rate} per decade.`
      : `Year-to-year swings are large around a ${rate}/decade linear trend (R² = ${r2}).`;

  const thirdBullet = sketch
    ? `Your sketch scored ${sketch.score}% (${sketch.bias}), with the largest miss in ${Math.round(sketch.largestGap.x)} (${fmtVal(sketch.largestGap.gap, unit)}).`
    : pins.length > 0
      ? `Notable marker: ${pins[pins.length - 1].title} (${pins[pins.length - 1].x}).`
      : `Peak in view: ${peakVal} in ${peakYear}.`;

  return {
    headline:
      sketch
        ? `Reality rose faster than expected — your sketch scored ${sketch.score}%`
        : `${dataset.seriesLabel}: ${rate}/decade across ${from}–${to}`,
    bullets: [firstBullet, secondBullet, thirdBullet],
    takeaway: hiddenNote
      ? `Sketch what you think happens after ${to}, then click Reveal Reality to compare.`
      : `Long-term slopes reveal the signal that single-year ups and downs can hide.`,
    source: 'fallback',
  };
}

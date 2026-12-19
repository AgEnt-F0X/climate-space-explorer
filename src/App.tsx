import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleDot, Eye, PencilLine, RotateCcw, Sparkles } from 'lucide-react';
import type { ExplainTier, JargonLabel, ScienceDataset } from '../shared/types';
import { ChartCanvas } from './components/chart/ChartCanvas';
import { ScoreCard } from './components/chart/ScoreCard';
import { ControlStrip, type CsvStripState, type DatasetView } from './components/ControlStrip';
import { CsvUploader, type CsvColumnOption } from './components/CsvUploader';
import { IntelligencePanel } from './components/IntelligencePanel';
import { Badge } from './components/ui/primitives';
import {
  buildCsvDataset,
  buildCsvSeries,
  csvSeriesLabel,
  type ParsedCsv,
} from './datasets/csvDataset';
import {
  buildEarthSunDataset,
  getSeries,
  loadAsteroidsDataset,
  resolvePins,
  type CuratedId,
  type EarthSeriesId,
} from './datasets/registry';
import { maskDatasetForReveal, useSketch, type ChartMode } from './hooks/useSketch';
import {
  birthYearNote,
  chartCaption,
  cityFallbackNotice,
  parseBirthYear,
  type BirthYearState,
  type StatusNotice,
} from './utils/captions';
import { formatValue } from './utils/chartMath';
import { correlationInfo, summarizeSeries } from './utils/statsEngine';
import { DEFAULT_CITY, initialCitySelection, useCityDataset, type CitySelection } from './hooks/useDataset';
import { useJargonLabels, type JargonState } from './hooks/useJargonLabels';
import { CoachLine } from './components/CoachLine';
import {
  DEFAULT_PREFERENCES,
  dismissCoach,
  isCoachDismissed,
  loadPreferences,
  savePreferences,
} from './utils/persistence';

/** Shown for uploaded files without a Year column, where the birth-year box is disabled. */
const NO_BIRTH_YEAR_NOTE = 'Birth-year pin requires a Year column';
const NO_BIRTH_YEAR: BirthYearState = { raw: '', year: null, error: null };

/** First-visit tip: "Think you know what happened after 1995? Try Draw It First →". */
interface CoachTip {
  /** Last visible year before the hidden zone; null when the x axis is not a year. */
  cutoff: number | null;
  onTry: () => void;
  onDismiss: () => void;
}

/** What the intelligence panel lists under "Column translator". */
export interface JargonPanelState {
  entries: { header: string; label: JargonLabel }[];
  status: JargonState['status'];
  source: JargonState['source'];
}

interface LegendEntry {
  label: string;
  color: string;
  note?: string;
  dashed?: boolean;
}

function Legend({ entries }: { entries: LegendEntry[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
      {entries.map((entry) => (
        <li key={entry.label} className="flex items-center gap-1.5">
          <span
            className={`inline-block h-2.5 w-2.5 rounded-full ${entry.dashed ? 'border border-dashed bg-transparent' : ''}`}
            style={entry.dashed ? { borderColor: entry.color } : { background: entry.color }}
            aria-hidden="true"
          />
          {entry.label}
          {entry.note && <span className="text-muted/70"> · {entry.note}</span>}
        </li>
      ))}
    </ul>
  );
}

function legendFor(dataset: ScienceDataset, showSketchLegend: boolean, revealed: boolean): LegendEntry[] {
  const active = getSeries(dataset, dataset.activeSeriesId) ?? dataset.series[0];
  const overlay = getSeries(dataset, dataset.overlaySeriesId);
  if (active.meta.kind === 'bubble') {
    return [
      { label: 'Closer than the Moon', color: '#f43f5e', note: 'highlighted' },
      { label: 'Farther than the Moon', color: '#38bdf8', note: 'bubble area = asteroid size' },
    ];
  }
  const entries: LegendEntry[] = [
    { label: active.meta.label, color: active.meta.color, note: revealed ? 'reality' : 'left axis' },
  ];
  if (overlay) entries.push({ label: 'Sunspot cycle', color: overlay.meta.color, note: 'right axis' });
  if (showSketchLegend) {
    entries.push({
      label: 'Your guess',
      color: '#f59e0b',
      note: revealed ? 'dashed' : `${dataset.revealCutoff + 1}–${dataset.endYear}`,
      dashed: revealed,
    });
  }
  return entries;
}

interface ModeSwitchProps {
  mode: ChartMode;
  onChange: (mode: ChartMode) => void;
}

function ModeSwitch({ mode, onChange }: ModeSwitchProps) {
  return (
    <div
      role="group"
      aria-label="Chart mode"
      className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-line bg-canvas p-1"
    >
      <button
        type="button"
        aria-pressed={mode === 'explore'}
        onClick={() => onChange('explore')}
        className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
          mode === 'explore' ? 'bg-raised text-ink' : 'text-muted hover:text-ink'
        }`}
      >
        Explore
      </button>
      <button
        type="button"
        aria-pressed={mode === 'draw'}
        onClick={() => onChange('draw')}
        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
          mode === 'draw'
            ? 'bg-accent text-canvas'
            : 'border border-accent/50 bg-accent/10 text-accent hover:bg-accent/20'
        }`}
      >
        <PencilLine size={14} aria-hidden="true" />
        Draw It First
      </button>
    </div>
  );
}

interface ChartCardProps {
  dataset: ScienceDataset;
  visibleDataset: ScienceDataset;
  visiblePins: ReturnType<typeof resolvePins>;
  stats: ReturnType<typeof summarizeSeries>;
  birthYear: BirthYearState;
  tier: ExplainTier;
  mode: ChartMode;
  masked: boolean;
  sketch: ReturnType<typeof useSketch>;
  /** Inline status lines shown above the chart (e.g. a city that fell back to the snapshot). */
  statusNotices: StatusNotice[];
  /** First-visit tip above the chart; null once dismissed or while drawing. */
  coach: CoachTip | null;
  onModeChange: (mode: ChartMode) => void;
}

function ChartCard({
  dataset,
  visibleDataset,
  visiblePins,
  stats,
  birthYear,
  tier,
  mode,
  masked,
  sketch,
  statusNotices,
  coach,
  onModeChange,
}: ChartCardProps) {
  const active = getSeries(dataset, dataset.activeSeriesId) ?? dataset.series[0];
  const visibleSummarised = getSeries(visibleDataset, visibleDataset.activeSeriesId) ?? visibleDataset.series[0];
  const isDrawActive = mode === 'draw' && active.meta.kind === 'line';

  const caption = chartCaption({
    stats,
    seriesLabel:
      visibleSummarised.meta.id === 'approachesPerYear'
        ? 'Number of close approaches'
        : visibleSummarised.meta.label,
    place: visibleDataset.place?.name,
    tier,
    xUnit: visibleDataset.xUnit,
  });

  const hasPins = visiblePins.length > 0;
  const birthYearHidden = masked && birthYear.year !== null && birthYear.year > dataset.revealCutoff;

  const birthYearNotice = birthYear.error
    ? ({ tone: 'error', text: birthYear.error } as const)
    : !birthYearHidden && birthYear.year !== null
      ? (() => {
          const text = birthYearNote(
            birthYear.year,
            visibleDataset.startYear,
            visibleDataset.endYear,
            visibleSummarised.meta.label,
            visibleSummarised.points.some((point) => Math.round(point.x) === birthYear.year),
          );
          return text ? ({ tone: 'note', text } as const) : null;
        })()
      : null;

  const asteroidsAutoSwitched = mode === 'draw' && dataset.activeSeriesId === 'approachesPerYear';

  return (
    <>
      <div className="min-h-5 space-y-0.5" aria-live="polite">
        {coach && <CoachLine cutoff={coach.cutoff} onTry={coach.onTry} onDismiss={coach.onDismiss} />}
        {statusNotices.map((notice) => (
          <p
            key={notice.text}
            role="status"
            className={notice.tone === 'error' ? 'text-xs text-coral' : 'text-xs text-muted'}
          >
            {notice.tone === 'error' ? notice.text : `Note: ${notice.text}`}
          </p>
        ))}
        {birthYearNotice && (
          <p
            id="birth-year-note"
            role="status"
            className={birthYearNotice.tone === 'error' ? 'text-xs text-coral' : 'text-xs text-muted'}
          >
            {birthYearNotice.tone === 'error' ? birthYearNotice.text : `Note: ${birthYearNotice.text}`}
          </p>
        )}
      </div>

      <section aria-labelledby="chart-title" className="min-w-0 rounded-2xl border border-line bg-surface p-3 lg:p-4">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-72">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="chart-title" className="min-w-0 truncate text-base font-semibold text-ink">
                {dataset.title}
              </h2>
              {asteroidsAutoSwitched && <Badge tone="solar">Yearly count mode</Badge>}
              {dataset.notices.map((notice) => (
                <Badge
                  key={notice}
                  title={notice === 'Offline snapshot' ? 'Live data could not be loaded — showing the bundled snapshot.' : undefined}
                >
                  {notice}
                </Badge>
              ))}
            </div>
            <p className="mt-0.5 text-xs leading-5 text-muted">{dataset.subtitle}</p>
          </div>
          <ModeSwitch mode={mode} onChange={onModeChange} />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <Legend entries={legendFor(dataset, isDrawActive, sketch.revealed)} />
          <p className="flex min-w-0 items-start gap-1.5 text-sm leading-6 text-ink">
            <Sparkles size={16} className="mt-1 shrink-0 text-accent" aria-hidden="true" />
            <span>{caption}</span>
          </p>
        </div>

        {/* 300px on phones (keeps Draw It First and its controls on one screen); taller from lg up. */}
        <div className="mt-2 h-[300px] lg:h-[clamp(300px,52vh,480px)]">
          <ChartCanvas
            dataset={dataset}
            birthYear={birthYear.year}
            sketch={sketch}
            mode={mode}
          />
        </div>

        {isDrawActive && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas/70 px-3 py-2">
            <p className="text-xs text-muted">
              {sketch.revealed
                ? 'Reality revealed — hover anywhere on the chart to compare year by year.'
                : sketch.rawPoints.length === 0
                  ? `Sketch your prediction across ${dataset.revealCutoff + 1}–${dataset.endYear} on the shaded zone.`
                  : sketch.rawPoints.length === 1
                    ? 'Keep dragging across the hidden years to enable reveal.'
                    : 'Ready when you are — reveal reality to score your intuition.'}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={sketch.clearSketch}
                disabled={sketch.rawPoints.length === 0 && !sketch.revealed}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-45"
              >
                <RotateCcw size={13} aria-hidden="true" />
                Clear Sketch
              </button>
              {!sketch.revealed && (
                <button
                  type="button"
                  onClick={sketch.reveal}
                  disabled={!sketch.canReveal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-canvas transition-colors hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Eye size={13} aria-hidden="true" />
                  Reveal Reality
                </button>
              )}
            </div>
          </div>
        )}

        {isDrawActive && sketch.revealed && sketch.result && (
          <ScoreCard
            result={sketch.result}
            shortSketch={sketch.shortSketch}
            unit={active.meta.unit}
            onReset={sketch.clearSketch}
          />
        )}

        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className="flex items-center gap-1.5 text-[11px] text-muted">
            {hasPins && <CircleDot size={12} className="text-coral" aria-hidden="true" />}
            {hasPins
              ? 'Hover or tap for exact values. Click a pin to see what happened that year.'
              : 'Hover or tap the chart for exact values.'}
          </p>
          <p className="text-[11px] text-muted">
            Data:{' '}
            {dataset.sources.map((source, index) => (
              <span key={source.id}>
                {index > 0 && ' · '}
                {source.url ? (
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent transition-colors hover:text-accent-deep"
                  >
                    {source.label}
                  </a>
                ) : (
                  source.label
                )}
              </span>
            ))}
          </p>
        </div>

        {/* Keeps the visible peak value available to assistive tech. */}
        <p className="sr-only">
          Peak {formatValue(stats.max.y, stats.unit)} in {Math.round(stats.max.x)}.
        </p>
      </section>
    </>
  );
}

function PendingCard({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-6 text-sm text-muted">
      {failed ? (
        <div className="flex flex-wrap items-center gap-3">
          <span>The asteroid data could not be loaded.</span>
          <button
            type="button"
            onClick={onRetry}
            className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-canvas transition-colors hover:bg-accent-deep"
          >
            Try again
          </button>
        </div>
      ) : (
        <span>Loading 7,727 recorded close approaches…</span>
      )}
    </section>
  );
}

interface ExplorerWorkspaceProps {
  dataset: ScienceDataset;
  birthYear: BirthYearState;
  tier: ExplainTier;
  mode: ChartMode;
  statusNotices: StatusNotice[];
  jargon: JargonPanelState | null;
  coach: CoachTip | null;
  onModeChange: (mode: ChartMode) => void;
}

function ExplorerWorkspace({ dataset, birthYear, tier, mode, statusNotices, jargon, coach, onModeChange }: ExplorerWorkspaceProps) {
  const active = getSeries(dataset, dataset.activeSeriesId) ?? dataset.series[0];
  const perYear = getSeries(dataset, 'approachesPerYear');
  const summarised = active.meta.kind === 'bubble' && perYear ? perYear : active;

  const isDrawActive = mode === 'draw' && active.meta.kind === 'line';
  const sketch = useSketch({
    dataset,
    activeSeries: isDrawActive ? active : undefined,
    active: isDrawActive,
  });

  const masked = isDrawActive && !sketch.revealed;

  // CRITICAL spoiler masking: until revealed, slice dataset to x <= revealCutoff for KPIs, pins, captions, and /api/explain.
  const visibleDataset = useMemo(
    () => maskDatasetForReveal(dataset, masked ? dataset.revealCutoff : null),
    [dataset, masked],
  );

  const visibleSummarised = getSeries(visibleDataset, summarised.meta.id) ?? visibleDataset.series[0];

  const stats = useMemo(
    () =>
      summarizeSeries(visibleSummarised.points, {
        seriesId: visibleSummarised.meta.id,
        unit: visibleSummarised.meta.unit,
        birthYear: birthYear.year,
        correlations:
          visibleDataset.kind === 'earth-sun'
            ? visibleDataset.series
                .filter((series) => series.meta.id !== visibleSummarised.meta.id)
                .map((series) =>
                  correlationInfo(
                    visibleSummarised.points,
                    series.meta.id,
                    series.meta.label,
                    series.points,
                  ),
                )
            : [],
      }),
    [visibleSummarised, visibleDataset.kind, visibleDataset.series, birthYear.year],
  );

  const visiblePins = useMemo(
    () =>
      resolvePins(visibleDataset).filter(
        (entry) =>
          entry.pin.seriesId === visibleDataset.activeSeriesId ||
          entry.pin.seriesId === visibleDataset.overlaySeriesId,
      ),
    [visibleDataset],
  );

  return (
    <div className="grid flex-1 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex min-w-0 flex-col gap-3">
        <ChartCard
          dataset={dataset}
          visibleDataset={visibleDataset}
          visiblePins={visiblePins}
          stats={stats}
          birthYear={birthYear}
          tier={tier}
          mode={mode}
          masked={masked}
          sketch={sketch}
          statusNotices={statusNotices}
          coach={coach}
          onModeChange={onModeChange}
        />
      </div>

      <IntelligencePanel
        visibleDataset={visibleDataset}
        stats={stats}
        visiblePins={visiblePins}
        tier={tier}
        birthYear={birthYear.year}
        masked={masked}
        sketchResult={isDrawActive && sketch.revealed ? sketch.result : null}
        jargon={jargon}
      />
    </div>
  );
}

export function App() {
  // Last visit's selections, restored once at start-up (validated field by field; null on a first visit).
  const [prefs] = useState(() => loadPreferences());

  const [datasetId, setDatasetId] = useState<DatasetView>(prefs?.datasetId ?? 'city');
  const [city, setCity] = useState<CitySelection>(() => initialCitySelection(prefs?.city));
  const [earthSeries, setEarthSeries] = useState<EarthSeriesId>('temp');
  const [overlay, setOverlay] = useState(true);
  const [birthYear, setBirthYear] = useState(() => parseBirthYear(prefs?.birthYear ?? DEFAULT_PREFERENCES.birthYear));
  const [tier, setTier] = useState<ExplainTier>(prefs?.tier ?? DEFAULT_PREFERENCES.tier);
  const [mode, setMode] = useState<ChartMode>('explore');
  const [coachDismissed, setCoachDismissed] = useState(() => isCoachDismissed());

  // A visit that ended on an uploaded CSV reopens on the last curated dataset (the file is gone).
  const lastCuratedRef = useRef<CuratedId>(prefs?.datasetId ?? DEFAULT_PREFERENCES.datasetId);
  useEffect(() => {
    if (datasetId !== 'csv') lastCuratedRef.current = datasetId;
    savePreferences({ datasetId: lastCuratedRef.current, tier, birthYear: birthYear.raw, city });
  }, [datasetId, tier, birthYear.raw, city]);

  const dismissCoachTip = useCallback(() => {
    setCoachDismissed(true);
    dismissCoach();
  }, []);

  // Trying Draw It First counts as the "first interaction" and retires the tip for good.
  const handleModeChange = useCallback(
    (next: ChartMode) => {
      setMode(next);
      if (next === 'draw') dismissCoachTip();
    },
    [dismissCoachTip],
  );

  // Uploaded CSV: the cleaned table, the plotted column, and whether the dropzone dialog is open.
  const [csv, setCsv] = useState<ParsedCsv | null>(null);
  const [csvHeader, setCsvHeader] = useState<string | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const jargonLabels = useJargonLabels(csv);

  // My City Climate: the bundled snapshot until another city resolves, then its live ERA5 series.
  const { dataset: cityDataset, load: cityLoad } = useCityDataset(city);

  // The asteroid snapshot is a separate ~300 KB chunk: fetched after first paint, cached in the registry.
  const [asteroids, setAsteroids] = useState<ScienceDataset | null>(null);
  const [asteroidsFailed, setAsteroidsFailed] = useState(false);

  const loadAsteroids = useCallback(() => {
    setAsteroidsFailed(false);
    loadAsteroidsDataset().then(
      (result) => setAsteroids(result),
      () => setAsteroidsFailed(true),
    );
  }, []);

  useEffect(() => {
    loadAsteroids();
  }, [loadAsteroids]);

  const csvSeries = useMemo(
    () => (csv ? buildCsvSeries(csv, jargonLabels.labels) : null),
    [csv, jargonLabels.labels],
  );
  const activeCsvHeader = csvHeader ?? csv?.numericHeaders[0] ?? '';
  const csvColumns = useMemo<CsvColumnOption[]>(
    () =>
      csv?.numericHeaders.map((header) => {
        const label = csvSeriesLabel(header, jargonLabels.labels);
        return { value: header, label, raw: header !== label ? header : undefined };
      }) ?? [],
    [csv, jargonLabels.labels],
  );

  const dataset = useMemo(() => {
    if (datasetId === 'csv') return csv && csvSeries ? buildCsvDataset(csv, csvSeries, activeCsvHeader) : cityDataset;
    if (datasetId === 'city') return cityDataset;
    if (datasetId === 'earth-sun') return buildEarthSunDataset({ active: earthSeries, overlay });
    if (!asteroids) return null;
    // Asteroids auto-switch: Draw It First uses the yearly close-approach line series instead of event bubbles.
    if (mode === 'draw' && asteroids.activeSeriesId !== 'approachesPerYear') {
      return {
        ...asteroids,
        activeSeriesId: 'approachesPerYear',
        subtitle:
          'Yearly count of asteroid close approaches within 5 Moon-distances, 1900–2025. Automatically switched to yearly counts for sketching.',
      };
    }
    return asteroids;
  }, [datasetId, earthSeries, overlay, asteroids, mode, cityDataset, csv, csvSeries, activeCsvHeader]);

  // Uploaded files without a time column are plotted by row, so there is no year to pin.
  const birthYearDisabled = dataset?.xUnit === 'index';
  const shownBirthYear = birthYearDisabled ? NO_BIRTH_YEAR : birthYear;

  // A failed city load explains itself above the chart, next to the "Offline snapshot" badge.
  const statusNotices = useMemo<StatusNotice[]>(() => {
    const notices: StatusNotice[] = [];
    if (datasetId === 'city') {
      const notice = cityFallbackNotice(cityLoad, DEFAULT_CITY.name);
      if (notice) notices.push(notice);
    }
    if (birthYearDisabled) notices.push({ tone: 'note', text: NO_BIRTH_YEAR_NOTE });
    return notices;
  }, [datasetId, cityLoad, birthYearDisabled]);

  const jargonPanel = useMemo<JargonPanelState | null>(
    () =>
      csv && datasetId === 'csv'
        ? {
            entries: csv.headers.map((header) => ({ header, label: jargonLabels.labels[header] ?? { label: header } })),
            status: jargonLabels.status,
            source: jargonLabels.source,
          }
        : null,
    [csv, datasetId, jargonLabels],
  );
  const handleCsvLoaded = useCallback((loaded: ParsedCsv) => {
    setCsv(loaded);
    setCsvHeader(null);
    setDatasetId('csv');
    setCsvOpen(false);
  }, []);

  // First-visit tip above the chart, until Draw It First is tried or the tip is dismissed.
  const coach: CoachTip | null =
    coachDismissed || mode === 'draw'
      ? null
      : {
          cutoff: dataset && dataset.xUnit !== 'index' ? dataset.revealCutoff : null,
          onTry: () => handleModeChange('draw'),
          onDismiss: dismissCoachTip,
        };

  const stripCsv: CsvStripState | null = csv
    ? { fileName: csv.fileName, columns: csvColumns, activeHeader: activeCsvHeader }
    : null;

  return (
    <main className="mx-auto flex min-h-screen max-w-[1600px] flex-col gap-3 p-3 lg:p-5">
      <ControlStrip
        datasetId={datasetId}
        onDatasetId={setDatasetId}
        cityName={dataset?.place?.name ?? DEFAULT_CITY.name}
        city={city}
        onCity={setCity}
        cityLoad={cityLoad}
        earthSeries={earthSeries}
        onEarthSeries={setEarthSeries}
        overlay={overlay}
        onOverlay={setOverlay}
        birthYear={shownBirthYear}
        onBirthYear={(raw) => setBirthYear(parseBirthYear(raw))}
        birthYearDisabled={birthYearDisabled}
        birthYearNote={birthYearDisabled ? NO_BIRTH_YEAR_NOTE : null}
        tier={tier}
        onTier={setTier}
        csv={stripCsv}
        onCsvHeader={setCsvHeader}
        onUploadClick={() => setCsvOpen(true)}
      />

      {dataset ? (
        <ExplorerWorkspace
          dataset={dataset}
          birthYear={shownBirthYear}
          tier={tier}
          mode={mode}
          statusNotices={statusNotices}
          jargon={jargonPanel}
          coach={coach}
          onModeChange={handleModeChange}
        />
      ) : (
        <PendingCard failed={asteroidsFailed} onRetry={loadAsteroids} />
      )}

      <CsvUploader
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        onLoaded={handleCsvLoaded}
        loaded={
          csv
            ? {
                fileName: csv.fileName,
                rows: csv.rows.length,
                numericHeaders: csv.numericHeaders,
                cleanedCount: csv.cleanedCount,
                notices: csv.notices,
              }
            : null
        }
        columns={csvColumns}
        activeHeader={activeCsvHeader}
        onActiveHeader={setCsvHeader}
      />
    </main>
  );
}

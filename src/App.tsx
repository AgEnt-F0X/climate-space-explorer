import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CircleDot,
  Eye,
  Maximize2,
  MessageSquare,
  PencilLine,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type {
  CorrelationInfo,
  ExplainKind,
  ExplainRequest,
  ExplainTier,
  JargonLabel,
  ScienceDataset,
  StatsSummary,
} from '../shared/types';
import { buildExplainerPayload } from '../shared/explainPayload';
import { fetchExplanation, getCachedExplanation } from './api/explainClient';
import { buildFallbackExplainer } from './api/fallbackExplainer';
import { ChartCanvas } from './components/chart/ChartCanvas';
import { ScoreCard } from './components/chart/ScoreCard';
import { CitySearch } from './components/CitySearch';
import { CinematicLoader } from './components/CinematicLoader';
import { CoachLine } from './components/CoachLine';
import { ControlStrip, type CsvStripState, type DatasetView } from './components/ControlStrip';
import { CsvUploader, YColumnSelect, type CsvColumnOption } from './components/CsvUploader';
import {
  IntelligencePanel,
  type DrawerTab,
  type QaHistoryItem,
} from './components/IntelligencePanel';
import { Badge, Segmented, Toggle, type SegmentOption } from './components/ui/primitives';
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
import {
  DEFAULT_CITY,
  citySelectionFromPlace,
  initialCitySelection,
  useCityDataset,
  type CityLoadState,
  type CitySelection,
} from './hooks/useDataset';
import { OrbitalIntro, shouldPlayIntro } from './components/OrbitalIntro';
import { playLaunchAudio, playTelemetryTick } from './utils/spaceAudio';
import { useExplainer, type ExplainerSource, type ExplainerStatus } from './hooks/useExplainer';
import { useJargonLabels, type JargonState } from './hooks/useJargonLabels';
import { maskDatasetForReveal, useSketch, type ChartMode } from './hooks/useSketch';
import {
  birthYearNote,
  chartCaption,
  cityFallbackNotice,
  parseBirthYear,
  type BirthYearState,
  type StatusNotice,
} from './utils/captions';
import { formatChange, formatValue } from './utils/chartMath';
import {
  DEFAULT_PREFERENCES,
  dismissCoach,
  isCoachDismissed,
  loadPreferences,
  savePreferences,
} from './utils/persistence';
import { correlationInfo, summarizeSeries } from './utils/statsEngine';

// Lazy-load Three.js 3D scene so `three` stays in its own async chunk and jsdom tests never touch WebGL.
const SpaceScene3D = lazy(() => import('./components/SpaceScene3D'));

type ViewMode = 'observatory' | 'studio';

const NO_BIRTH_YEAR_NOTE = 'Birth-year pin requires a Year column';
const NO_BIRTH_YEAR: BirthYearState = { raw: '', year: null, error: null };

const EARTH_SERIES: readonly SegmentOption<EarthSeriesId>[] = [
  { value: 'temp', label: 'Temp' },
  { value: 'co2', label: 'CO₂' },
];

interface CoachTip {
  cutoff: number | null;
  onTry: () => void;
  onDismiss: () => void;
}

export interface JargonPanelState {
  entries: { header: string; label: JargonLabel }[];
  status: JargonState['status'];
  source: JargonState['source'];
}

// Formats geographic coordinates cleanly: e.g. "35.68°N, 139.65°E"
function formatCoords(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${ns}, ${Math.abs(lon).toFixed(2)}°${ew}`;
}

function datasetEyebrow(dataset: ScienceDataset): string {
  if (dataset.kind === 'city') return `ERA5 reanalysis · ${dataset.startYear}–${dataset.endYear}`;
  if (dataset.kind === 'earth-sun') return `NASA GISS × SILSO · ${dataset.startYear}–${dataset.endYear}`;
  if (dataset.kind === 'asteroids') return 'JPL CNEOS · within 5 lunar distances';
  if (dataset.xUnit === 'index') return `Uploaded CSV · rows ${dataset.startYear}–${dataset.endYear}`;
  return `Uploaded CSV · ${dataset.startYear}–${dataset.endYear}`;
}

function starterChipsFor(dataset: ScienceDataset, masked: boolean): readonly [string, string] {
  if (dataset.kind === 'csv') {
    return masked
      ? ['What is the overall trend?', 'Which point stands out?']
      : ['What is the overall trend?', 'Which point stands out most?'];
  }
  if (dataset.kind === 'city') {
    return masked
      ? ['How did temperature shift by 1995?', 'Is this natural variation?']
      : ['Is this natural variation?', 'Which year was warmest?'];
  }
  if (dataset.kind === 'earth-sun') {
    if (dataset.activeSeriesId === 'co2') {
      return ['Why does CO₂ rise every year?', 'Do sunspots drive CO₂?'];
    }
    return ['Why did 1991 dip?', 'Is this natural variation?'];
  }
  return ['Why did close approaches spike?', 'Are asteroids hitting more often?'];
}

function heroReadoutFor(
  dataset: ScienceDataset,
  stats: StatsSummary,
  birthYear: number | null,
): { value: string; sub: string } {
  if (dataset.kind === 'asteroids' && dataset.activeSeriesId !== 'approachesPerYear') {
    const count = getSeries(dataset, 'approachesPerYear')?.points.reduce((sum, p) => sum + p.y, 0) ?? stats.n;
    return {
      value: new Intl.NumberFormat('en').format(Math.round(count)),
      sub: `Close approaches · ${dataset.startYear}–${dataset.endYear}`,
    };
  }
  const delta = stats.deltaSinceYear && !('error' in stats.deltaSinceYear) ? stats.deltaSinceYear : null;
  const from = delta ? delta.year : Math.round(stats.first.x);
  const to = Math.round(stats.last.x);
  const value = delta
    ? formatChange(delta.change, stats.unit)
    : formatChange(stats.last.y - stats.first.y, stats.unit);
  const placeTag = dataset.place?.name ? dataset.place.name.split(',')[0] : dataset.kind === 'earth-sun' ? (dataset.activeSeriesId === 'co2' ? 'Mauna Loa' : 'Global') : dataset.kind === 'asteroids' ? 'Per year' : 'Custom';
  const spanTag =
    dataset.xUnit === 'index'
      ? `Rows ${from}–${to}`
      : delta && birthYear !== null
        ? `${placeTag} · ${delta.year}–${to}`
        : `${placeTag} · ${from}–${to}`;
  return { value, sub: spanTag };
}

function BirthYearInput({
  birthYear,
  onBirthYear,
  disabled,
  note,
}: {
  birthYear: BirthYearState;
  onBirthYear: (raw: string) => void;
  disabled: boolean;
  note: string | null;
}) {
  return (
    <label
      title={disabled ? (note ?? undefined) : undefined}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-[10px] border bg-white/[0.03] px-2.5 py-1.5 transition-colors ${
        birthYear.error ? 'border-coral' : 'border-line focus-within:border-line-strong'
      } ${disabled ? 'opacity-50' : ''}`}
    >
      <span className="whitespace-nowrap text-xs font-medium text-muted">
        Born in
      </span>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        disabled={disabled}
        value={disabled ? '' : birthYear.raw}
        onChange={(event) => onBirthYear(event.target.value)}
        placeholder="2008"
        aria-label="Birth year"
        aria-invalid={birthYear.error !== null}
        aria-describedby={note ? 'birth-year-note' : undefined}
        className="w-11 bg-transparent font-mono text-xs font-semibold text-ink outline-none placeholder:font-normal placeholder:text-muted/60 tabular-nums disabled:cursor-not-allowed"
      />
    </label>
  );
}

interface DatasetControlsProps {
  datasetId: DatasetView;
  city: CitySelection;
  onCity: (city: CitySelection) => void;
  cityLoad: CityLoadState;
  earthSeries: EarthSeriesId;
  onEarthSeries: (id: EarthSeriesId) => void;
  overlay: boolean;
  onOverlay: (value: boolean) => void;
  csv: CsvStripState | null;
  onCsvHeader: (header: string) => void;
  birthYear: BirthYearState;
  onBirthYear: (raw: string) => void;
  birthYearDisabled: boolean;
  birthYearNoteText: string | null;
  compact?: boolean;
}

function DatasetControls({
  datasetId,
  city,
  onCity,
  cityLoad,
  earthSeries,
  onEarthSeries,
  overlay,
  onOverlay,
  csv,
  onCsvHeader,
  birthYear,
  onBirthYear,
  birthYearDisabled,
  birthYearNoteText,
  compact,
}: DatasetControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {datasetId === 'city' && (
        <CitySearch
          value={city}
          onChange={onCity}
          load={cityLoad}
          compact
          className={compact ? 'w-48 max-w-full' : 'w-52 max-w-full'}
        />
      )}
      {datasetId === 'earth-sun' && (
        <>
          <Segmented
            size="sm"
            dense
            value={earthSeries}
            options={EARTH_SERIES}
            onChange={onEarthSeries}
            ariaLabel="Earth × Sun series"
          />
          <Toggle checked={overlay} onChange={onOverlay} label="Sunspots" />
        </>
      )}
      {datasetId === 'csv' && csv && (
        <YColumnSelect
          columns={csv.columns}
          value={csv.activeHeader}
          onChange={onCsvHeader}
          className="max-w-48"
        />
      )}
      {datasetId !== 'asteroids' && (
        <BirthYearInput
          birthYear={birthYear}
          onBirthYear={onBirthYear}
          disabled={birthYearDisabled}
          note={birthYearNoteText}
        />
      )}
    </div>
  );
}

interface ExplorerWorkspaceProps {
  dataset: ScienceDataset;
  datasetId: DatasetView;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  drawerOpen: boolean;
  drawerTab: DrawerTab;
  onOpenDrawer: (tab: DrawerTab) => void;
  onDrawerTab: (tab: DrawerTab) => void;
  onCloseDrawer: () => void;
  city: CitySelection;
  onCity: (city: CitySelection) => void;
  cityLoad: CityLoadState;
  earthSeries: EarthSeriesId;
  onEarthSeries: (id: EarthSeriesId) => void;
  overlay: boolean;
  onOverlay: (value: boolean) => void;
  csv: CsvStripState | null;
  onCsvHeader: (header: string) => void;
  birthYear: BirthYearState;
  onBirthYear: (raw: string) => void;
  birthYearDisabled: boolean;
  birthYearNoteText: string | null;
  tier: ExplainTier;
  mode: ChartMode;
  statusNotices: StatusNotice[];
  jargon: JargonPanelState | null;
  coach: CoachTip | null;
  onModeChange: (mode: ChartMode) => void;
  onOpenDrawStudio: () => void;
  onCityDeltaChange: (delta: string) => void;
  soundOn: boolean;
  hudRevealed: boolean;
}

function ExplorerWorkspace({
  dataset,
  datasetId,
  view,
  onViewChange,
  drawerOpen,
  drawerTab,
  onOpenDrawer,
  onDrawerTab,
  onCloseDrawer,
  city,
  onCity,
  cityLoad,
  earthSeries,
  onEarthSeries,
  overlay,
  onOverlay,
  csv,
  onCsvHeader,
  birthYear,
  onBirthYear,
  birthYearDisabled,
  birthYearNoteText,
  tier,
  mode,
  statusNotices,
  jargon,
  coach,
  onModeChange,
  onOpenDrawStudio,
  onCityDeltaChange,
  soundOn,
  hudRevealed,
}: ExplorerWorkspaceProps) {
  const active = getSeries(dataset, dataset.activeSeriesId) ?? dataset.series[0];
  const perYear = getSeries(dataset, 'approachesPerYear');
  const summarised = active.meta.kind === 'bubble' && perYear ? perYear : active;

  const isDrawActive = view === 'studio' && mode === 'draw' && active.meta.kind === 'line';
  const sketch = useSketch({
    dataset,
    activeSeries: isDrawActive ? active : undefined,
    active: isDrawActive,
  });

  const masked = isDrawActive && !sketch.revealed;

  // CRITICAL spoiler masking: slice dataset to x <= revealCutoff pre-reveal for KPIs, pins, captions, and /api/explain.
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

  // Shared grounded AI explainer (powers BOTH SOF-3 inset & Intel Drawer with 1 request)
  const phase = masked ? 'draw-hidden' : sketch.revealed && sketch.result ? 'draw-revealed' : 'explore';
  const windowEnd = visibleDataset.endYear;
  const explainPayload = useMemo<ExplainRequest>(
    () =>
      buildExplainerPayload({
        kind: 'explain',
        tier,
        dataset: visibleDataset,
        series: visibleSummarised,
        stats,
        phase,
        windowStart: visibleDataset.startYear,
        windowEnd,
        pins: visiblePins.map((entry) => ({ x: entry.pin.x, title: entry.pin.title })),
        sketch: isDrawActive && sketch.revealed ? sketch.result : null,
      }),
    [tier, visibleDataset, visibleSummarised, stats, phase, windowEnd, visiblePins, isDrawActive, sketch.revealed, sketch.result],
  );
  const explainer = useExplainer(explainPayload);

  // Shared Q&A state for Intel Drawer
  const [qaPayload, setQaPayload] = useState<ExplainRequest | null>(null);
  const [qaAnswer, setQaAnswer] = useState<string | null>(null);
  const [qaStatus, setQaStatus] = useState<ExplainerStatus>('ready');
  const [qaSource, setQaSource] = useState<ExplainerSource>('fallback');
  const [qaHistory, setQaHistory] = useState<QaHistoryItem[]>([]);

  const contextResetKey = `${visibleDataset.id}|${visibleDataset.activeSeriesId}|${tier}|${phase}|${windowEnd}`;
  useEffect(() => {
    setQaPayload(null);
    setQaAnswer(null);
    setQaStatus('ready');
    setQaHistory([]);
  }, [contextResetKey]);

  useEffect(() => {
    if (!qaPayload || !qaPayload.question) return;
    const q = qaPayload.question;
    const fallback = buildFallbackExplainer(qaPayload);
    const fallbackText = fallback.answer ?? fallback.headline;
    setQaAnswer(fallbackText);

    const record = (answer: string, source: ExplainerSource) => {
      setQaHistory((prev) => {
        const next = [...prev];
        const last = next[next.length - 1];
        if (last && last.question === q) {
          next[next.length - 1] = { question: q, answer, source };
          return next;
        }
        return [...next, { question: q, answer, source }];
      });
    };

    const cached = getCachedExplanation(qaPayload);
    if (cached) {
      const text = cached.response.answer ?? cached.response.headline;
      setQaAnswer(text);
      setQaSource(cached.source);
      setQaStatus('ready');
      record(text, cached.source);
      return;
    }

    setQaSource('fallback');
    setQaStatus('enhancing');
    record(fallbackText, 'fallback');
    const controller = new AbortController();
    fetchExplanation(qaPayload, controller.signal).then(
      ({ response, source }) => {
        if (!controller.signal.aborted) {
          const text = response.answer ?? response.headline;
          setQaAnswer(text);
          setQaSource(source);
          setQaStatus('ready');
          record(text, source);
        }
      },
      () => {
        if (!controller.signal.aborted) {
          setQaStatus('ready');
          setQaSource('fallback');
        }
      },
    );

    return () => controller.abort();
  }, [qaPayload]);

  const handleAsk = (question: string) => {
    const payload = buildExplainerPayload({
      kind: 'qa' as ExplainKind,
      tier,
      dataset: visibleDataset,
      series: visibleSummarised,
      stats,
      phase,
      windowStart: visibleDataset.startYear,
      windowEnd,
      pins: visiblePins.map((entry) => ({ x: entry.pin.x, title: entry.pin.title })),
      sketch: isDrawActive && sketch.revealed ? sketch.result : null,
      question,
    });
    setQaPayload(payload);
  };

  const earthCorrelations = useMemo(() => {
    if (visibleDataset.kind !== 'earth-sun') {
      return { tempVsSunspots: null as CorrelationInfo | null, tempVsCo2: null as CorrelationInfo | null };
    }
    const fromStats = (id: string) => stats.correlations.find((c) => c.seriesId === id) ?? null;
    return {
      tempVsSunspots: fromStats('sunspots'),
      tempVsCo2: fromStats('co2'),
    };
  }, [visibleDataset.kind, stats.correlations]);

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

  const hero = heroReadoutFor(dataset, stats, birthYear.year);
  const peakLabel =
    visibleDataset.xUnit === 'index' ? `ROW ${Math.round(stats.max.x)}` : String(Math.round(stats.max.x));
  const deltaObj = stats.deltaSinceYear && !('error' in stats.deltaSinceYear) ? stats.deltaSinceYear : null;
  const kpiDeltaLabel = deltaObj && birthYear.year !== null ? `Since ${deltaObj.year}` : 'Overall change';
  const kpiDeltaValue = deltaObj
    ? formatChange(deltaObj.change, stats.unit)
    : formatChange(stats.last.y - stats.first.y, stats.unit);

  useEffect(() => {
    onCityDeltaChange(kpiDeltaValue);
  }, [kpiDeltaValue, onCityDeltaChange]);

  const hasPins = visiblePins.length > 0;
  const asteroidsAutoSwitched = view === 'studio' && mode === 'draw' && dataset.activeSeriesId === 'approachesPerYear';

  return (
    <>
      {/* ─── STATE 1: OBSERVATORY (OrbitWatch Floating Cards + Bottom Chart Dock) ─── */}
      {view === 'observatory' && (
        <div className="pointer-events-none relative z-10 flex flex-1 flex-col justify-between">
          {/* Upper HUD row */}
          <div className="flex flex-col justify-between gap-4 px-3 pt-4 sm:flex-row sm:items-start lg:px-5 lg:pt-5">
            {/* Upper-Left Floating Dataset Card */}
            <div
              data-hud-obstacle
              className={`obs-panel hud-enter pointer-events-auto w-full max-w-xs space-y-3 p-4 ${
                hudRevealed ? 'translate-y-0 opacity-100' : 'translate-y-2.5 opacity-0'
              }`}
              style={{ transitionDelay: hudRevealed ? '65ms' : '0ms' }}
            >
              <div>
                <p className="caption-label text-subtle">{datasetEyebrow(dataset)}</p>
                <h1 className="heading-hero mt-1">
                  {dataset.title}
                </h1>
              </div>

              <DatasetControls
                datasetId={datasetId}
                city={city}
                onCity={onCity}
                cityLoad={cityLoad}
                earthSeries={earthSeries}
                onEarthSeries={onEarthSeries}
                overlay={overlay}
                onOverlay={onOverlay}
                csv={csv}
                onCsvHeader={onCsvHeader}
                birthYear={birthYear}
                onBirthYear={onBirthYear}
                birthYearDisabled={birthYearDisabled}
                birthYearNoteText={birthYearNoteText}
                compact
              />

              {(statusNotices.length > 0 || birthYearNotice) && (
                <div className="space-y-0.5" aria-live="polite">
                  {statusNotices.map((n) => (
                    <p key={n.text} role="status" className={`text-xs ${n.tone === 'error' ? 'text-coral' : 'text-muted'}`}>
                      {n.text}
                    </p>
                  ))}
                  {birthYearNotice && (
                    <p id="birth-year-note" role="status" className={`text-xs ${birthYearNotice.tone === 'error' ? 'text-coral' : 'text-muted'}`}>
                      {birthYearNotice.text}
                    </p>
                  )}
                </div>
              )}

              {/* 2 clean KPI figures */}
              <div className="grid grid-cols-2 gap-3 border-t border-line pt-3">
                <div>
                  <p className="caption-label text-subtle">{kpiDeltaLabel}</p>
                  <p className="mt-1 font-mono text-base font-semibold tracking-[-0.02em] text-ink tabular-nums">
                    {kpiDeltaValue}
                  </p>
                </div>
                <div>
                  <p className="caption-label text-subtle">Peak</p>
                  <p className="mt-1 font-mono text-base font-semibold tracking-[-0.02em] text-ink tabular-nums">
                    {peakLabel}
                  </p>
                </div>
              </div>

              {coach && (
                <div className="pt-0.5">
                  <CoachLine cutoff={coach.cutoff} onTry={coach.onTry} onDismiss={coach.onDismiss} />
                </div>
              )}
            </div>

            {/* Upper-Right Clean AI Brief Card */}
            <aside
              aria-label="AI brief summary"
              data-hud-obstacle
              className={`obs-panel hud-enter pointer-events-auto w-full p-4 sm:w-[320px] ${
                hudRevealed ? 'translate-y-0 opacity-100' : 'translate-y-2.5 opacity-0'
              }`}
              style={{ transitionDelay: hudRevealed ? '120ms' : '0ms' }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="caption-label text-subtle">Summary</span>
                {explainer.status === 'enhancing' ? (
                  <span className="inline-flex animate-pulse items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-2.5 py-0.5 font-mono text-[11px] font-medium text-muted">
                    <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
                    Enhancing…
                  </span>
                ) : explainer.source === 'ai' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-2.5 py-0.5 font-mono text-[11px] font-medium text-muted">
                    <span className="h-1.5 w-1.5 rounded-full bg-ok" aria-hidden="true" />
                    AI · Gemini
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-2.5 py-0.5 font-mono text-[11px] font-medium text-muted">
                    <span className="h-1.5 w-1.5 rounded-full bg-solar" aria-hidden="true" />
                    Work in progress
                  </span>
                )}
              </div>

              {explainer.data && (
                <div className="mt-2.5 space-y-1.5">
                  <p className="text-sm font-semibold leading-snug text-ink">
                    {explainer.data.headline}
                  </p>
                  {explainer.data.bullets[0] && (
                    <p className="line-clamp-2 text-xs leading-5 text-muted">
                      {explainer.data.bullets[0]}
                    </p>
                  )}
                </div>
              )}

              <div className="mt-3.5 grid grid-cols-2 gap-2 border-t border-line pt-3">
                <button
                  type="button"
                  onClick={() => onOpenDrawer('brief')}
                  className="obs-btn-ghost inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  Open dossier
                  <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenDrawer('ask')}
                  className="obs-btn-ghost inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  <MessageSquare size={13} strokeWidth={1.5} aria-hidden="true" />
                  Ask chart
                </button>
              </div>
            </aside>
          </div>

          {/* Bottom Full-Width Solid Chart Dock (ZERO backdrop-filter over SVG chart) */}
          <div
            data-hud-obstacle
            data-hud-chart-dock
            className={`obs-chart-surface hud-enter pointer-events-auto mx-3 mt-auto mb-3 overflow-visible px-4 py-3.5 lg:mx-5 lg:mb-4 lg:px-5 ${
              hudRevealed ? 'translate-y-0 opacity-100' : 'translate-y-3.5 opacity-0'
            }`}
            style={{ transitionDelay: hudRevealed ? '175ms' : '0ms' }}
          >
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-5">
              <div className="shrink-0 lg:w-[210px]">
                <p className="font-mono text-3xl font-semibold leading-none tracking-[-0.03em] text-ink tabular-nums">
                  {hero.value}
                </p>
                <p className="caption-label mt-2 text-subtle">{hero.sub}</p>
              </div>

              <div
                className="relative h-[144px] min-w-0 flex-1 lg:border-l lg:border-white/8 lg:pl-5"
                title="Hover for exact values, or click Expand chart"
              >
                <ChartCanvas
                  dataset={dataset}
                  birthYear={birthYear.year}
                  sketch={sketch}
                  mode="explore"
                  compact
                />
              </div>

              <div className="flex shrink-0 flex-row gap-2 lg:w-[172px] lg:flex-col">
                <button
                  type="button"
                  onClick={() => {
                    onModeChange('explore');
                    onViewChange('studio');
                  }}
                  className="obs-btn-ghost inline-flex flex-1 items-center justify-center gap-1.5 text-xs"
                >
                  <Maximize2 size={13} strokeWidth={1.5} aria-hidden="true" />
                  Expand chart
                </button>
                <button
                  type="button"
                  onClick={onOpenDrawStudio}
                  className="obs-btn-primary inline-flex flex-1 items-center justify-center gap-1.5 text-xs"
                >
                  <PencilLine size={13} strokeWidth={1.5} aria-hidden="true" />
                  Draw it first
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── STATE 2: STUDIO / DRAW (Solid #101b2e Chart Deck over OrbitWatch Horizon) ─── */}
      {view === 'studio' && (
        <div className="pointer-events-none relative z-10 flex flex-1 flex-col px-3 py-4 lg:px-5 lg:py-5">
          <section
            aria-labelledby="chart-title"
            className="obs-chart-surface pointer-events-auto mx-auto w-full max-w-5xl p-4 shadow-2xl lg:p-5"
          >
            {/* Stage header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3.5">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onViewChange('observatory')}
                  className="obs-btn-ghost inline-flex items-center gap-1.5 py-1.5 text-xs"
                >
                  <ArrowLeft size={13} aria-hidden="true" />
                  3D view
                </button>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 id="chart-title" className="text-lg font-semibold text-ink">
                      {dataset.title}
                    </h2>
                    {asteroidsAutoSwitched && <Badge tone="solar">Yearly count mode</Badge>}
                    {dataset.notices.map((notice) => (
                      <Badge key={notice}>{notice}</Badge>
                    ))}
                  </div>
                  <p className="caption-label mt-0.5">
                    {datasetEyebrow(dataset)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Chart mode"
                  className="inline-flex items-center gap-0.5 rounded-full border border-line bg-white/[0.04] p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={mode === 'explore'}
                    onClick={() => onModeChange('explore')}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                      mode === 'explore' ? 'bg-[#fafafa] text-[#090a0d]' : 'text-muted hover:text-white'
                    }`}
                  >
                    Explore
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === 'draw'}
                    onClick={() => onModeChange('draw')}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                      mode === 'draw'
                        ? 'bg-[#fafafa] text-[#090a0d]'
                        : 'text-muted hover:text-white'
                    }`}
                  >
                    <PencilLine size={13} strokeWidth={1.5} aria-hidden="true" />
                    Draw it first
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenDrawer('brief')}
                  className="obs-btn-ghost py-1.5 text-xs"
                >
                  Open dossier
                </button>
              </div>
            </div>

            {/* Contextual Controls + Tier Caption */}
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
              <DatasetControls
                datasetId={datasetId}
                city={city}
                onCity={onCity}
                cityLoad={cityLoad}
                earthSeries={earthSeries}
                onEarthSeries={onEarthSeries}
                overlay={overlay}
                onOverlay={onOverlay}
                csv={csv}
                onCsvHeader={onCsvHeader}
                birthYear={birthYear}
                onBirthYear={onBirthYear}
                birthYearDisabled={birthYearDisabled}
                birthYearNoteText={birthYearNoteText}
              />
              <p className="flex min-w-0 items-start gap-1.5 text-xs text-ink/90">
                <Sparkles size={13} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
                <span>{caption}</span>
              </p>
            </div>

            {(statusNotices.length > 0 || birthYearNotice) && (
              <div className="mt-2 flex flex-wrap gap-3" aria-live="polite">
                {statusNotices.map((notice) => (
                  <p key={notice.text} role="status" className={`text-xs ${notice.tone === 'error' ? 'text-coral' : 'text-muted'}`}>
                    {notice.text}
                  </p>
                ))}
                {birthYearNotice && (
                  <p id="birth-year-note" role="status" className={`text-xs ${birthYearNotice.tone === 'error' ? 'text-coral' : 'text-muted'}`}>
                    {birthYearNotice.text}
                  </p>
                )}
              </div>
            )}

            {/* Main interactive SVG chart stage (zero blur, zero 3D transform) */}
            <div className="mt-3 h-[clamp(340px,56vh,500px)] rounded-[10px] border border-line bg-[#090a0d]/80 p-1.5">
              <ChartCanvas
                dataset={dataset}
                birthYear={birthYear.year}
                sketch={sketch}
                mode={mode}
              />
            </div>

            {/* Draw It First controls */}
            {isDrawActive && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-white/[0.03] px-3.5 py-2.5">
                <p className="text-xs text-ink/90">
                  {sketch.revealed
                    ? 'Reality revealed — hover anywhere to compare year by year.'
                    : sketch.rawPoints.length === 0
                      ? `Sketch ${dataset.revealCutoff + 1}–${dataset.endYear} inside the hatched prediction zone.`
                      : sketch.rawPoints.length === 1
                        ? 'Keep dragging across the hidden years to enable reveal.'
                        : 'Ready — reveal reality to score your data intuition.'}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={sketch.clearSketch}
                    disabled={sketch.rawPoints.length === 0 && !sketch.revealed}
                    className="obs-btn-ghost inline-flex items-center gap-1.5 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <RotateCcw size={12} aria-hidden="true" />
                    Clear
                  </button>
                  {!sketch.revealed && (
                    <button
                      type="button"
                      onClick={() => {
                        if (soundOn) playTelemetryTick();
                        sketch.reveal();
                      }}
                      disabled={!sketch.canReveal}
                      className="obs-btn-primary inline-flex items-center gap-1.5 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-40 disabled:transform-none"
                    >
                      <Eye size={13} aria-hidden="true" />
                      Reveal reality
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

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-muted">
              <p className="flex items-center gap-1.5">
                {hasPins && <CircleDot size={11} className="text-coral" aria-hidden="true" />}
                {hasPins ? 'Hover for values · click a pin for event details.' : 'Hover or tap for exact values.'}
              </p>
              <p>
                DATA:{' '}
                {dataset.sources.map((source, index) => (
                  <span key={source.id}>
                    {index > 0 && ' · '}
                    {source.url ? (
                      <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:text-ink">
                        {source.label}
                      </a>
                    ) : (
                      source.label
                    )}
                  </span>
                ))}
              </p>
            </div>

            <p className="sr-only">
              Peak {formatValue(stats.max.y, stats.unit)} in {Math.round(stats.max.x)}.
            </p>
          </section>
        </div>
      )}

      {/* ─── STATE 3: INTEL DRAWER (Tabbed Slide-Over Mission Dossier) ─── */}
      <IntelligencePanel
        open={drawerOpen}
        tab={drawerTab}
        onTabChange={onDrawerTab}
        onClose={onCloseDrawer}
        visibleDataset={visibleDataset}
        stats={stats}
        tier={tier}
        birthYear={birthYear.year}
        masked={masked}
        explainer={explainer}
        chips={starterChipsFor(visibleDataset, masked)}
        qaAnswer={qaAnswer}
        qaStatus={qaStatus}
        qaSource={qaSource}
        qaHistory={qaHistory}
        onAsk={handleAsk}
        earthCorrelations={earthCorrelations}
        jargon={jargon}
      />
    </>
  );
}

function PendingView({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  return (
    <div className="pointer-events-auto relative z-10 flex flex-1 items-center justify-center p-6">
      <div className="obs-panel px-6 py-4 font-mono text-xs text-muted">
        {failed ? (
          <div className="flex flex-wrap items-center gap-3">
            <span>Asteroid catalog could not be loaded.</span>
            <button
              type="button"
              onClick={onRetry}
              className="obs-btn-primary px-3 py-1 text-xs"
            >
              Retry
            </button>
          </div>
        ) : (
          <span>Loading 7,727 recorded close approaches…</span>
        )}
      </div>
    </div>
  );
}

export function App() {
  const [prefs] = useState(() => loadPreferences());

  const [datasetId, setDatasetId] = useState<DatasetView>(prefs?.datasetId ?? 'city');
  const [city, setCity] = useState<CitySelection>(() => initialCitySelection(prefs?.city));
  const [earthSeries, setEarthSeries] = useState<EarthSeriesId>('temp');
  const [overlay, setOverlay] = useState(true);
  const [birthYear, setBirthYear] = useState(() => parseBirthYear(prefs?.birthYear ?? DEFAULT_PREFERENCES.birthYear));
  const [tier, setTier] = useState<ExplainTier>(prefs?.tier ?? DEFAULT_PREFERENCES.tier);
  const [mode, setMode] = useState<ChartMode>('explore');
  const [view, setView] = useState<ViewMode>('observatory');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('brief');
  const [coachDismissed, setCoachDismissed] = useState(() => isCoachDismissed());
  const [introActive, setIntroActive] = useState(false);
  const [hudRevealed, setHudRevealed] = useState(false);
  const [introKey, setIntroKey] = useState(0);
  const [soundOn, setSoundOn] = useState(false);
  const [cityDelta, setCityDelta] = useState('');
  const [startupLoading, setStartupLoading] = useState(true);
  const [startupFadingOut, setStartupFadingOut] = useState(false);
  const [startupShellReady, setStartupShellReady] = useState(false);
  const [startupFontsReady, setStartupFontsReady] = useState(false);
  const [startupSceneSteps, setStartupSceneSteps] = useState(0);
  const [startupSceneAvailable, setStartupSceneAvailable] = useState(true);
  const [playIntroAfterStartup] = useState(() => shouldPlayIntro());
  const introProgressListenerRef = useRef<((p: number) => void) | null>(null);
  const startupProgress = Math.round(
    ((Number(startupShellReady) + Number(startupFontsReady) + startupSceneSteps) / 6) * 100,
  );

  useEffect(() => {
    let active = true;
    setStartupShellReady(true);
    const markFontsReady = () => {
      if (active) setStartupFontsReady(true);
    };
    const fontsReady = document.fonts?.ready;
    if (fontsReady) void fontsReady.then(markFontsReady, markFontsReady);
    else markFontsReady();
    return () => {
      active = false;
    };
  }, []);

  const revealHudEarly = useCallback(() => {
    setHudRevealed(true);
  }, []);

  const finishIntro = useCallback(() => {
    setHudRevealed(true);
    setIntroActive(false);
  }, []);

  const handleStartupProgress = useCallback((completed: number, sceneAvailable = true) => {
    setStartupSceneSteps((previous) => Math.max(previous, Math.min(4, completed)));
    if (!sceneAvailable) setStartupSceneAvailable(false);
  }, []);

  useEffect(() => {
    if (!startupLoading || startupProgress < 100) return;
    const fadeTimer = window.setTimeout(() => setStartupFadingOut(true), 650);
    const finishTimer = window.setTimeout(() => {
      setStartupLoading(false);
      if (playIntroAfterStartup && startupSceneAvailable) {
        setHudRevealed(false);
        setIntroActive(true);
      } else {
        setHudRevealed(true);
      }
    }, 1150);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(finishTimer);
    };
  }, [playIntroAfterStartup, startupLoading, startupProgress, startupSceneAvailable]);

  const handleReplayLaunch = useCallback(() => {
    setView('observatory');
    setDrawerOpen(false);
    setHudRevealed(false);
    setIntroKey((k) => k + 1);
    setIntroActive(true);
    if (soundOn) playLaunchAudio();
  }, [soundOn]);

  const handleDatasetChange = useCallback(
    (next: DatasetView) => {
      // Stale intro guard: switching datasets immediately ends any active launch sequence
      if (introActive) finishIntro();
      setDatasetId(next);
      if (soundOn) playTelemetryTick();
    },
    [introActive, finishIntro, soundOn],
  );

  const handleToggleSound = useCallback(() => {
    setSoundOn((prev) => {
      const next = !prev;
      if (next) playTelemetryTick();
      return next;
    });
  }, []);

  const handleIntroFrame = useCallback((p: number) => {
    introProgressListenerRef.current?.(p);
  }, []);

  const lastCuratedRef = useRef<CuratedId>(prefs?.datasetId ?? DEFAULT_PREFERENCES.datasetId);
  useEffect(() => {
    if (datasetId !== 'csv') lastCuratedRef.current = datasetId;
    savePreferences({ datasetId: lastCuratedRef.current, tier, birthYear: birthYear.raw, city });
  }, [datasetId, tier, birthYear.raw, city]);

  const dismissCoachTip = useCallback(() => {
    setCoachDismissed(true);
    dismissCoach();
  }, []);

  const handleModeChange = useCallback(
    (next: ChartMode) => {
      setMode(next);
      if (next === 'draw') dismissCoachTip();
    },
    [dismissCoachTip],
  );

  const openDrawStudio = useCallback(() => {
    setMode('draw');
    setView('studio');
    dismissCoachTip();
  }, [dismissCoachTip]);

  const openDrawer = useCallback((tab: DrawerTab) => {
    setDrawerTab(tab);
    setDrawerOpen(true);
  }, []);

  const [csv, setCsv] = useState<ParsedCsv | null>(null);
  const [csvHeader, setCsvHeader] = useState<string | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const jargonLabels = useJargonLabels(csv);

  const { dataset: cityDataset, load: cityLoad } = useCityDataset(city);

  // Click-anywhere-on-Earth handler: instant coordinate selection + graceful ocean/remote reverse-geocode
  const reverseGeoAbortRef = useRef<AbortController | null>(null);
  const handleSelectGlobeLocation = useCallback(({ lat, lon }: { lat: number; lon: number }) => {
    reverseGeoAbortRef.current?.abort();
    const coordLabel = formatCoords(lat, lon);
    const nextSelection = citySelectionFromPlace({
      name: coordLabel,
      latitude: lat,
      longitude: lon,
    });
    setDatasetId('city');
    setCity(nextSelection);
    if (soundOn) playTelemetryTick();

    const controller = new AbortController();
    reverseGeoAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 4000);

    fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`,
      { signal: controller.signal },
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Record<string, unknown> | null) => {
        if (!data || controller.signal.aborted) return;
        const locality =
          (typeof data.city === 'string' && data.city.trim()) ||
          (typeof data.locality === 'string' && data.locality.trim()) ||
          (typeof data.principalSubdivision === 'string' && data.principalSubdivision.trim()) ||
          '';
        const country = typeof data.countryName === 'string' ? data.countryName.trim() : '';
        const oceanInfo = data.localityInfo as { informative?: { name?: string }[] } | undefined;
        const oceanName = oceanInfo?.informative?.[0]?.name?.trim() || '';
        const resolvedName = locality || (oceanName ? oceanName : `Ocean Sector · ${coordLabel}`);
        setCity((prev) =>
          prev.key === nextSelection.key
            ? { ...prev, name: resolvedName, country: country || undefined }
            : prev,
        );
      })
      .catch(() => {
        // Silent fallback: keep crisp coordinate label (ERA5 covers ocean & land globally).
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });
  }, [soundOn]);

  useEffect(() => () => reverseGeoAbortRef.current?.abort(), []);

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
    if (view === 'studio' && mode === 'draw' && asteroids.activeSeriesId !== 'approachesPerYear') {
      return {
        ...asteroids,
        activeSeriesId: 'approachesPerYear',
        subtitle:
          'Yearly count of asteroid close approaches within 5 Moon-distances, 1900–2025. Automatically switched to yearly counts for sketching.',
      };
    }
    return asteroids;
  }, [datasetId, earthSeries, overlay, asteroids, mode, view, cityDataset, csv, csvSeries, activeCsvHeader]);

  const birthYearDisabled = dataset?.xUnit === 'index';
  const shownBirthYear = birthYearDisabled ? NO_BIRTH_YEAR : birthYear;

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

  const coach: CoachTip | null =
    coachDismissed || mode === 'draw'
      ? null
      : {
          cutoff: dataset && dataset.xUnit !== 'index' ? dataset.revealCutoff : null,
          onTry: openDrawStudio,
          onDismiss: dismissCoachTip,
        };

  const stripCsv: CsvStripState | null = csv
    ? { fileName: csv.fileName, columns: csvColumns, activeHeader: activeCsvHeader }
    : null;

  return (
    <div
      data-theme-mode={datasetId}
      className="obs-sky-backdrop relative flex min-h-screen flex-col overflow-x-hidden text-ink"
    >
      {/* Persistent full-viewport lazy 3D WebGL scene (OrbitWatch shader + Surface-to-Space launch) */}
      <Suspense fallback={<div className="fixed inset-0 z-0 bg-transparent" aria-hidden="true" />}>
        <SpaceScene3D
          mode={datasetId}
          horizonMode={view === 'studio'}
          lat={dataset?.place?.latitude ?? 19.076}
          lon={dataset?.place?.longitude ?? 72.877}
          cityName={dataset?.place?.name ?? DEFAULT_CITY.name}
          cityDelta={cityDelta}
          sunspotsActive={datasetId === 'earth-sun' && overlay}
          introActive={introActive}
          introKey={introKey}
          onIntroFrame={handleIntroFrame}
          onIntroHudReveal={revealHudEarly}
          onIntroComplete={finishIntro}
          onStartupProgress={handleStartupProgress}
          hudVisible={hudRevealed}
          modalOpen={drawerOpen || csvOpen}
          onSelectLocation={handleSelectGlobeLocation}
        />
      </Suspense>

      <OrbitalIntro
        active={introActive}
        progressListenerRef={introProgressListenerRef}
        onSkip={finishIntro}
      />
      {startupLoading && <CinematicLoader progress={startupProgress} leaving={startupFadingOut} />}

      {/* Overlapping staggered HUD reveal — pointer-events-none so open space drags the 3D globe */}
      <div
        className={
          hudRevealed
            ? 'pointer-events-none relative z-10 flex min-h-screen flex-1 flex-col'
            : 'hud-locked pointer-events-none relative z-10 flex min-h-screen flex-1 flex-col'
        }
      >
        <div
          className={`hud-enter ${
            hudRevealed ? 'translate-y-0 opacity-100' : 'translate-y-[-8px] opacity-0'
          }`}
          style={{ transitionDelay: '0ms' }}
        >
          <ControlStrip
            datasetId={datasetId}
            onDatasetId={handleDatasetChange}
            cityName={dataset?.place?.name ?? DEFAULT_CITY.name}
            tier={tier}
            onTier={setTier}
            csv={stripCsv}
            onUploadClick={() => setCsvOpen(true)}
            studioActive={view === 'studio'}
            onReplayLaunch={handleReplayLaunch}
            soundOn={soundOn}
            onToggleSound={handleToggleSound}
          />
        </div>

        <main className="pointer-events-none relative z-10 flex flex-1 flex-col">
          {dataset ? (
            <ExplorerWorkspace
              dataset={dataset}
              datasetId={datasetId}
              view={view}
              onViewChange={setView}
              drawerOpen={drawerOpen}
              drawerTab={drawerTab}
              onOpenDrawer={openDrawer}
              onDrawerTab={setDrawerTab}
              onCloseDrawer={() => setDrawerOpen(false)}
              city={city}
              onCity={setCity}
              cityLoad={cityLoad}
              earthSeries={earthSeries}
              onEarthSeries={setEarthSeries}
              overlay={overlay}
              onOverlay={setOverlay}
              csv={stripCsv}
              onCsvHeader={setCsvHeader}
              birthYear={shownBirthYear}
              onBirthYear={(raw) => setBirthYear(parseBirthYear(raw))}
              birthYearDisabled={birthYearDisabled}
              birthYearNoteText={birthYearDisabled ? NO_BIRTH_YEAR_NOTE : null}
              tier={tier}
              mode={mode}
              statusNotices={statusNotices}
              jargon={jargonPanel}
              coach={coach}
              onModeChange={handleModeChange}
              onOpenDrawStudio={openDrawStudio}
              onCityDeltaChange={setCityDelta}
              soundOn={soundOn}
              hudRevealed={hudRevealed}
            />
          ) : (
            <PendingView failed={asteroidsFailed} onRetry={loadAsteroids} />
          )}
        </main>
      </div>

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
    </div>
  );
}

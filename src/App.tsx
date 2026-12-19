import { useCallback, useEffect, useMemo, useState } from 'react';
import { CircleDot, PencilLine, Sparkles } from 'lucide-react';
import type { ExplainTier, ScienceDataset } from '../shared/types';
import { ChartCanvas } from './components/chart/ChartCanvas';
import { ControlStrip } from './components/ControlStrip';
import { Badge } from './components/ui/primitives';
import {
  buildCityDataset,
  buildEarthSunDataset,
  getSeries,
  loadAsteroidsDataset,
  resolvePins,
  type CuratedId,
  type EarthSeriesId,
} from './datasets/registry';
import { birthYearNote, chartCaption, parseBirthYear, type BirthYearState } from './utils/captions';
import { formatValue } from './utils/chartMath';
import { correlationInfo, summarizeSeries } from './utils/statsEngine';

interface LegendEntry {
  label: string;
  color: string;
  note?: string;
}

function Legend({ entries }: { entries: LegendEntry[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
      {entries.map((entry) => (
        <li key={entry.label} className="flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full"
            style={{ background: entry.color }}
            aria-hidden="true"
          />
          {entry.label}
          {entry.note && <span className="text-muted/70"> · {entry.note}</span>}
        </li>
      ))}
    </ul>
  );
}

function legendFor(dataset: ScienceDataset): LegendEntry[] {
  const active = getSeries(dataset, dataset.activeSeriesId) ?? dataset.series[0];
  const overlay = getSeries(dataset, dataset.overlaySeriesId);
  if (active.meta.kind === 'bubble') {
    return [
      { label: 'Closer than the Moon', color: '#f43f5e', note: 'highlighted' },
      { label: 'Farther than the Moon', color: '#38bdf8', note: 'bubble area = asteroid size' },
    ];
  }
  const entries: LegendEntry[] = [{ label: active.meta.label, color: active.meta.color, note: 'left axis' }];
  if (overlay) entries.push({ label: 'Sunspot cycle', color: overlay.meta.color, note: 'right axis' });
  return entries;
}

/** Chart mode control. "Draw It First" is the primary call to action; it is wired up in Batch 2. */
function ModeSwitch() {
  return (
    <div
      role="group"
      aria-label="Chart mode"
      className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-line bg-canvas p-1"
    >
      <span aria-current="true" className="rounded-lg bg-raised px-3 py-1.5 text-sm font-semibold text-ink">
        Explore
      </span>
      <button
        type="button"
        disabled
        aria-disabled="true"
        title="Draw It First is wired up in Batch 2"
        className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg border border-accent/60 bg-accent/10 px-3 py-1.5 text-sm font-semibold text-accent"
      >
        <PencilLine size={14} aria-hidden="true" />
        Draw It First
      </button>
    </div>
  );
}

/** Structural placeholder for the intelligence panel that arrives in Batch 2. */
function PanelPlaceholder({ slots }: { slots: string[] }) {
  return (
    <aside
      aria-label="Intelligence panel"
      className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Intelligence panel</h2>
        <Badge tone="accent">Batch 2</Badge>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {['Change since birth year', 'Rate per decade', 'Peak year', 'Trend confidence'].map((label) => (
          <div key={label} className="rounded-xl border border-dashed border-line px-3 py-3">
            <p className="text-[11px] leading-4 text-muted">{label}</p>
            <p className="mt-1 text-lg font-semibold text-muted/40">—</p>
          </div>
        ))}
      </div>
      {slots.map((slot) => (
        <div key={slot} className="rounded-xl border border-dashed border-line p-3 text-xs text-muted">
          {slot}
        </div>
      ))}
    </aside>
  );
}

interface ChartCardProps {
  dataset: ScienceDataset;
  birthYear: BirthYearState;
  tier: ExplainTier;
}

function ChartCard({ dataset, birthYear, tier }: ChartCardProps) {
  const active = getSeries(dataset, dataset.activeSeriesId) ?? dataset.series[0];

  // A per-event distance is not a trend, so asteroids are summarised through their per-year count.
  const perYear = getSeries(dataset, 'approachesPerYear');
  const summarised = active.meta.kind === 'bubble' && perYear ? perYear : active;

  const stats = useMemo(
    () =>
      summarizeSeries(summarised.points, {
        seriesId: summarised.meta.id,
        unit: summarised.meta.unit,
        birthYear: birthYear.year,
        correlations:
          dataset.kind === 'earth-sun'
            ? dataset.series
                .filter((series) => series.meta.id !== active.meta.id)
                .map((series) => correlationInfo(active.points, series.meta.id, series.meta.label, series.points))
            : [],
      }),
    [summarised, dataset.kind, dataset.series, active.meta.id, active.points, birthYear.year],
  );

  const caption = chartCaption({
    stats,
    seriesLabel: summarised.meta.id === 'approachesPerYear' ? 'Number of close approaches' : summarised.meta.label,
    place: dataset.place?.name,
    tier,
  });

  const hasPins =
    resolvePins(dataset).filter(
      (entry) => entry.pin.seriesId === dataset.activeSeriesId || entry.pin.seriesId === dataset.overlaySeriesId,
    ).length > 0;

  const notice = birthYear.error
    ? { tone: 'error' as const, text: birthYear.error }
    : birthYear.year !== null
      ? (() => {
          const text = birthYearNote(
            birthYear.year,
            dataset.startYear,
            dataset.endYear,
            active.meta.label,
            active.points.some((point) => Math.round(point.x) === birthYear.year),
          );
          return text ? { tone: 'note' as const, text } : null;
        })()
      : null;

  return (
    <>
      <div className="min-h-5">
        {notice && (
          <p
            id="birth-year-note"
            role="status"
            className={notice.tone === 'error' ? 'text-xs text-coral' : 'text-xs text-muted'}
          >
            {notice.tone === 'error' ? notice.text : `Note: ${notice.text}`}
          </p>
        )}
      </div>

      <section aria-labelledby="chart-title" className="min-w-0 rounded-2xl border border-line bg-surface p-3 lg:p-4">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-72">
            <h2 id="chart-title" className="truncate text-base font-semibold text-ink">
              {dataset.title}
            </h2>
            <p className="mt-0.5 text-xs leading-5 text-muted">{dataset.subtitle}</p>
          </div>
          <ModeSwitch />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <Legend entries={legendFor(dataset)} />
          <p className="flex min-w-0 items-start gap-1.5 text-sm leading-6 text-ink">
            <Sparkles size={16} className="mt-1 shrink-0 text-accent" aria-hidden="true" />
            <span>{caption}</span>
          </p>
        </div>

        <div className="mt-2 h-[clamp(300px,52vh,480px)]">
          <ChartCanvas dataset={dataset} birthYear={birthYear.year} />
        </div>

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
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-accent transition-colors hover:text-accent-deep"
                >
                  {source.label}
                </a>
              </span>
            ))}
          </p>
        </div>

        {/* Keeps the peak value available to assistive tech until the KPI tiles arrive. */}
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

export function App() {
  const [datasetId, setDatasetId] = useState<CuratedId>('city');
  const [earthSeries, setEarthSeries] = useState<EarthSeriesId>('temp');
  const [overlay, setOverlay] = useState(true);
  const [birthYear, setBirthYear] = useState(() => parseBirthYear('2009'));
  const [tier, setTier] = useState<ExplainTier>('student');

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

  const dataset = useMemo(() => {
    if (datasetId === 'city') return buildCityDataset();
    if (datasetId === 'earth-sun') return buildEarthSunDataset({ active: earthSeries, overlay });
    return asteroids;
  }, [datasetId, earthSeries, overlay, asteroids]);

  return (
    <main className="mx-auto flex min-h-screen max-w-[1600px] flex-col gap-3 p-3 lg:p-5">
      <ControlStrip
        datasetId={datasetId}
        onDatasetId={setDatasetId}
        cityName={dataset?.place?.name ?? 'Mumbai'}
        earthSeries={earthSeries}
        onEarthSeries={setEarthSeries}
        overlay={overlay}
        onOverlay={setOverlay}
        birthYear={birthYear}
        onBirthYear={(raw) => setBirthYear(parseBirthYear(raw))}
        tier={tier}
        onTier={setTier}
      />

      <div className="grid flex-1 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-3">
          {dataset ? (
            <ChartCard dataset={dataset} birthYear={birthYear} tier={tier} />
          ) : (
            <PendingCard failed={asteroidsFailed} onRetry={loadAsteroids} />
          )}
        </div>

        <PanelPlaceholder
          slots={['AI plain-words explainer', 'Ask this chart', 'Correlation vs. causation', 'Sources and jargon']}
        />
      </div>
    </main>
  );
}

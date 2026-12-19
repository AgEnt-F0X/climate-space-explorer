import { useEffect, useMemo, useState } from 'react';
import type {
  CorrelationInfo,
  ExplainKind,
  ExplainRequest,
  ExplainTier,
  JargonLabel,
  ScienceDataset,
  SketchResult,
  StatsSummary,
} from '../../shared/types';
import { buildExplainerPayload } from '../../shared/explainPayload';
import { getSeries, type ResolvedPin } from '../datasets/registry';
import { useExplainer, type ExplainerSource, type ExplainerStatus } from '../hooks/useExplainer';
import { buildFallbackExplainer } from '../api/fallbackExplainer';
import { fetchExplanation, getCachedExplanation } from '../api/explainClient';
import { AiExplainer } from './panel/AiExplainer';
import { AskThisChart } from './panel/AskThisChart';
import { CorrelationCard } from './panel/CorrelationCard';
import { JargonCard } from './panel/JargonCard';
import { KpiTiles } from './panel/KpiTiles';
import { SourceDrawer } from './panel/SourceDrawer';

interface Props {
  visibleDataset: ScienceDataset;
  stats: StatsSummary;
  visiblePins: ResolvedPin[];
  tier: ExplainTier;
  birthYear: number | null;
  masked: boolean;
  sketchResult: SketchResult | null;
  /** Column translations for an uploaded CSV; omitted for curated datasets. */
  jargon: {
    /** Headers in file order, each with its current label. */
    entries: { header: string; label: JargonLabel }[];
    status: ExplainerStatus;
    source: ExplainerSource;
  } | null;
}

function starterChipsFor(dataset: ScienceDataset, masked: boolean): readonly [string, string] {
  if (dataset.kind === 'csv') {
    return masked ? ['What is the overall trend?', 'Which point stands out?'] : ['What is the overall trend?', 'Which point stands out most?'];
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
    return masked
      ? ['Why did 1991 dip?', 'Is this natural variation?']
      : ['Why did 1991 dip?', 'Is this natural variation?'];
  }
  return ['Why did close approaches spike?', 'Are asteroids hitting more often?'];
}

export function IntelligencePanel({
  visibleDataset,
  stats,
  visiblePins,
  tier,
  birthYear,
  masked,
  sketchResult,
  jargon,
}: Props) {
  const activeSeries = getSeries(visibleDataset, visibleDataset.activeSeriesId) ?? visibleDataset.series[0];
  const phase = masked ? 'draw-hidden' : sketchResult ? 'draw-revealed' : 'explore';
  const windowEnd = visibleDataset.endYear;

  const explainPayload = useMemo<ExplainRequest>(
    () =>
      buildExplainerPayload({
        kind: 'explain',
        tier,
        dataset: visibleDataset,
        series: activeSeries,
        stats,
        phase,
        windowStart: visibleDataset.startYear,
        windowEnd,
        pins: visiblePins.map((entry) => ({ x: entry.pin.x, title: entry.pin.title })),
        sketch: sketchResult,
      }),
    [tier, visibleDataset, activeSeries, stats, phase, windowEnd, visiblePins, sketchResult],
  );

  const explainer = useExplainer(explainPayload);

  // Interactive "Ask this chart" state
  const [qaPayload, setQaPayload] = useState<ExplainRequest | null>(null);
  const [qaAnswer, setQaAnswer] = useState<string | null>(null);
  const [qaStatus, setQaStatus] = useState<'enhancing' | 'ready'>('ready');
  const [qaSource, setQaSource] = useState<'ai' | 'fallback'>('fallback');

  const contextResetKey = `${visibleDataset.id}|${visibleDataset.activeSeriesId}|${tier}|${phase}|${windowEnd}`;
  useEffect(() => {
    setQaPayload(null);
    setQaAnswer(null);
    setQaStatus('ready');
  }, [contextResetKey]);

  useEffect(() => {
    if (!qaPayload) return;
    const fallback = buildFallbackExplainer(qaPayload);
    setQaAnswer(fallback.answer ?? fallback.headline);

    const cached = getCachedExplanation(qaPayload);
    if (cached) {
      setQaAnswer(cached.response.answer ?? cached.response.headline);
      setQaSource(cached.source);
      setQaStatus('ready');
      return;
    }

    setQaSource('fallback');
    setQaStatus('enhancing');
    const controller = new AbortController();
    fetchExplanation(qaPayload, controller.signal).then(
      ({ response, source }) => {
        if (!controller.signal.aborted) {
          setQaAnswer(response.answer ?? response.headline);
          setQaSource(source);
          setQaStatus('ready');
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
      series: activeSeries,
      stats,
      phase,
      windowStart: visibleDataset.startYear,
      windowEnd,
      pins: visiblePins.map((entry) => ({ x: entry.pin.x, title: entry.pin.title })),
      sketch: sketchResult,
      question,
    });
    setQaPayload(payload);
  };

  // Code-computed Earth × Sun correlations (on the visible window so spoiler masking holds)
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

  return (
    <aside
      aria-label="Intelligence panel"
      className="glass-panel flex flex-col gap-3 rounded-2xl p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)] shadow-[0_0_8px_var(--accent-primary)]"
            aria-hidden="true"
          />
          <h2 className="telemetry-eyebrow">Intelligence Dock</h2>
        </div>
        <span className="truncate font-mono text-[10px] tracking-wider tabular-nums text-muted">
          {visibleDataset.xUnit === 'index' ? `ROWS ${visibleDataset.startYear}–${windowEnd}` : `${visibleDataset.startYear}–${windowEnd}`}
        </span>
      </div>

      <KpiTiles stats={stats} birthYear={birthYear} masked={masked} xUnit={visibleDataset.xUnit} />

      {jargon && <JargonCard entries={jargon.entries} status={jargon.status} source={jargon.source} />}

      <AiExplainer
        tier={tier}
        data={explainer.data}
        status={explainer.status}
        source={explainer.source}
        masked={masked}
        windowEnd={windowEnd}
      />

      <AskThisChart
        chips={starterChipsFor(visibleDataset, masked)}
        answer={qaAnswer}
        status={qaStatus}
        source={qaSource}
        masked={masked}
        windowEnd={windowEnd}
        onAsk={handleAsk}
      />

      {visibleDataset.kind === 'earth-sun' && (
        <CorrelationCard
          tempVsSunspots={earthCorrelations.tempVsSunspots}
          tempVsCo2={earthCorrelations.tempVsCo2}
          masked={masked}
          windowEnd={windowEnd}
        />
      )}

      <SourceDrawer sources={visibleDataset.sources} glossaryKeys={visibleDataset.glossaryKeys} />
    </aside>
  );
}

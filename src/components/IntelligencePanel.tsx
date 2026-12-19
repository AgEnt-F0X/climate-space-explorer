import { useEffect } from 'react';
import { X } from 'lucide-react';
import type {
  CorrelationInfo,
  ExplainResponse,
  ExplainTier,
  JargonLabel,
  ScienceDataset,
  StatsSummary,
} from '../../shared/types';
import type { ExplainerSource, ExplainerStatus } from '../hooks/useExplainer';
import { AiExplainer } from './panel/AiExplainer';
import { AskThisChart } from './panel/AskThisChart';
import { CorrelationCard } from './panel/CorrelationCard';
import { JargonCard } from './panel/JargonCard';
import { KpiTiles } from './panel/KpiTiles';
import { SourceDrawer } from './panel/SourceDrawer';

export type DrawerTab = 'brief' | 'ask' | 'sources';

export interface QaHistoryItem {
  question: string;
  answer: string;
  source: ExplainerSource;
}

interface Props {
  open: boolean;
  tab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  onClose: () => void;
  visibleDataset: ScienceDataset;
  stats: StatsSummary;
  tier: ExplainTier;
  birthYear: number | null;
  masked: boolean;
  explainer: {
    data: ExplainResponse | null;
    status: ExplainerStatus;
    source: ExplainerSource;
  };
  chips: readonly [string, string];
  qaAnswer: string | null;
  qaStatus: ExplainerStatus;
  qaSource: ExplainerSource;
  qaHistory: QaHistoryItem[];
  onAsk: (question: string) => void;
  earthCorrelations: {
    tempVsSunspots: CorrelationInfo | null;
    tempVsCo2: CorrelationInfo | null;
  };
  jargon: {
    entries: { header: string; label: JargonLabel }[];
    status: ExplainerStatus;
    source: ExplainerSource;
  } | null;
}

const TABS: readonly { id: DrawerTab; label: string }[] = [
  { id: 'brief', label: 'Brief' },
  { id: 'ask', label: 'Ask' },
  { id: 'sources', label: 'Sources' },
];

/**
 * State 3: Tabbed Slide-Over Mission Dossier (INTEL DRAWER).
 * Keeps the Observatory uncluttered while preserving 100% of grounded AI, stats, Q&A, and sources.
 */
export function IntelligencePanel({
  open,
  tab,
  onTabChange,
  onClose,
  visibleDataset,
  stats,
  tier,
  birthYear,
  masked,
  explainer,
  chips,
  qaAnswer,
  qaStatus,
  qaSource,
  qaHistory,
  onAsk,
  earthCorrelations,
  jargon,
}: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const windowEnd = visibleDataset.endYear;

  return (
    <div className="pointer-events-auto fixed inset-0 z-30 flex justify-end">
      {/* Subtle backdrop */}
      <div
        className="absolute inset-0 bg-black/55"
        aria-hidden="true"
        onClick={onClose}
      />

      {/* Slide-over Mission Dossier */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Intel Dossier"
        className="hud-glass hud-chamfer relative flex h-full w-full flex-col border-y-0 border-r-0 shadow-[-24px_0_60px_rgba(0,0,0,0.85)] sm:w-[420px]"
      >
        {/* Drawer header */}
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
          <div>
            <p className="telemetry-eyebrow text-accent">[SOF-3 · INTEL DOSSIER]</p>
            <h2 className="font-display mt-0.5 text-base font-bold text-ink">
              {visibleDataset.title}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close intel dossier"
            onClick={onClose}
            className="border border-white/15 p-1.5 text-muted transition-colors hover:border-white/35 hover:text-ink"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        {/* 3 clean tabs */}
        <div role="tablist" aria-label="Dossier sections" className="grid grid-cols-3 border-b border-white/10 bg-black/50">
          {TABS.map((item) => {
            const active = item.id === tab;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTabChange(item.id)}
                className={`border-b-2 py-2.5 font-mono text-[11px] tracking-[0.16em] uppercase transition-colors ${
                  active
                    ? 'border-accent bg-white/5 font-semibold text-ink'
                    : 'border-transparent text-muted hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Tab body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {tab === 'brief' && (
            <>
              <KpiTiles stats={stats} birthYear={birthYear} masked={masked} xUnit={visibleDataset.xUnit} />
              <AiExplainer
                tier={tier}
                data={explainer.data}
                status={explainer.status}
                source={explainer.source}
                masked={masked}
                windowEnd={windowEnd}
              />
              {visibleDataset.kind === 'earth-sun' && (
                <CorrelationCard
                  tempVsSunspots={earthCorrelations.tempVsSunspots}
                  tempVsCo2={earthCorrelations.tempVsCo2}
                  masked={masked}
                  windowEnd={windowEnd}
                />
              )}
            </>
          )}

          {tab === 'ask' && (
            <>
              <AskThisChart
                chips={chips}
                answer={qaAnswer}
                status={qaStatus}
                source={qaSource}
                masked={masked}
                windowEnd={windowEnd}
                onAsk={onAsk}
              />
              {qaHistory.length > 1 && (
                <div className="space-y-2 border-t border-white/10 pt-3">
                  <p className="telemetry-eyebrow">Recent queries</p>
                  {qaHistory
                    .slice(0, -1)
                    .reverse()
                    .map((entry, idx) => (
                      <div key={idx} className="border border-white/10 bg-black/60 p-2.5 text-xs">
                        <p className="font-mono text-[10px] text-accent">Q: {entry.question}</p>
                        <p className="mt-1 leading-5 text-muted">{entry.answer}</p>
                      </div>
                    ))}
                </div>
              )}
            </>
          )}

          {tab === 'sources' && (
            <>
              {jargon && (
                <JargonCard entries={jargon.entries} status={jargon.status} source={jargon.source} />
              )}
              <SourceDrawer
                sources={visibleDataset.sources}
                glossaryKeys={visibleDataset.glossaryKeys}
                defaultOpen
              />
            </>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-white/10 bg-black/70 px-4 py-2 font-mono text-[9px] tracking-[0.14em] text-muted/75 uppercase">
          {visibleDataset.xUnit === 'index'
            ? `Rows ${visibleDataset.startYear}–${windowEnd} · Local math verified`
            : `${visibleDataset.startYear}–${windowEnd} · Local math verified`}
        </div>
      </aside>
    </div>
  );
}

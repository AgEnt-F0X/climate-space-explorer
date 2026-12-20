import { useEffect, useRef } from 'react';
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
import { AnatomyDiagram } from './panel/AnatomyDiagram';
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
 * Slide-over Observatory Dossier with interactive AnatomyDiagram explainer.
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
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const focusableSelector =
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const getFocusable = () =>
      Array.from(dialog?.querySelectorAll<HTMLElement>(focusableSelector) ?? []).filter(
        (element) => element.getClientRects().length > 0,
      );
    const focusable = getFocusable();
    (focusable[0] ?? dialog)?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;

      const currentFocusable = getFocusable();
      if (currentFocusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = currentFocusable[0];
      const last = currentFocusable[currentFocusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === dialog || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open]);

  if (!open) return null;

  const windowEnd = visibleDataset.endYear;

  return (
    <div className="pointer-events-auto fixed inset-0 z-30 flex justify-end">
      <div
        className="absolute inset-0 bg-black/65"
        aria-hidden="true"
        onClick={onClose}
      />

      <aside
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Dataset dossier"
        tabIndex={-1}
        className="obs-panel relative flex h-full w-full flex-col rounded-none border-y-0 border-r-0 sm:w-[440px] sm:rounded-l-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-4 py-3.5">
          <div>
            <p className="caption-label text-subtle">Observatory dossier</p>
            <h2 className="mt-0.5 text-base font-semibold tracking-tight text-ink">
              {visibleDataset.title}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close dossier"
            onClick={onClose}
            className="rounded-lg border border-line bg-white/[0.03] p-1.5 text-muted transition-colors hover:border-line-strong hover:text-ink"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        {/* Clean 3-tab bar */}
        <div role="tablist" aria-label="Dossier sections" className="grid grid-cols-3 gap-1 border-b border-line bg-white/[0.02] p-1.5">
          {TABS.map((item) => {
            const active = item.id === tab;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTabChange(item.id)}
                className={`rounded-full py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#fafafa] text-[#090a0d]'
                    : 'text-muted hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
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
              <AnatomyDiagram kind={visibleDataset.kind} />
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
                <div className="space-y-2 border-t border-line pt-3">
                  <p className="caption-label">Recent questions</p>
                  {qaHistory
                    .slice(0, -1)
                    .reverse()
                    .map((entry, idx) => (
                      <div key={idx} className="rounded-[10px] border border-line bg-white/[0.03] p-3 text-xs">
                        <p className="font-mono text-[11px] font-medium text-ink">{entry.question}</p>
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
        <div className="border-t border-line bg-white/[0.02] px-4 py-2.5 font-mono text-[11px] text-subtle">
          {visibleDataset.xUnit === 'index'
            ? `Rows ${visibleDataset.startYear}–${windowEnd} · Verified locally`
            : `${visibleDataset.startYear}–${windowEnd} · Verified locally`}
        </div>
      </aside>
    </div>
  );
}

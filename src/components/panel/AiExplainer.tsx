import { Sparkles } from 'lucide-react';
import type { ExplainResponse, ExplainTier } from '../../../shared/types';
import { Badge } from '../ui/primitives';
import type { ExplainerSource, ExplainerStatus } from '../../hooks/useExplainer';

interface Props {
  tier: ExplainTier;
  data: ExplainResponse | null;
  status: ExplainerStatus;
  source: ExplainerSource;
  masked: boolean;
  windowEnd: number;
}

const TIER_LABEL: Record<ExplainTier, string> = {
  explorer: 'Explorer',
  student: 'Student',
  scientist: 'Scientist',
};

export function AiExplainer({ tier, data, status, source, masked, windowEnd }: Props) {
  return (
    <section aria-label="AI explainer" className="rounded-xl border border-line bg-canvas/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <Sparkles size={13} className="text-accent" aria-hidden="true" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
            {TIER_LABEL[tier]} brief
          </h3>
          {masked && <span className="text-[10px] text-accent">· ≤ {windowEnd}</span>}
        </div>

        {status === 'enhancing' ? (
          <Badge tone="accent" className="animate-pulse">
            AI enhancing…
          </Badge>
        ) : source === 'ai' ? (
          <Badge tone="ok">AI · Gemini</Badge>
        ) : (
          <Badge tone="neutral">Offline template</Badge>
        )}
      </div>

      {data && (
        <div className="mt-2 space-y-2">
          <p className="text-sm font-semibold leading-5 text-ink">{data.headline}</p>
          <ul className="space-y-1.5 text-xs leading-5 text-muted">
            {data.bullets.map((bullet, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent/80" aria-hidden="true" />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
          <p className="border-t border-line/70 pt-2 text-[11px] leading-4 text-muted/90">
            {data.takeaway}
          </p>
        </div>
      )}
    </section>
  );
}

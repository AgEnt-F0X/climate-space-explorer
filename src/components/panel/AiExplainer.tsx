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
    <section aria-label="AI explainer" className="rounded-2xl border border-line bg-[#101b2e]/90 p-4">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <Sparkles size={13} className="text-accent" aria-hidden="true" />
          <h3 className="caption-label">{TIER_LABEL[tier]} brief</h3>
          {masked && <span className="font-mono text-[11px] text-accent">· ≤ {windowEnd}</span>}
        </div>

        {status === 'enhancing' ? (
          <Badge tone="accent" className="animate-pulse">Enhancing…</Badge>
        ) : source === 'ai' ? (
          <Badge tone="ok">AI · Gemini</Badge>
        ) : (
          <Badge tone="solar">Offline template</Badge>
        )}
      </div>

      {data && (
        <div className="mt-3 space-y-2.5">
          <p className="text-[15px] font-semibold leading-snug text-ink">{data.headline}</p>
          <ul className="space-y-2 text-xs leading-5">
            {data.bullets.map((bullet, idx) => (
              <li key={idx} className="border-l-2 border-accent/55 pl-3 text-ink/90">
                {bullet}
              </li>
            ))}
          </ul>
          <p className="border-t border-line pt-2.5 text-xs leading-5 text-muted">{data.takeaway}</p>
        </div>
      )}
    </section>
  );
}

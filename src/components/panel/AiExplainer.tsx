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
    <section
      aria-label="AI explainer"
      className="rounded-xl border border-line bg-[#060b16]/85 p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <Sparkles size={13} className="text-[var(--accent-primary)]" aria-hidden="true" />
          <h3 className="telemetry-eyebrow">{TIER_LABEL[tier]} brief</h3>
          {masked && (
            <span className="font-mono text-[10px] text-[var(--accent-primary)]">· ≤ {windowEnd}</span>
          )}
        </div>

        {status === 'enhancing' ? (
          <Badge tone="accent" className="animate-pulse">
            ◌ AI enhancing…
          </Badge>
        ) : source === 'ai' ? (
          <Badge tone="ok">● AI · Gemini</Badge>
        ) : (
          <Badge tone="solar">○ Offline template</Badge>
        )}
      </div>

      {data && (
        <div className="mt-2.5 space-y-2.5">
          <p className="font-display text-[15px] font-semibold leading-snug text-ink">{data.headline}</p>
          <ul className="space-y-2 text-xs leading-5 text-muted">
            {data.bullets.map((bullet, idx) => (
              <li
                key={idx}
                className="border-l-2 border-[var(--accent-primary)]/45 pl-2.5 text-ink/85"
              >
                {bullet}
              </li>
            ))}
          </ul>
          <p className="border-t border-line/70 pt-2 text-[11px] leading-4 text-muted">{data.takeaway}</p>
          <p className="font-mono text-[9px] tracking-wider text-muted/65 uppercase">
            Every figure verified by local math before AI synthesis
          </p>
        </div>
      )}
    </section>
  );
}

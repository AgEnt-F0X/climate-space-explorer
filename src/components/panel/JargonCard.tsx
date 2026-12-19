import type { JargonLabel } from '../../../shared/types';
import type { ExplainerSource, ExplainerStatus } from '../../hooks/useExplainer';

interface Props {
  /** Original header → translation, in file order. */
  entries: { header: string; label: JargonLabel }[];
  status: ExplainerStatus;
  source: ExplainerSource;
}

const MAX_VISIBLE = 8;

/** "What do these columns mean?" — original header → plain-English label for an uploaded file. */
export function JargonCard({ entries, status, source }: Props) {
  if (entries.length === 0) return null;
  const enhancing = status === 'enhancing';

  return (
    <section aria-label="Column translations" className="rounded-xl border border-line bg-[#060b16]/85 px-3 py-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="telemetry-eyebrow">Column translator</h3>
        <span className="font-mono text-[10px] text-muted" role="status">
          {enhancing ? 'AI enhancing…' : source === 'ai' ? '● AI · Gemini' : 'Dictionary'}
        </span>
      </div>

      <dl className={`mt-2 flex flex-wrap gap-1.5 ${entries.length > MAX_VISIBLE ? 'max-h-56 overflow-y-auto pr-1' : ''}`}>
        {entries.map(({ header, label }) => (
          <div
            key={header}
            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-[#0b1222] px-2.5 py-1 text-[11px]"
          >
            <dt className="shrink-0 font-mono text-[10px] text-[var(--accent-primary)]">{header}</dt>
            <span className="text-muted/60" aria-hidden="true">→</span>
            <dd className="min-w-0 truncate font-medium text-ink" title={label.label}>
              {label.label}
              {label.unit && <span className="font-normal text-muted"> ({label.unit})</span>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

import type { CorrelationInfo } from '../../../shared/types';

interface Props {
  tempVsSunspots: CorrelationInfo | null;
  tempVsCo2: CorrelationInfo | null;
  masked: boolean;
  windowEnd: number;
}

const fmtR = (r: number | null): string => (r === null ? 'n/a' : r.toFixed(2));
const pctWidth = (r: number | null): string =>
  r === null ? '0%' : `${Math.max(4, Math.min(100, Math.round(Math.abs(r) * 100)))}%`;

function strengthWords(r: number | null): string {
  if (r === null) return 'not enough overlap';
  const abs = Math.abs(r);
  if (abs >= 0.7) return r > 0 ? 'strong positive' : 'strong negative';
  if (abs >= 0.35) return r > 0 ? 'moderate positive' : 'moderate negative';
  return 'weak / no linear link';
}

export function CorrelationCard({ tempVsSunspots, tempVsCo2, masked, windowEnd }: Props) {
  if (!tempVsSunspots && !tempVsCo2) return null;

  const sunR = tempVsSunspots?.rAll ?? null;
  const co2R = tempVsCo2?.rAll ?? null;

  return (
    <section
      aria-label="Correlation vs causation"
      className="rounded-xl border border-line bg-[#060b16]/85 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="telemetry-eyebrow">Correlation vs. causation</h3>
        {masked && (
          <span className="font-mono text-[10px] text-[var(--accent-primary)]">≤ {windowEnd}</span>
        )}
      </div>

      <div className="mt-2.5 space-y-2">
        <div className="rounded-lg border border-solar/25 bg-solar/5 px-2.5 py-2">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-mono text-[11px] text-muted">r(Temp, Sunspots)</p>
            <p className="font-mono text-sm font-semibold text-solar tabular-nums">{fmtR(sunR)}</p>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-raised/90" aria-hidden="true">
            <div
              className="h-full rounded-full bg-solar transition-all duration-500"
              style={{ width: pctWidth(sunR) }}
            />
          </div>
          <p className="mt-1 text-[10px] text-muted/90">{strengthWords(sunR)}</p>
        </div>

        <div className="rounded-lg border border-[var(--accent-primary)]/30 bg-[var(--accent-primary)]/6 px-2.5 py-2">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-mono text-[11px] text-muted">r(Temp, CO₂)</p>
            <p className="font-mono text-sm font-semibold text-[var(--accent-primary)] tabular-nums">
              {fmtR(co2R)}
            </p>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-raised/90" aria-hidden="true">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: pctWidth(co2R), background: 'var(--accent-primary)' }}
            />
          </div>
          <p className="mt-1 text-[10px] text-muted/90">{strengthWords(co2R)}</p>
        </div>
      </div>

      <p className="mt-2 text-[11px] leading-4 text-muted">
        Sunspots swing every ~11 years with little long-term match to global temperature, while CO₂
        climbs steadily alongside warming. Correlation alone does not prove causation, though
        greenhouse physics links rising CO₂ to trapped heat.
      </p>
    </section>
  );
}

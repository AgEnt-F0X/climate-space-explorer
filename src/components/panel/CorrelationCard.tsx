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
  if (r === null) return 'Not enough overlap';
  const abs = Math.abs(r);
  if (abs >= 0.7) return r > 0 ? 'Strong positive' : 'Strong negative';
  if (abs >= 0.35) return r > 0 ? 'Moderate positive' : 'Moderate negative';
  return 'Weak / no linear link';
}

export function CorrelationCard({ tempVsSunspots, tempVsCo2, masked, windowEnd }: Props) {
  if (!tempVsSunspots && !tempVsCo2) return null;

  const sunR = tempVsSunspots?.rAll ?? null;
  const co2R = tempVsCo2?.rAll ?? null;

  return (
    <section aria-label="Correlation vs causation" className="rounded-2xl border border-line bg-raised/85 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="caption-label">Correlation vs. causation</h3>
        {masked && <span className="font-mono text-[11px] text-accent">≤ {windowEnd}</span>}
      </div>

      <div className="mt-3 space-y-2.5">
        <div className="rounded-xl border border-solar/30 bg-solar/10 px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-mono text-xs text-muted">r(Temp, Sunspots)</p>
            <p className="font-mono text-sm font-semibold text-solar tabular-nums">{fmtR(sunR)}</p>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
            <div className="h-full rounded-full bg-solar transition-[width] duration-500" style={{ width: pctWidth(sunR) }} />
          </div>
          <p className="mt-1.5 text-xs text-muted">{strengthWords(sunR)}</p>
        </div>

        <div className="rounded-xl border border-accent/35 bg-accent/10 px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-mono text-xs text-muted">r(Temp, CO₂)</p>
            <p className="font-mono text-sm font-semibold text-accent tabular-nums">{fmtR(co2R)}</p>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
            <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: pctWidth(co2R) }} />
          </div>
          <p className="mt-1.5 text-xs text-muted">{strengthWords(co2R)}</p>
        </div>
      </div>

      <p className="mt-2.5 text-xs leading-5 text-muted">
        Sunspots swing every ~11 years with little long-term match to global temperature, while CO₂
        climbs steadily alongside warming.
      </p>
    </section>
  );
}

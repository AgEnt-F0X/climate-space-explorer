import type { CorrelationInfo } from '../../../shared/types';

interface Props {
  tempVsSunspots: CorrelationInfo | null;
  tempVsCo2: CorrelationInfo | null;
  masked: boolean;
  windowEnd: number;
}

const fmtR = (r: number | null): string => (r === null ? 'n/a' : r.toFixed(2));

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
      className="rounded-xl border border-line bg-canvas/60 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
          Correlation vs. causation
        </h3>
        {masked && <span className="text-[10px] text-accent">through {windowEnd}</span>}
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-solar/30 bg-solar/5 px-2.5 py-2">
          <p className="text-[11px] text-muted">r(Temp, Sunspots)</p>
          <p className="mt-0.5 text-base font-semibold text-solar tabular-nums">{fmtR(sunR)}</p>
          <p className="text-[10px] text-muted/90">{strengthWords(sunR)}</p>
        </div>

        <div className="rounded-lg border border-ok/30 bg-ok/5 px-2.5 py-2">
          <p className="text-[11px] text-muted">r(Temp, CO₂)</p>
          <p className="mt-0.5 text-base font-semibold text-ok tabular-nums">{fmtR(co2R)}</p>
          <p className="text-[10px] text-muted/90">{strengthWords(co2R)}</p>
        </div>
      </div>

      <p className="mt-2 text-[11px] leading-4 text-muted">
        Sunspots swing up and down every ~11 years with little long-term match to global temperature,
        while CO₂ climbs steadily alongside warming. Correlation alone does not prove causation, though
        greenhouse physics links rising CO₂ to trapped heat.
      </p>
    </section>
  );
}

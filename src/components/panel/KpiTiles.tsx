import type { StatsSummary, XUnit } from '../../../shared/types';
import { formatChange, formatValue } from '../../utils/chartMath';

interface Props {
  stats: StatsSummary;
  birthYear: number | null;
  masked: boolean;
  xUnit?: XUnit;
}

function trendLabel(r2: number): string {
  if (r2 >= 0.7) return 'Strong linear trend';
  if (r2 >= 0.35) return 'Moderate linear trend';
  return 'Weak / cyclical';
}

export function KpiTiles({ stats, birthYear, masked, xUnit = 'year' }: Props) {
  const from = Math.round(stats.first.x);
  const to = Math.round(stats.last.x);
  const delta = stats.deltaSinceYear && !('error' in stats.deltaSinceYear) ? stats.deltaSinceYear : null;
  const overallChange = stats.last.y - stats.first.y;
  const overallSpan = Math.max(0, Math.round(stats.last.x - stats.first.x));

  const spanUnit = xUnit === 'index' ? 'rows' : 'yr';
  const rateUnit = xUnit === 'index' ? '/10 rows' : '/dec';
  const rate = stats.regression.slopePerDecade;

  const changeLabel =
    delta && birthYear !== null
      ? `Delta since ${delta.year}`
      : xUnit === 'index'
        ? `Delta (${from}–${to})`
        : `Delta (${from}–${to})`;
  const changeValue = delta
    ? formatChange(delta.change, stats.unit)
    : formatChange(overallChange, stats.unit);
  const changeSub = delta
    ? delta.pct !== null
      ? `${delta.pct >= 0 ? '+' : '−'}${Math.abs(delta.pct).toFixed(0)}% over ${Math.round(delta.span)} ${spanUnit}`
      : `over ${Math.round(delta.span)} ${spanUnit}`
    : `over ${overallSpan} ${spanUnit}`;

  const recentRate = stats.regressionRecent ? stats.regressionRecent.slopePerDecade : null;
  const rateValue = `${formatChange(rate, stats.unit)}${rateUnit}`;
  const rateSub =
    recentRate !== null && stats.regressionRecent
      ? xUnit === 'index'
        ? `Rows ${Math.round(stats.regressionRecent.from)}–${Math.round(stats.regressionRecent.to)}: ${formatChange(recentRate, stats.unit)}${rateUnit}`
        : `Since ${stats.regressionRecent.from}: ${formatChange(recentRate, stats.unit)}${rateUnit}`
      : `OLS over ${stats.n} pts`;

  const peakYear = xUnit === 'index' ? `Row ${Math.round(stats.max.x)}` : String(Math.round(stats.max.x));
  const peakSub = formatValue(stats.max.y, stats.unit);
  const r2Text = stats.regression.rSquared.toFixed(2);

  return (
    <div className="grid grid-cols-2 gap-2" aria-label="Key statistics">
      <div className="border border-white/15 border-t-accent bg-black/70 px-3 py-2.5">
        <p className="telemetry-eyebrow">{changeLabel}</p>
        <p className="mt-1.5 font-mono text-lg font-semibold leading-tight text-accent tabular-nums">
          {changeValue}
        </p>
        <p className="mt-1 text-[11px] text-muted tabular-nums">{changeSub}</p>
      </div>

      <div className="border border-white/15 bg-black/70 px-3 py-2.5">
        <p className="telemetry-eyebrow">{xUnit === 'index' ? 'Rate / 10 rows' : 'Rate / decade'}</p>
        <p className="mt-1.5 font-mono text-lg font-semibold leading-tight text-ink tabular-nums">
          {rateValue}
        </p>
        <p className="mt-1 truncate text-[11px] text-muted tabular-nums" title={rateSub}>
          {rateSub}
        </p>
      </div>

      <div className="border border-white/15 bg-black/70 px-3 py-2.5">
        <p className="telemetry-eyebrow">{xUnit === 'index' ? 'Peak row' : 'Peak year'}</p>
        <p className="mt-1.5 font-mono text-lg font-semibold leading-tight text-ink tabular-nums">
          {peakYear}
        </p>
        <p className="mt-1 font-mono text-[11px] text-muted tabular-nums">{peakSub}</p>
      </div>

      <div className="border border-white/15 bg-black/70 px-3 py-2.5">
        <div className="flex items-center justify-between gap-1">
          <p className="telemetry-eyebrow">Trend signal</p>
          {masked && <span className="font-mono text-[9px] text-accent">≤ {to}</span>}
        </div>
        <p className="mt-1.5 font-mono text-lg font-semibold leading-tight text-ink tabular-nums">
          R² = {r2Text}
        </p>
        <p className="mt-1 text-[11px] text-muted">{trendLabel(stats.regression.rSquared)}</p>
      </div>
    </div>
  );
}

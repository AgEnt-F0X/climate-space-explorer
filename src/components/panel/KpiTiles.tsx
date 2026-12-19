import type { StatsSummary, XUnit } from '../../../shared/types';
import { formatChange, formatValue } from '../../utils/chartMath';

interface Props {
  stats: StatsSummary;
  birthYear: number | null;
  masked: boolean;
  /** `index` (CSV without a time column) labels spans in rows instead of years. */
  xUnit?: XUnit;
}

function trendLabel(r2: number): string {
  if (r2 >= 0.7) return 'Strong linear trend';
  if (r2 >= 0.35) return 'Moderate linear trend';
  return 'Weak / cyclical';
}

/**
 * 4 KPI tiles driven 100% by `statsEngine.ts` on the visible window (respects spoiler masking).
 */
export function KpiTiles({ stats, birthYear, masked, xUnit = 'year' }: Props) {
  const from = Math.round(stats.first.x);
  const to = Math.round(stats.last.x);
  const delta = stats.deltaSinceYear && !('error' in stats.deltaSinceYear) ? stats.deltaSinceYear : null;
  const overallChange = stats.last.y - stats.first.y;
  const overallSpan = Math.max(0, Math.round(stats.last.x - stats.first.x));

  // Uploaded CSVs without a time column are plotted by row: "rows" instead of years, and the
  // per-10-units slope reads "/10 rows" instead of "/dec" (same number, different axis).
  const spanUnit = xUnit === 'index' ? 'rows' : 'yr';
  const rateUnit = xUnit === 'index' ? '/10 rows' : '/dec';
  const rate = stats.regression.slopePerDecade;

  const changeLabel =
    delta && birthYear !== null
      ? `Change since ${delta.year}`
      : xUnit === 'index'
        ? `Change (rows ${from}–${to})`
        : `Change (${from}–${to})`;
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
      <div className="rounded-xl border border-line bg-canvas/70 px-3 py-2.5">
        <p className="text-[11px] leading-4 text-muted">{changeLabel}</p>
        <p className="mt-1 text-base font-semibold leading-tight text-ink tabular-nums">{changeValue}</p>
        <p className="mt-0.5 text-[11px] text-muted/80 tabular-nums">{changeSub}</p>
      </div>

      <div className="rounded-xl border border-line bg-canvas/70 px-3 py-2.5">
        <p className="text-[11px] leading-4 text-muted">{xUnit === 'index' ? 'Rate / 10 rows' : 'Rate / decade'}</p>
        <p className="mt-1 text-base font-semibold leading-tight text-ink tabular-nums">{rateValue}</p>
        <p className="mt-0.5 truncate text-[11px] text-muted/80 tabular-nums" title={rateSub}>
          {rateSub}
        </p>
      </div>

      <div className="rounded-xl border border-line bg-canvas/70 px-3 py-2.5">
        <p className="text-[11px] leading-4 text-muted">{xUnit === 'index' ? 'Peak row' : 'Peak year'}</p>
        <p className="mt-1 text-base font-semibold leading-tight text-ink tabular-nums">{peakYear}</p>
        <p className="mt-0.5 text-[11px] text-muted/80 tabular-nums">{peakSub}</p>
      </div>

      <div className="rounded-xl border border-line bg-canvas/70 px-3 py-2.5">
        <div className="flex items-center justify-between gap-1">
          <p className="text-[11px] leading-4 text-muted">Trend signal</p>
          {masked && (
            <span className="text-[10px] font-medium text-accent">to {to}</span>
          )}
        </div>
        <p className="mt-1 text-base font-semibold leading-tight text-ink tabular-nums">R² = {r2Text}</p>
        <p className="mt-0.5 text-[11px] text-muted/80">{trendLabel(stats.regression.rSquared)}</p>
      </div>
    </div>
  );
}

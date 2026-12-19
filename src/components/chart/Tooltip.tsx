import { useLayoutEffect, useRef } from 'react';

/** HTML tooltip card. Anchored to its data point, flipped and clamped to stay inside the chart. */
export interface TooltipRow {
  label: string;
  value: string;
  highlight?: boolean;
}

interface Props {
  title: string;
  subtitle?: string;
  rows: TooltipRow[];
  /** Anchor in chart pixels. */
  x: number;
  y: number;
  chartWidth: number;
}

export function Tooltip({ title, subtitle, rows, x, y, chartWidth }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const flipX = x > chartWidth * 0.6;
  const flipY = y < 96;

  // Horizontal placement is corrected before paint, once the real width is known, so the card
  // can never stick out of the chart and widen the page (which mattered on phones).
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const width = element.offsetWidth;
    const wanted = flipX ? x - 14 - width : x + 14;
    const left = Math.max(8, Math.min(wanted, chartWidth - width - 8));
    element.style.left = `${left}px`;
  }, [x, chartWidth, flipX]);

  return (
    <div
      ref={ref}
      role="status"
      className="pointer-events-none absolute z-20 w-max max-w-[min(300px,calc(100%-16px))] rounded-xl border border-line-strong bg-[#0b1222]/95 px-3 py-2 text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_14px_34px_rgba(0,0,0,0.6)]"
      style={{ left: x, top: y, transform: `translateY(${flipY ? '12px' : 'calc(-100% + 12px)'})` }}
    >
      <p className="font-mono text-[11px] text-muted">{title}</p>
      {subtitle && <p className="mt-0.5 font-semibold text-ink">{subtitle}</p>}
      <dl className="mt-1 space-y-0.5">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-4">
            <dt className="whitespace-nowrap text-muted">{row.label}</dt>
            <dd className={`text-right font-mono tabular-nums ${row.highlight ? 'font-semibold text-accent' : 'text-ink'}`}>
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

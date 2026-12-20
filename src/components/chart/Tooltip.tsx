import { useLayoutEffect, useRef } from 'react';

/** HTML tooltip card. Anchored to its data point, flipped and clamped to stay inside the chart. */
export interface TooltipRow {
  label: string;
  value: string;
  highlight?: boolean;
  color?: string;
}

interface Props {
  title: string;
  subtitle?: string;
  rows: TooltipRow[];
  /** Anchor in chart pixels. */
  x: number;
  y: number;
  chartWidth: number;
  compact?: boolean;
}

export function Tooltip({ title, subtitle, rows, x, y, chartWidth, compact = false }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const flipX = x > chartWidth * 0.6;
  const flipY = compact ? false : y < 96;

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
      className="pointer-events-none absolute z-40 w-max max-w-[min(300px,calc(100%-16px))] rounded-xl border border-white/12 bg-[#14171f]/96 px-3.5 py-2.5 text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_16px_36px_rgba(0,0,0,0.65)]"
      style={{ left: x, top: y, transform: `translateY(${flipY ? '12px' : 'calc(-100% + 12px)'})` }}
    >
      <div className="mb-1.5 border-b border-white/8 pb-1.5">
        <p className="font-mono text-[11px] font-medium text-[#a3a8b8] tabular-nums">{title}</p>
        {subtitle && <p className="mt-0.5 font-semibold text-[#f2f3f5]">{subtitle}</p>}
      </div>
      <dl className="space-y-1">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-4">
            <dt className="flex items-center gap-1.5 whitespace-nowrap text-[#a3a8b8]">
              {row.color && (
                <span
                  aria-hidden="true"
                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: row.color }}
                />
              )}
              {row.label}
            </dt>
            <dd className={`text-right font-mono tabular-nums ${row.highlight ? 'font-semibold text-accent' : 'text-[#f2f3f5]'}`}>
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

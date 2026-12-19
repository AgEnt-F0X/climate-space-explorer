import { memo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, X } from 'lucide-react';
import type { ResolvedPin } from '../../datasets/registry';
import type { Scales } from '../../utils/chartMath';

interface Props {
  pins: ResolvedPin[];
  scales: Scales;
  chartWidth: number;
  chartHeight: number;
  /** Pins on this series are positioned with the right-axis scale. */
  overlaySeriesId?: string;
  /** Element the event card is portaled into (HTML cannot render inside an `<svg>`). */
  portalHost: HTMLElement | null;
}

const CARD_WIDTH = 296;
const CARD_HEIGHT = 168;

/** A pin on the overlay series is plotted against the right axis, not the left one. */
const pinScaleFor = (scales: Scales, overlaySeriesId: string | undefined, seriesId?: string) =>
  overlaySeriesId && seriesId === overlaySeriesId && scales.yRight ? scales.yRight : scales.yLeft;

/** Pin markers. Memoized so opening one card never redraws the others. */
const PinMarks = memo(function PinMarks({
  pins,
  scales,
  overlaySeriesId,
  openId,
  onToggle,
}: {
  pins: ResolvedPin[];
  scales: Scales;
  overlaySeriesId?: string;
  openId: string | null;
  onToggle: (id: string | null) => void;
}) {
  const { plot, x } = scales;
  return (
    <g>
      {pins.map(({ pin, y }) => {
        const cx = x(pin.x);
        const cy = Math.max(pinScaleFor(scales, overlaySeriesId, pin.seriesId)(y), plot.y + 34);
        const open = pin.id === openId;
        return (
          <g
            key={pin.id}
            data-pin={pin.id}
            transform={`translate(${cx} ${cy})`}
            className="cursor-pointer"
            role="button"
            tabIndex={0}
            aria-label={`${pin.title}. Open event card`}
            onClick={(event) => {
              event.stopPropagation();
              onToggle(open ? null : pin.id);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onToggle(open ? null : pin.id);
              }
            }}
          >
            {/* generous invisible hit area */}
            <circle cx={0} cy={-20} r={16} fill="transparent" />
            {/* dark casing keeps the pin readable over any data colour */}
            <line x1={0} y1={-4} x2={0} y2={-15} stroke="#060b14" strokeWidth={4} />
            <line x1={0} y1={-4} x2={0} y2={-15} stroke="#f43f5e" strokeWidth={1.5} />
            <circle cx={0} cy={-22} r={open ? 11.5 : 10.5} fill="#060b14" fillOpacity={0.92} />
            <circle
              cx={0}
              cy={-22}
              r={open ? 8.5 : 7}
              fill={open ? '#f43f5e' : '#0d1626'}
              stroke="#f43f5e"
              strokeWidth={2}
            />
            <circle cx={0} cy={-22} r={2.2} fill={open ? '#0d1626' : '#f43f5e'} />
          </g>
        );
      })}
    </g>
  );
});

/** Clickable anomaly pins plus the two-line event card they open. Owns its own open/closed state. */
export function PinLayer({ pins, scales, chartWidth, chartHeight, overlaySeriesId, portalHost }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const open = pins.find((entry) => entry.pin.id === openId) ?? null;
  useEffect(() => {
    if (!openId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenId(null);
    };
    const onPointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest('[data-pin]') || cardRef.current?.contains(target as Node)) return;
      setOpenId(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [openId]);

  let left = 8;
  let top = 8;
  if (open) {
    const cx = scales.x(open.pin.x);
    const cy = pinScaleFor(scales, overlaySeriesId, open.pin.seriesId)(open.y);
    left = Math.min(Math.max(cx + 14, 8), Math.max(8, chartWidth - CARD_WIDTH - 8));
    top = Math.min(Math.max(cy + 10, 8), Math.max(8, chartHeight - CARD_HEIGHT - 8));
  }

  const card =
    open && portalHost
      ? createPortal(
          <div
            ref={cardRef}
            role="dialog"
            aria-label={open.pin.title}
            className="absolute z-30 rounded-xl border border-coral/45 bg-[#0b1222]/95 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_18px_44px_rgba(0,0,0,0.65)]"
            style={{ left, top, width: CARD_WIDTH }}
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-semibold leading-5 text-ink">{open.pin.title}</h3>
              <button
                type="button"
                aria-label="Close event card"
                onClick={() => setOpenId(null)}
                className="-mr-1 -mt-1 shrink-0 rounded-md p-0.5 text-muted transition-colors hover:bg-raised hover:text-ink"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1.5 text-xs leading-5 text-muted">{open.pin.summary}</p>
            {open.pin.sourceUrl ? (
              <a
                href={open.pin.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent transition-colors hover:text-accent-deep"
              >
                Source: {open.pin.sourceLabel}
                <ExternalLink size={12} aria-hidden="true" />
              </a>
            ) : (
              // Automatically detected pins have no external source to link to.
              <p className="mt-2 text-xs font-medium text-muted">{open.pin.sourceLabel}</p>
            )}
          </div>,
          portalHost,
        )
      : null;

  return (
    <>
      <PinMarks pins={pins} scales={scales} overlaySeriesId={overlaySeriesId} openId={openId} onToggle={setOpenId} />
      {card}
    </>
  );
}

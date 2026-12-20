import { useEffect, useRef } from 'react';

export const INTRO_KEY = 'sc5_intro_seen';

export function shouldPlayIntro(): boolean {
  try {
    if (sessionStorage.getItem(INTRO_KEY) === '1') return false;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  } catch {
    return false;
  }
  return true;
}

export function markIntroSeen(): void {
  try {
    sessionStorage.setItem(INTRO_KEY, '1');
  } catch {
    /* ignore */
  }
}

interface Props {
  active: boolean;
  progressListenerRef: React.MutableRefObject<((p: number) => void) | null>;
  onSkip: () => void;
}

/**
 * Clean 4-Act Land-to-Space Launch telemetry overlay.
 * Zero React setState inside rAF: all per-frame updates mutate DOM refs directly.
 */
export function OrbitalIntro({ active, progressListenerRef, onSkip }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const altRef = useRef<HTMLSpanElement>(null);
  const velRef = useRef<HTMLSpanElement>(null);
  const phaseRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active) {
      progressListenerRef.current = null;
      return;
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSkip();
    };
    window.addEventListener('keydown', onKey);

    const updateDom = (p: number) => {
      const c = Math.max(0, Math.min(1, p));

      // Piecewise altitude curve: 0 km -> 2 km (0.24) -> 85 km (0.50) -> 260 km (0.74) -> 420 km (1.0)
      let altKm = 0;
      if (c < 0.24) altKm = (c / 0.24) * 2;
      else if (c < 0.5) altKm = 2 + ((c - 0.24) / 0.26) * 83;
      else if (c < 0.74) altKm = 85 + ((c - 0.5) / 0.24) * 175;
      else altKm = 260 + ((c - 0.74) / 0.26) * 160;

      // Velocity curve: 0.0 -> 7.8 km/s orbital speed
      const velKms = Math.min(7.8, Math.pow(Math.max(0, (c - 0.06) / 0.88), 1.25) * 7.8);

      if (altRef.current) altRef.current.textContent = `${Math.round(altKm)} km`;
      if (velRef.current) velRef.current.textContent = `${velKms.toFixed(1)} km/s`;

      if (phaseRef.current) {
        phaseRef.current.textContent =
          c < 0.08
            ? 'Launch complex · Pad 39A'
            : c < 0.24
              ? 'Main engine ignition · Liftoff'
              : c < 0.5
                ? 'Ascending through cloud deck'
                : c < 0.56
                  ? 'Crossing Karman line · Entering space'
                  : c < 0.74
                    ? 'Stage separation · Orbital burn'
                    : 'Low Earth orbit established';
      }

      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${c.toFixed(3)})`;
      }

      // Smooth fade-out over 0.84 -> 0.98 into live Observatory UI
      if (hudRef.current) {
        const fade = c < 0.84 ? 1 : Math.max(0, 1 - (c - 0.84) / 0.14);
        hudRef.current.style.opacity = fade.toFixed(3);
      }

      if (rootRef.current) {
        rootRef.current.style.pointerEvents = c >= 0.86 ? 'none' : 'auto';
      }
    };

    progressListenerRef.current = updateDom;
    updateDom(0);

    return () => {
      progressListenerRef.current = null;
      window.removeEventListener('keydown', onKey);
    };
  }, [active, progressListenerRef, onSkip]);

  if (!active) return null;

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 z-50 flex flex-col justify-between p-5 select-none md:p-7"
      role="dialog"
      aria-label="Orbital launch sequence"
    >
      <div
        ref={hudRef}
        className="pointer-events-none flex h-full flex-col justify-between transition-opacity duration-200"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="obs-nav px-4 py-2.5">
            <p className="text-sm font-semibold text-ink">Climate × Space</p>
            <p className="caption-label mt-0.5">
              <span ref={phaseRef}>Launch complex · Pad 39A</span>
            </p>
          </div>

          <div className="obs-nav flex items-center gap-5 px-4 py-2.5 text-right">
            <div>
              <p className="caption-label">Velocity</p>
              <p className="font-mono text-base font-semibold text-ink tabular-nums">
                <span ref={velRef}>0.0 km/s</span>
              </p>
            </div>
            <div className="border-l border-line pl-5">
              <p className="caption-label">Altitude</p>
              <p className="font-mono text-base font-semibold text-accent tabular-nums">
                <span ref={altRef}>0 km</span>
              </p>
            </div>
          </div>
        </div>

        <div className="mx-auto w-full max-w-md">
          <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
            <div
              ref={barRef}
              className="h-full w-full origin-left rounded-full bg-accent"
              style={{ transform: 'scaleX(0)' }}
            />
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onSkip}
        className="obs-btn-ghost pointer-events-auto fixed right-6 bottom-6 z-10 text-xs"
      >
        Skip launch
      </button>
    </div>
  );
}

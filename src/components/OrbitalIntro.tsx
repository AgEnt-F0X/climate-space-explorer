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

export function OrbitalIntro({ active, progressListenerRef, onSkip }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const altRef = useRef<HTMLSpanElement>(null);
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
      const altKm = Math.round(Math.pow(c, 1.7) * 420);
      if (altRef.current) altRef.current.textContent = `${altKm} km`;
      if (phaseRef.current) {
        phaseRef.current.textContent =
          c < 0.28
            ? 'Surface liftoff'
            : c < 0.5
              ? 'Ascending through troposphere'
              : c < 0.72
                ? 'Stage separation · Upper atmosphere'
                : 'Low Earth orbit established';
      }
      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${c.toFixed(3)})`;
      }
      if (hudRef.current) {
        const fade = c < 0.78 ? 1 : Math.max(0, 1 - (c - 0.78) / 0.22);
        hudRef.current.style.opacity = fade.toFixed(3);
      }
      if (rootRef.current) {
        rootRef.current.style.pointerEvents = c >= 0.8 ? 'none' : 'auto';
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
      className="fixed inset-0 z-50 flex flex-col justify-between p-6 select-none md:p-8"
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
              <span ref={phaseRef}>Surface liftoff</span>
            </p>
          </div>
          <div className="obs-nav px-4 py-2.5 text-right">
            <p className="caption-label">Altitude</p>
            <p className="font-mono text-lg font-semibold text-accent tabular-nums">
              <span ref={altRef}>0 km</span>
            </p>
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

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
 * Minimal Low-Earth Orbit intro overlay.
 * Zero React setState inside rAF: all per-frame updates mutate DOM refs directly.
 */
export function OrbitalIntro({ active, progressListenerRef, onSkip }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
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

      if (phaseRef.current) {
        phaseRef.current.textContent =
          c < 0.45 ? 'ISS orbital pass · 420 km' : 'Acquiring global observatory';
      }

      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${c.toFixed(3)})`;
      }

      // Smooth fade-out over 0.78 -> 0.96 into live Observatory UI
      if (hudRef.current) {
        const fade = c < 0.78 ? 1 : Math.max(0, 1 - (c - 0.78) / 0.18);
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
      className="fixed inset-0 z-50 flex flex-col justify-between p-5 select-none md:p-7"
      role="dialog"
      aria-label="Orbital flyby intro"
    >
      <div
        ref={hudRef}
        className="pointer-events-none flex h-full flex-col justify-between transition-opacity duration-200"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="rounded-xl border border-white/10 bg-[#14171f]/88 px-4 py-2.5 backdrop-blur-md">
            <p className="text-sm font-medium text-[#f2f3f5]">Climate × Space</p>
            <p className="mt-0.5 font-mono text-xs text-[#8a92a4]">
              <span ref={phaseRef}>ISS orbital pass · 420 km</span>
            </p>
          </div>

          <div className="flex items-center gap-4 rounded-xl border border-white/10 bg-[#14171f]/88 px-4 py-2.5 text-right font-mono text-xs backdrop-blur-md tabular-nums">
            <span className="text-[#8a92a4]">420 km</span>
            <span className="border-l border-white/10 pl-4 text-[#8a92a4]">7.66 km/s</span>
          </div>
        </div>

        <div className="mx-auto w-full max-w-md">
          <div className="h-[2px] w-full overflow-hidden rounded-full bg-white/10">
            <div
              ref={barRef}
              className="h-full w-full origin-left rounded-full bg-[#f2f3f5]/80"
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
        Skip intro
      </button>
    </div>
  );
}

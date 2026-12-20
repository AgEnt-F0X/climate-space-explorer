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
  const titleRef = useRef<HTMLDivElement>(null);
  const skipRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!active) {
      progressListenerRef.current = null;
      return;
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === ' ') onSkip();
    };
    window.addEventListener('keydown', onKey);

    const updateDom = (p: number) => {
      const c = Math.max(0, Math.min(1, p));
      if (titleRef.current) {
        // Gentle entrance 0.0 -> 0.20, calm hold, smooth dissolve 0.48 -> 0.72 so HUD arrives into clear air at 0.58
        const fadeIn = Math.min(1, c / 0.2);
        const fadeOut = c < 0.48 ? 1 : Math.max(0, 1 - (c - 0.48) / 0.24);
        const opacity = fadeIn * fadeOut;
        const shiftY = (1 - fadeIn) * 8 - (1 - fadeOut) * 10;
        titleRef.current.style.opacity = opacity.toFixed(3);
        titleRef.current.style.transform = `translate3d(0, ${shiftY.toFixed(1)}px, 0)`;
      }
      if (skipRef.current) {
        const skipOp = c < 0.55 ? 1 : Math.max(0, 1 - (c - 0.55) / 0.27);
        skipRef.current.style.opacity = skipOp.toFixed(3);
        skipRef.current.style.pointerEvents = c >= 0.78 ? 'none' : 'auto';
      }
      if (rootRef.current) {
        rootRef.current.style.pointerEvents = c >= 0.6 ? 'none' : 'auto';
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
      onClick={onSkip}
      className="fixed inset-0 z-50 flex flex-col items-center justify-start pt-[16vh] select-none"
      role="dialog"
      aria-label="Observatory opening view"
    >
      <div
        ref={titleRef}
        className="pointer-events-none text-center"
        style={{ opacity: 0, willChange: 'transform, opacity' }}
      >
        <p className="font-mono text-xs tracking-[0.14em] text-[#9ca3b5]">
          Earth &amp; orbital observatory
        </p>
        <h1 className="mt-2 text-3xl font-medium tracking-[-0.025em] text-[#f2f3f5] sm:text-4xl">
          Climate × Space
        </h1>
      </div>

      <button
        ref={skipRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSkip();
        }}
        className="pointer-events-auto fixed right-6 bottom-6 rounded-lg border border-white/10 bg-[#14171f]/85 px-3 py-1.5 text-xs font-medium text-[#a3a8b8] transition-colors hover:border-white/20 hover:text-[#f2f3f5]"
      >
        Skip
      </button>
    </div>
  );
}

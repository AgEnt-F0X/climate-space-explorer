import { useEffect, useState } from 'react';

const INTRO_KEY = 'sc5_intro_seen';

/**
 * Once-per-session Circular Orbital Aperture Reveal (~750ms).
 * Skips immediately on click, keypress, or prefers-reduced-motion.
 */
export function OrbitalIntro() {
  const [phase, setPhase] = useState<'idle' | 'expand' | 'done'>(() => {
    try {
      if (sessionStorage.getItem(INTRO_KEY) === '1') return 'done';
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 'done';
    } catch {
      return 'done';
    }
    return 'idle';
  });

  useEffect(() => {
    if (phase === 'done') return;
    const markSeen = () => {
      try {
        sessionStorage.setItem(INTRO_KEY, '1');
      } catch {
        /* ignore */
      }
    };
    const skip = () => {
      markSeen();
      setPhase('done');
    };
    window.addEventListener('keydown', skip, { once: true });

    const t1 = window.setTimeout(() => setPhase('expand'), 250);
    const t2 = window.setTimeout(() => {
      markSeen();
      setPhase('done');
    }, 760);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('keydown', skip);
    };
  }, [phase]);

  if (phase === 'done') return null;

  return (
    <div
      onClick={() => {
        try {
          sessionStorage.setItem(INTRO_KEY, '1');
        } catch {
          /* ignore */
        }
        setPhase('done');
      }}
      className={`fixed inset-0 z-50 flex cursor-pointer items-center justify-center bg-[#03050a] transition-opacity duration-500 ${
        phase === 'expand' ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
      aria-hidden="true"
    >
      <div
        className={`relative flex items-center justify-center transition-transform duration-500 ease-out ${
          phase === 'expand' ? 'scale-[2.6]' : 'scale-100'
        }`}
      >
        <svg width="240" height="240" viewBox="0 0 240 240" className="text-sky-400/50">
          <circle
            cx="120"
            cy="120"
            r="112"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeDasharray="4 7"
          />
          <circle
            cx="120"
            cy="120"
            r="82"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            opacity="0.7"
          />
          <circle
            cx="120"
            cy="120"
            r="52"
            fill="none"
            stroke="#2dd4bf"
            strokeWidth="1"
            opacity="0.55"
          />
        </svg>
        <div className="absolute flex flex-col items-center text-center">
          <span className="font-mono text-[9px] tracking-[0.26em] text-sky-400 uppercase">
            CLIMATE × SPACE
          </span>
          <span className="mt-1 font-mono text-[10px] tracking-[0.2em] text-slate-300/90 uppercase">
            // OBSERVATORY
          </span>
        </div>
      </div>
    </div>
  );
}

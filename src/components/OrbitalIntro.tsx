import { useEffect, useState } from 'react';

const INTRO_KEY = 'sc5_intro_seen';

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
      try { sessionStorage.setItem(INTRO_KEY, '1'); } catch { /* ignore */ }
    };
    const skip = () => { markSeen(); setPhase('done'); };
    window.addEventListener('keydown', skip, { once: true });

    const t1 = setTimeout(() => setPhase('expand'), 260);
    const t2 = setTimeout(() => { markSeen(); setPhase('done'); }, 780);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('keydown', skip);
    };
  }, [phase]);

  if (phase === 'done') return null;

  return (
    <div
      onClick={() => {
        try { sessionStorage.setItem(INTRO_KEY, '1'); } catch { /* ignore */ }
        setPhase('done');
      }}
      className={`fixed inset-0 z-50 flex items-center justify-center bg-[#04070E] cursor-pointer transition-opacity duration-500 ${
        phase === 'expand' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      aria-hidden="true"
    >
      <div
        className={`relative flex items-center justify-center transition-transform duration-500 ease-out ${
          phase === 'expand' ? 'scale-[2.6]' : 'scale-100'
        }`}
      >
        <svg width="220" height="220" viewBox="0 0 220 220" className="text-sky-400/35">
          <circle cx="110" cy="110" r="102" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="4 6" />
          <circle cx="110" cy="110" r="74" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.7" />
          <circle cx="110" cy="110" r="46" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.45" />
        </svg>
        <div className="absolute flex flex-col items-center text-center">
          <span className="font-mono text-[10px] tracking-[0.26em] text-sky-400/90 uppercase">
            OBSERVATORY
          </span>
          <span className="mt-1 font-display text-sm font-semibold tracking-[0.14em] text-slate-100">
            CLIMATE × SPACE
          </span>
        </div>
      </div>
    </div>
  );
}

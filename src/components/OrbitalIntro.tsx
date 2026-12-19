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
  /** Mutable callback ref populated by OrbitalIntro so SpaceScene3D drives DOM directly at 60fps with zero setState. */
  progressListenerRef: React.MutableRefObject<((p: number) => void) | null>;
  onSkip: () => void;
}

/**
 * PortalGL-inspired 3-beat Rocket Launch -> Stage Separation -> 3-Pane Cockpit Window Reveal.
 * Zero React setState inside rAF: all per-frame updates mutate DOM refs directly.
 */
export function OrbitalIntro({ active, progressListenerRef, onSkip }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const countdownRef = useRef<HTMLParagraphElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const stage1TagRef = useRef<HTMLSpanElement>(null);
  const stage2TagRef = useRef<HTMLSpanElement>(null);
  const stage3TagRef = useRef<HTMLSpanElement>(null);
  const cockpitRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!active) {
      progressListenerRef.current = null;
      return;
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSkip();
    };
    window.addEventListener('keydown', onKey);

    const setTagActive = (el: HTMLSpanElement | null, isActive: boolean, isDone: boolean) => {
      if (!el) return;
      el.style.opacity = isActive ? '1' : isDone ? '0.62' : '0.32';
      el.style.color = isActive ? '#f8fafc' : isDone ? '#38bdf8' : '#94a3b8';
      el.style.borderColor = isActive
        ? 'rgba(255, 59, 48, 0.78)'
        : isDone
          ? 'rgba(56, 189, 248, 0.45)'
          : 'rgba(255, 255, 255, 0.14)';
    };

    const updateDom = (p: number) => {
      const clamped = Math.max(0, Math.min(1, p));

      // Countdown text (Beat 1 -> Beat 2 -> Beat 3)
      if (countdownRef.current) {
        if (clamped < 0.16) {
          countdownRef.current.textContent = 'T-00:00:03';
        } else if (clamped < 0.28) {
          countdownRef.current.textContent = 'T-00:00:02';
        } else if (clamped < 0.35) {
          countdownRef.current.textContent = 'T-00:00:01';
        } else if (clamped < 0.48) {
          countdownRef.current.textContent = 'T+00:00:01 · LIFTOFF';
        } else if (clamped < 0.68) {
          countdownRef.current.textContent = 'T+00:00:02 · SEP-1';
        } else {
          countdownRef.current.textContent = 'T+00:00:03 · LOCKED';
        }
      }

      if (statusRef.current) {
        statusRef.current.textContent =
          clamped < 0.35
            ? 'IGNITION SEQUENCE'
            : clamped < 0.48
              ? 'PITCH-OVER & ASCENT'
              : clamped < 0.68
                ? 'STAGE 1 JETTISON · ION ON'
                : 'COCKPIT APERTURE LOCK';
      }

      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${clamped.toFixed(3)})`;
      }

      setTagActive(stage1TagRef.current, clamped < 0.42, clamped >= 0.42);
      setTagActive(stage2TagRef.current, clamped >= 0.42 && clamped < 0.68, clamped >= 0.68);
      setTagActive(stage3TagRef.current, clamped >= 0.68, false);

      // Telemetry HUD fades out as the 3-pane cockpit window takes over (0.66 -> 0.74)
      if (frameRef.current) {
        const hudFade = clamped < 0.64 ? 1 : Math.max(0, 1 - (clamped - 0.64) / 0.1);
        frameRef.current.style.opacity = hudFade.toFixed(3);
      }

      // Beat 3: 3-pane spacecraft cockpit window reveal (0.68 -> 1.00)
      if (cockpitRef.current) {
        if (clamped < 0.66) {
          cockpitRef.current.style.opacity = '0';
          cockpitRef.current.style.transform = 'scale(1)';
        } else if (clamped < 0.75) {
          const tIn = (clamped - 0.66) / 0.09;
          cockpitRef.current.style.opacity = tIn.toFixed(3);
          cockpitRef.current.style.transform = 'scale(1)';
        } else if (clamped < 0.84) {
          // Hold ~220ms for visual impact over the live glowing Earth
          cockpitRef.current.style.opacity = '1';
          cockpitRef.current.style.transform = 'scale(1)';
        } else {
          // Smooth outward aperture zoom into the live Observatory
          const tOut = (clamped - 0.84) / 0.16;
          const eased = 1 - Math.pow(1 - tOut, 2.2);
          const scale = 1 + eased * 0.65;
          const opacity = Math.max(0, 1 - eased);
          cockpitRef.current.style.opacity = opacity.toFixed(3);
          cockpitRef.current.style.transform = `scale(${scale.toFixed(3)})`;
        }
      }

      // Allow immediate pointer interaction once final dissolve starts
      if (rootRef.current) {
        rootRef.current.style.pointerEvents = clamped >= 0.86 ? 'none' : 'auto';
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
      className="fixed inset-0 z-50 overflow-hidden select-none"
      role="dialog"
      aria-label="Observatory launch sequence"
    >
      {/* Beat 1 & 2: Chamfered Signal-Red Avionics Telemetry Overlay */}
      <div
        ref={frameRef}
        className="pointer-events-none absolute inset-4 flex flex-col justify-between border border-[#ff3b30]/45 p-4 md:inset-7 md:p-6"
      >
        {/* Chamfered signal-red corner ticks */}
        <span className="absolute top-0 left-0 h-4 w-4 border-t-2 border-l-2 border-[#ff3b30]" aria-hidden="true" />
        <span className="absolute top-0 right-0 h-4 w-4 border-t-2 border-r-2 border-[#ff3b30]" aria-hidden="true" />
        <span className="absolute bottom-0 left-0 h-4 w-4 border-b-2 border-l-2 border-[#ff3b30]" aria-hidden="true" />
        <span className="absolute right-0 bottom-0 h-4 w-4 border-r-2 border-b-2 border-[#ff3b30]" aria-hidden="true" />

        {/* Top launch telemetry header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.2em] text-[#ff3b30] uppercase">
              <span className="animate-signal-pulse inline-block h-1.5 w-1.5 rounded-full bg-[#ff3b30]" aria-hidden="true" />
              <span ref={statusRef}>IGNITION SEQUENCE</span>
            </div>
            <p
              ref={countdownRef}
              className="mt-1 font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums md:text-3xl"
            >
              T-00:00:03
            </p>
          </div>

          <div className="hidden text-right font-mono text-[10px] tracking-[0.18em] text-muted uppercase sm:block">
            <p>CLIMATE × SPACE // MK-IV</p>
            <p className="mt-0.5 text-accent">ORBITAL INSERTION VECTOR</p>
          </div>
        </div>

        {/* Bottom stage callout tags + progress bar */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              ref={stage1TagRef}
              className="hud-chamfer-sm border border-white/15 bg-black/70 px-2.5 py-1 font-mono text-[10px] tracking-[0.14em] uppercase transition-colors"
            >
              [01] Booster Ignition
            </span>
            <span
              ref={stage2TagRef}
              className="hud-chamfer-sm border border-white/15 bg-black/70 px-2.5 py-1 font-mono text-[10px] tracking-[0.14em] uppercase transition-colors"
            >
              [02] Stage Separation
            </span>
            <span
              ref={stage3TagRef}
              className="hud-chamfer-sm border border-white/15 bg-black/70 px-2.5 py-1 font-mono text-[10px] tracking-[0.14em] uppercase transition-colors"
            >
              [03] Orbital Lock
            </span>
          </div>

          <div className="h-[2px] w-full max-w-md overflow-hidden bg-white/10">
            <div
              ref={progressBarRef}
              className="h-full w-full origin-left bg-gradient-to-r from-[#ff3b30] via-solar to-accent"
              style={{ transform: 'scaleX(0)' }}
            />
          </div>
        </div>
      </div>

      {/* Beat 3: Razor-sharp 3-Pane Chamfered Spacecraft Cockpit Window Mask */}
      <div
        ref={cockpitRef}
        className="pointer-events-none absolute inset-0 origin-center"
        style={{ opacity: 0, willChange: 'transform, opacity' }}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 1200 720"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
        >
          <defs>
            <mask id="cockpit-window-mask">
              <rect width="1200" height="720" fill="white" />
              {/* Center observation pane */}
              <polygon points="340,120 860,120 935,540 265,540" fill="black" />
              {/* Left angled pane */}
              <polygon points="65,180 305,128 232,540 40,490" fill="black" />
              {/* Right angled pane */}
              <polygon points="895,128 1135,180 1160,490 968,540" fill="black" />
            </mask>
          </defs>
          {/* Dark cockpit bulkhead frame */}
          <rect width="1200" height="720" fill="#03060d" fillOpacity="0.96" mask="url(#cockpit-window-mask)" />
          {/* Crisp metallic pane outlines */}
          <polygon points="340,120 860,120 935,540 265,540" fill="none" stroke="rgba(56,189,248,0.45)" strokeWidth="2" />
          <polygon points="65,180 305,128 232,540 40,490" fill="none" stroke="rgba(148,179,255,0.28)" strokeWidth="1.5" />
          <polygon points="895,128 1135,180 1160,490 968,540" fill="none" stroke="rgba(148,179,255,0.28)" strokeWidth="1.5" />
          {/* Subtle top/bottom avionics crosshair ticks */}
          <line x1="600" y1="120" x2="600" y2="142" stroke="#ff3b30" strokeWidth="1.5" strokeOpacity="0.7" />
          <line x1="600" y1="518" x2="600" y2="540" stroke="#38bdf8" strokeWidth="1.5" strokeOpacity="0.7" />
        </svg>
      </div>

      {/* Always-visible Skip pill bottom-right */}
      <button
        type="button"
        onClick={onSkip}
        className="hud-chamfer-sm pointer-events-auto fixed right-5 bottom-5 z-10 border border-white/25 bg-black/80 px-3.5 py-1.5 font-mono text-[10px] font-semibold tracking-[0.16em] text-ink uppercase transition-colors hover:border-[#ff3b30] hover:text-[#ff3b30]"
      >
        Skip [ESC]
      </button>
    </div>
  );
}

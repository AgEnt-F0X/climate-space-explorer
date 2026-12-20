/**
 * Pure Web Audio API telemetry synthesizer (default OFF, zero external assets).
 * All calls are safely wrapped in try/catch for browsers without audio or autoplay permissions.
 */

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  try {
    if (typeof window === 'undefined') return null;
    if (!audioCtx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

/** Crisp 40ms high-tech aerospace tick (1400Hz -> 900Hz, gain 0.04). */
export function playTelemetryTick(): void {
  try {
    const ctx = getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1400, now);
    osc.frequency.exponentialRampToValueAtTime(900, now + 0.04);
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  } catch {
    // Silent fallback
  }
}

/** Soft 1.4s ambient orbital chord swell (opt-in only). */
export function playLaunchAudio(): void {
  try {
    const ctx = getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    filter.connect(ctx.destination);

    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.0001, now);
    padGain.gain.linearRampToValueAtTime(0.022, now + 0.35);
    padGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.4);
    padGain.connect(filter);

    const chord: { freq: number; type: OscillatorType }[] = [
      { freq: 110, type: 'sine' },
      { freq: 164.81, type: 'triangle' },
      { freq: 220, type: 'sine' },
    ];
    for (const note of chord) {
      const osc = ctx.createOscillator();
      osc.type = note.type;
      osc.frequency.setValueAtTime(note.freq, now);
      osc.connect(padGain);
      osc.start(now);
      osc.stop(now + 1.45);
    }
  } catch {
    // Silent fallback
  }
}

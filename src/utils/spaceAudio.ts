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

/** Subtle 2.2s orbital synth swell + soft harmonic lock chime (opt-in only). */
export function playLaunchAudio(): void {
  try {
    const ctx = getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Low-pass filtered sine/triangle fifth pad (110 Hz + 165 Hz)
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(380, now);
    filter.connect(ctx.destination);

    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.0001, now);
    padGain.gain.linearRampToValueAtTime(0.024, now + 0.6);
    padGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.0);
    padGain.connect(filter);

    const padSpecs: { freq: number; type: OscillatorType }[] = [
      { freq: 110, type: 'sine' },
      { freq: 165, type: 'triangle' },
    ];
    for (const spec of padSpecs) {
      const osc = ctx.createOscillator();
      osc.type = spec.type;
      osc.frequency.setValueAtTime(spec.freq, now);
      osc.connect(padGain);
      osc.start(now);
      osc.stop(now + 2.05);
    }

    // 2. Soft harmonic lock chime (440 Hz -> 660 Hz) at t + 1.6s
    const chimeOsc = ctx.createOscillator();
    const chimeGain = ctx.createGain();
    chimeOsc.type = 'sine';
    chimeOsc.frequency.setValueAtTime(440, now + 1.6);
    chimeOsc.frequency.exponentialRampToValueAtTime(660, now + 1.85);
    chimeGain.gain.setValueAtTime(0.0001, now + 1.6);
    chimeGain.gain.linearRampToValueAtTime(0.018, now + 1.64);
    chimeGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
    chimeOsc.connect(chimeGain);
    chimeGain.connect(ctx.destination);
    chimeOsc.start(now + 1.6);
    chimeOsc.stop(now + 2.22);
  } catch {
    // Silent fallback
  }
}

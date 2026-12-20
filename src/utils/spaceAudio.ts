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

/** 6.0s Land-to-Space launch profile: ignition rumble + sub-bass swell + stage-sep chime at ~3.45s. */
export function playLaunchAudio(): void {
  try {
    const ctx = getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const duration = 6.0;

    // 1. Deep bandpass-filtered rocket noise (softens above 60 km)
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(0.85, now);
    filter.frequency.setValueAtTime(110, now);
    filter.frequency.exponentialRampToValueAtTime(280, now + 1.4);
    filter.frequency.exponentialRampToValueAtTime(85, now + 3.4);

    const rumbleGain = ctx.createGain();
    rumbleGain.gain.setValueAtTime(0.0001, now);
    rumbleGain.gain.linearRampToValueAtTime(0.055, now + 0.45);
    rumbleGain.gain.setValueAtTime(0.05, now + 1.8);
    rumbleGain.gain.exponentialRampToValueAtTime(0.004, now + 3.4);
    rumbleGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noise.connect(filter);
    filter.connect(rumbleGain);
    rumbleGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + duration);

    // 2. Gentle 52 Hz sub-bass swell during ignition & atmospheric climb (0.4s -> 3.0s)
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(52, now + 0.35);
    sub.frequency.linearRampToValueAtTime(58, now + 2.0);
    sub.frequency.exponentialRampToValueAtTime(38, now + 3.6);
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(0.045, now + 0.6);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 3.7);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(now + 0.35);
    sub.stop(now + 3.8);

    // 3. Crisp two-tone orbital chime synced right to Stage Separation (~3.45s)
    const chimeNotes = [
      { freq: 660, start: 3.45, dur: 0.28 },
      { freq: 990, start: 3.68, dur: 0.45 },
    ];
    for (const note of chimeNotes) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      g.gain.setValueAtTime(0.0001, now + note.start);
      g.gain.linearRampToValueAtTime(0.035, now + note.start + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.dur + 0.02);
    }
  } catch {
    // Silent fallback
  }
}

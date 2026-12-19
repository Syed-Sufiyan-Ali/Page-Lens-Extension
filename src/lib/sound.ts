let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.35);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

function triggerMetallicClick(
  ctx: AudioContext,
  startTime: number,
  freq: number,
  volume = 0.08,
  decay = 0.045,
): void {
  const osc = ctx.createOscillator();
  const overtone = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  overtone.type = 'square';
  osc.frequency.setValueAtTime(freq, startTime);
  osc.frequency.exponentialRampToValueAtTime(Math.max(80, freq * 0.28), startTime + decay);
  overtone.frequency.setValueAtTime(freq * 2.4, startTime);
  overtone.frequency.exponentialRampToValueAtTime(Math.max(120, freq * 0.65), startTime + decay * 0.7);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + decay);

  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(420, startTime);

  osc.connect(filter);
  overtone.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  overtone.start(startTime);
  osc.stop(startTime + decay + 0.01);
  overtone.stop(startTime + decay + 0.01);
}

function triggerSlideFriction(
  ctx: AudioContext,
  startTime: number,
  duration: number,
  startFreq: number,
  endFreq: number,
  volume = 0.075,
): void {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.setValueAtTime(3.2, startTime);
  filter.frequency.setValueAtTime(startFreq, startTime);
  filter.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + duration * 0.2);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  src.start(startTime);
  src.stop(startTime + duration + 0.02);
}

function triggerLowDetentThump(ctx: AudioContext, startTime: number, volume = 0.14): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(165, startTime);
  osc.frequency.exponentialRampToValueAtTime(52, startTime + 0.085);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.095);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + 0.11);
}

/**
 * Multi-stage mechanical reload sound:
 * latch release click -> metallic bolt slide back -> detent pause -> spring slam-lock home.
 */
export function playMechanicalReload(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;

  const t = ctx.currentTime;
  // 1. Release latch click
  triggerMetallicClick(ctx, t, 1450, 0.065, 0.035);
  // 2. Slide pull / spring draw back
  triggerSlideFriction(ctx, t + 0.03, 0.11, 2800, 1200, 0.07);
  triggerMetallicClick(ctx, t + 0.12, 920, 0.05, 0.03);
  // 3. Slide forward return & brass lock
  triggerSlideFriction(ctx, t + 0.19, 0.095, 1300, 3200, 0.085);
  // 4. Firm chamber lock thump + crisp steel click
  triggerLowDetentThump(ctx, t + 0.275, 0.15);
  triggerMetallicClick(ctx, t + 0.275, 1880, 0.09, 0.055);
}

/**
 * Crisp brass rotary detent click for tabs, pills, and dials.
 */
export function playTick(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;

  const t = ctx.currentTime;
  triggerMetallicClick(ctx, t, 1240, 0.045, 0.028);
  triggerLowDetentThump(ctx, t, 0.04);
}

/**
 * Satisfying double-shutter mechanical lock chime when an audit finishes.
 */
export function playScanComplete(enabled: boolean, strong = true): void {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;

  const t = ctx.currentTime;
  // Double shutter lock
  triggerMetallicClick(ctx, t, 1680, 0.07, 0.04);
  triggerLowDetentThump(ctx, t + 0.01, 0.11);
  triggerMetallicClick(ctx, t + 0.085, 2100, 0.08, 0.045);

  // Subtle warm chime harmonic confirming grade status
  const notes = strong ? [523.25, 659.25] : [392.0, 349.23];
  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = t + 0.14 + idx * 0.065;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(0.032, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.26);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.28);
  });
}

/**
 * Quick metallic pop when copying rewrites or downloading files.
 */
export function playCopyPop(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;

  const t = ctx.currentTime;
  triggerMetallicClick(ctx, t, 1520, 0.055, 0.03);
  triggerMetallicClick(ctx, t + 0.055, 2160, 0.045, 0.035);
}

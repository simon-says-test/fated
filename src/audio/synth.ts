/** WebAudio synth core: lazy context, master bus with compressor + generated-IR reverb. */

let ctx: AudioContext | null = null;
let master: GainNode;
let reverbSend: GainNode;

export function ensureAudio(): AudioContext | null {
  if (ctx) {
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  }
  try {
    ctx = new AudioContext();
  } catch {
    return null;
  }
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.ratio.value = 6;
  comp.connect(ctx.destination);
  master = ctx.createGain();
  master.gain.value = 0.7;
  master.connect(comp);

  // reverb: exponentially decaying noise impulse response (all procedural)
  const convolver = ctx.createConvolver();
  const len = Math.floor(ctx.sampleRate * 1.6);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
  }
  convolver.buffer = ir;
  const wet = ctx.createGain();
  wet.gain.value = 0.35;
  convolver.connect(wet);
  wet.connect(master);
  reverbSend = ctx.createGain();
  reverbSend.connect(convolver);
  return ctx;
}

export function audioReady(): boolean {
  return ctx !== null && ctx.state === 'running';
}

export interface VoiceOpts {
  /** stereo pan -1..1 */
  pan?: number;
  /** 0..1 linear volume */
  gain?: number;
  /** portion sent to reverb (0..1) */
  verb?: number;
}

/** Create an output chain (gain -> pan -> master [+ reverb send]); returns the input node. */
export function voiceOut(o: VoiceOpts, stopAt: number): GainNode {
  const c = ctx!;
  const g = c.createGain();
  g.gain.value = o.gain ?? 0.5;
  const p = c.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, o.pan ?? 0));
  g.connect(p);
  p.connect(master);
  if (o.verb) {
    const send = c.createGain();
    send.gain.value = o.verb;
    p.connect(send);
    send.connect(reverbSend);
    setTimeout(() => send.disconnect(), (stopAt - c.currentTime) * 1000 + 1800);
  }
  setTimeout(() => {
    g.disconnect();
    p.disconnect();
  }, (stopAt - c.currentTime) * 1000 + 1800);
  return g;
}

/** Filtered noise burst (gunshots, impacts, explosions). */
export function noiseBurst(
  opts: {
    dur: number;
    filter?: { type: BiquadFilterType; freq: number; q?: number; sweepTo?: number };
    decay?: number; // exponential-ish decay curve power
  } & VoiceOpts,
): void {
  if (!audioReady()) return;
  const c = ctx!;
  const t0 = c.currentTime;
  const frames = Math.floor(c.sampleRate * opts.dur);
  const buf = c.createBuffer(1, frames, c.sampleRate);
  const d = buf.getChannelData(0);
  const pow = opts.decay ?? 2;
  for (let i = 0; i < frames; i++) {
    d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / frames, pow);
  }
  const src = c.createBufferSource();
  src.buffer = buf;
  let node: AudioNode = src;
  if (opts.filter) {
    const f = c.createBiquadFilter();
    f.type = opts.filter.type;
    f.frequency.setValueAtTime(opts.filter.freq, t0);
    if (opts.filter.sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(20, opts.filter.sweepTo), t0 + opts.dur);
    f.Q.value = opts.filter.q ?? 0.8;
    node.connect(f);
    node = f;
  }
  const out = voiceOut(opts, t0 + opts.dur);
  node.connect(out);
  src.start(t0);
  src.stop(t0 + opts.dur);
}

/** Oscillator tone with pitch + amp envelopes (zaps, growls, chimes). */
export function tone(
  opts: {
    type: OscillatorType;
    freq: number;
    freqTo?: number;
    dur: number;
    attack?: number;
    detune?: number; // add a 2nd detuned oscillator (cents)
    filter?: { type: BiquadFilterType; freq: number; q?: number };
  } & VoiceOpts,
): void {
  if (!audioReady()) return;
  const c = ctx!;
  const t0 = c.currentTime;
  const out = voiceOut(opts, t0 + opts.dur);
  const attack = opts.attack ?? 0.005;
  const peak = 1;
  out.gain.setValueAtTime(0.0001, t0);
  out.gain.linearRampToValueAtTime(peak * (opts.gain ?? 0.5), t0 + attack);
  out.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);

  const mk = (detuneCents: number) => {
    const o = c.createOscillator();
    o.type = opts.type;
    o.frequency.setValueAtTime(opts.freq, t0);
    if (opts.freqTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqTo), t0 + opts.dur);
    o.detune.value = detuneCents;
    let node: AudioNode = o;
    if (opts.filter) {
      const f = c.createBiquadFilter();
      f.type = opts.filter.type;
      f.frequency.value = opts.filter.freq;
      f.Q.value = opts.filter.q ?? 1;
      node.connect(f);
      node = f;
    }
    node.connect(out);
    o.start(t0);
    o.stop(t0 + opts.dur);
  };
  mk(0);
  if (opts.detune) mk(opts.detune);
}

export function now(): number {
  return ctx?.currentTime ?? 0;
}

export function getContext(): AudioContext | null {
  return ctx;
}

export function getMaster(): GainNode {
  return master;
}

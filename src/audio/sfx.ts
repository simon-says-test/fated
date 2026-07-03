/** Named sound effects, all synthesized. World sounds take a pan/volume from listener geometry. */

import { audioReady, noiseBurst, tone, type VoiceOpts } from './synth';

export interface Spatial {
  pan: number;
  vol: number; // 0..1 distance attenuation
}

/** Compute pan/volume of a world sound relative to the listener. */
export function spatial(listenerX: number, listenerZ: number, yaw: number, x: number, z: number, radius = 28): Spatial {
  const dx = x - listenerX;
  const dz = z - listenerZ;
  const dist = Math.hypot(dx, dz);
  const vol = Math.max(0, 1 - dist / radius);
  if (dist < 0.5) return { pan: 0, vol: 1 };
  // angle of the sound relative to facing: right = positive pan
  const ang = Math.atan2(dx, dz) - yaw;
  return { pan: -Math.sin(ang) * 0.8, vol };
}

const v = (s: Spatial | null, base: number, verb = 0.25): VoiceOpts =>
  s ? { pan: s.pan, gain: base * s.vol, verb } : { gain: base, verb };

export const sfx = {
  pistol(): void {
    noiseBurst({ dur: 0.16, decay: 3.5, filter: { type: 'lowpass', freq: 2600, sweepTo: 500 }, gain: 0.5, verb: 0.3 });
    tone({ type: 'square', freq: 210, freqTo: 70, dur: 0.08, gain: 0.25 });
  },
  shotgun(): void {
    noiseBurst({ dur: 0.34, decay: 2.6, filter: { type: 'lowpass', freq: 1800, sweepTo: 240 }, gain: 0.8, verb: 0.45 });
    tone({ type: 'sine', freq: 120, freqTo: 42, dur: 0.24, gain: 0.5 });
  },
  plasma(): void {
    tone({ type: 'sawtooth', freq: 880, freqTo: 180, dur: 0.14, detune: 12, filter: { type: 'bandpass', freq: 900, q: 2 }, gain: 0.3, verb: 0.2 });
  },
  dryFire(): void {
    tone({ type: 'square', freq: 320, dur: 0.04, gain: 0.15 });
  },
  playerHurt(): void {
    noiseBurst({ dur: 0.18, decay: 3, filter: { type: 'lowpass', freq: 700 }, gain: 0.5 });
    tone({ type: 'sawtooth', freq: 140, freqTo: 70, dur: 0.22, detune: 25, filter: { type: 'lowpass', freq: 500 }, gain: 0.35 });
  },
  enemyPain(s: Spatial): void {
    tone({ type: 'sawtooth', freq: 220 + Math.random() * 80, freqTo: 90, dur: 0.22, detune: 40, filter: { type: 'lowpass', freq: 900 }, ...v(s, 0.4) });
  },
  enemyDie(s: Spatial): void {
    tone({ type: 'sawtooth', freq: 180, freqTo: 40, dur: 0.7, detune: 55, filter: { type: 'lowpass', freq: 700 }, ...v(s, 0.5, 0.4) });
    noiseBurst({ dur: 0.4, decay: 2.5, filter: { type: 'lowpass', freq: 800, sweepTo: 150 }, ...v(s, 0.35) });
  },
  enemyAlert(s: Spatial): void {
    tone({ type: 'sawtooth', freq: 150 + Math.random() * 60, freqTo: 260, dur: 0.3, detune: 30, filter: { type: 'lowpass', freq: 1100 }, ...v(s, 0.3, 0.35) });
  },
  fireball(s: Spatial): void {
    noiseBurst({ dur: 0.5, decay: 1.6, filter: { type: 'bandpass', freq: 500, q: 1.4, sweepTo: 1400 }, ...v(s, 0.3) });
  },
  explode(s: Spatial): void {
    noiseBurst({ dur: 0.3, decay: 2.4, filter: { type: 'lowpass', freq: 1400, sweepTo: 200 }, ...v(s, 0.45, 0.4) });
  },
  door(s: Spatial): void {
    tone({ type: 'square', freq: 55, freqTo: 90, dur: 0.6, filter: { type: 'lowpass', freq: 320 }, ...v(s, 0.35, 0.3) });
    noiseBurst({ dur: 0.55, decay: 1.2, filter: { type: 'bandpass', freq: 300, q: 3 }, ...v(s, 0.15) });
  },
  locked(): void {
    tone({ type: 'square', freq: 160, dur: 0.09, gain: 0.25 });
    setTimeout(() => tone({ type: 'square', freq: 120, dur: 0.12, gain: 0.25 }), 110);
  },
  pickup(): void {
    tone({ type: 'triangle', freq: 660, freqTo: 990, dur: 0.12, gain: 0.3 });
  },
  keyPickup(): void {
    tone({ type: 'triangle', freq: 523, dur: 0.1, gain: 0.3 });
    setTimeout(() => tone({ type: 'triangle', freq: 784, dur: 0.14, gain: 0.3 }), 90);
    setTimeout(() => tone({ type: 'triangle', freq: 1046, dur: 0.2, gain: 0.3, verb: 0.4 }), 180);
  },
  weaponPickup(): void {
    tone({ type: 'sawtooth', freq: 130, freqTo: 260, dur: 0.25, detune: 10, filter: { type: 'lowpass', freq: 1200 }, gain: 0.35 });
  },
  secret(): void {
    [440, 554, 659, 880].forEach((f, i) => setTimeout(() => tone({ type: 'sine', freq: f, dur: 0.3, gain: 0.25, verb: 0.5 }), i * 100));
  },
  portal(): void {
    tone({ type: 'sine', freq: 220, freqTo: 880, dur: 1.1, detune: 8, gain: 0.3, verb: 0.6 });
    tone({ type: 'sine', freq: 330, freqTo: 1320, dur: 1.1, gain: 0.15, verb: 0.6 });
  },
  lavaHurt(): void {
    noiseBurst({ dur: 0.3, decay: 1.6, filter: { type: 'bandpass', freq: 900, q: 1.2 }, gain: 0.35 });
  },
  respawn(): void {
    tone({ type: 'sine', freq: 880, freqTo: 110, dur: 0.6, gain: 0.3, verb: 0.5 });
  },
  bossRoar(s: Spatial): void {
    tone({ type: 'sawtooth', freq: 90, freqTo: 45, dur: 1.2, detune: 60, filter: { type: 'lowpass', freq: 500 }, ...v(s, 0.7, 0.5) });
    noiseBurst({ dur: 0.9, decay: 1.6, filter: { type: 'lowpass', freq: 600, sweepTo: 120 }, ...v(s, 0.4, 0.4) });
  },
};

export { audioReady };

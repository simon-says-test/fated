/** Ambient music layer: evolving drone + combat pulse, intensity-driven crossfade. */

import { audioReady, getContext, getMaster } from './synth';

export class Music {
  private started = false;
  private droneGain: GainNode | null = null;
  private combatGain: GainNode | null = null;
  private pulseTimer: number | null = null;
  private intensity = 0;

  start(): void {
    if (this.started || !audioReady()) return;
    const c = getContext()!;
    this.started = true;

    // --- drone: two detuned saws through a slowly-wandering lowpass ---
    this.droneGain = c.createGain();
    this.droneGain.gain.value = 0.05;
    this.droneGain.connect(getMaster());
    const filt = c.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 220;
    filt.Q.value = 2.5;
    filt.connect(this.droneGain);
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.05;
    const lfoAmp = c.createGain();
    lfoAmp.gain.value = 140;
    lfo.connect(lfoAmp);
    lfoAmp.connect(filt.frequency);
    lfo.start();
    for (const [freq, det] of [[55, 0], [55, 7], [82.4, -5]] as const) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      o.detune.value = det;
      const g = c.createGain();
      g.gain.value = 0.33;
      o.connect(g);
      g.connect(filt);
      o.start();
    }

    // --- combat layer: driving low pulse, faded in by intensity ---
    this.combatGain = c.createGain();
    this.combatGain.gain.value = 0;
    this.combatGain.connect(getMaster());
    const beat = () => {
      if (!this.started) return;
      const t0 = c.currentTime;
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(150, t0);
      o.frequency.exponentialRampToValueAtTime(48, t0 + 0.14);
      const g = c.createGain();
      g.gain.setValueAtTime(0.9, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
      o.connect(g);
      g.connect(this.combatGain!);
      o.start(t0);
      o.stop(t0 + 0.25);
      // sparse off-beat stab at higher intensity
      if (this.intensity > 0.6 && Math.random() < 0.5) {
        const s = c.createOscillator();
        s.type = 'sawtooth';
        s.frequency.value = 110;
        const sg = c.createGain();
        sg.gain.setValueAtTime(0.12, t0 + 0.25);
        sg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.45);
        s.connect(sg);
        sg.connect(this.combatGain!);
        s.start(t0 + 0.25);
        s.stop(t0 + 0.5);
      }
      this.pulseTimer = window.setTimeout(beat, 500);
    };
    beat();
  }

  /** intensity 0..1 (awake enemies nearby). */
  setIntensity(v: number): void {
    this.intensity = v;
    if (!this.started || !audioReady()) return;
    const c = getContext()!;
    this.combatGain!.gain.setTargetAtTime(v * 0.16, c.currentTime, 1.2);
    this.droneGain!.gain.setTargetAtTime(0.05 + (1 - v) * 0.02, c.currentTime, 2);
  }

  stop(): void {
    this.started = false;
    if (this.pulseTimer !== null) clearTimeout(this.pulseTimer);
    this.droneGain?.disconnect();
    this.combatGain?.disconnect();
    this.droneGain = this.combatGain = null;
  }
}

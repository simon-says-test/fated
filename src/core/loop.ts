/** Fixed-timestep simulation (60Hz) with interpolated rendering. */

export const TICK_RATE = 60;
export const TICK_DT = 1 / TICK_RATE;
const MAX_ACCUM = 0.25; // avoid spiral of death after tab-switch

export interface LoopCallbacks {
  /** Advance simulation by exactly TICK_DT. */
  update: (dt: number) => void;
  /** Draw a frame; alpha in [0,1] interpolates between previous and current sim state. */
  render: (alpha: number, time: number) => void;
}

export class GameLoop {
  private last = 0;
  private accum = 0;
  private rafId = 0;
  running = false;

  constructor(private cb: LoopCallbacks) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const frame = (now: number) => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(frame);
      this.accum = Math.min(this.accum + (now - this.last) / 1000, MAX_ACCUM);
      this.last = now;
      while (this.accum >= TICK_DT) {
        this.cb.update(TICK_DT);
        this.accum -= TICK_DT;
      }
      this.cb.render(this.accum / TICK_DT, now / 1000);
    };
    this.rafId = requestAnimationFrame(frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }
}

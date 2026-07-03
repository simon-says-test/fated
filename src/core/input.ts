/** Pointer-lock mouse + keyboard state. Consumers read state each tick. */

export interface MoveInput {
  forward: number; // -1..1
  strafe: number; // -1..1
  fire: boolean;
  use: boolean;
  weaponSlot: number; // 0 = none pressed, 1..9 = slot key
}

export class Input {
  private keys = new Set<string>();
  private mouseDX = 0;
  private mouseDY = 0;
  private fireHeld = false;
  private usePressed = false;
  private slotPressed = 0;
  locked = false;

  /** Fired when pointer lock is lost (e.g. user pressed Escape). */
  onUnlock: (() => void) | null = null;

  constructor(private el: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'KeyE' || e.code === 'Space') this.usePressed = true;
      const digit = e.code.match(/^Digit([1-9])$/);
      if (digit) this.slotPressed = parseInt(digit[1], 10);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    el.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    el.addEventListener('mousedown', (e) => {
      if (this.locked && e.button === 0) this.fireHeld = true;
    });
    el.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.fireHeld = false;
    });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === el;
      if (!this.locked) {
        this.keys.clear();
        this.fireHeld = false;
        this.onUnlock?.();
      }
    });
  }

  requestLock(): void {
    this.el.requestPointerLock();
  }

  /** Mouse delta since last call (call once per tick). */
  consumeMouseDelta(): { dx: number; dy: number } {
    const d = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }

  /** Movement/action state for this tick. One-shot flags reset on read. */
  consumeMove(): MoveInput {
    const k = this.keys;
    const forward = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const strafe = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const out: MoveInput = {
      forward,
      strafe,
      fire: this.fireHeld,
      use: this.usePressed,
      weaponSlot: this.slotPressed,
    };
    this.usePressed = false;
    this.slotPressed = 0;
    return out;
  }
}

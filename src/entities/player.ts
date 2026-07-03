/** Player body: Doom-style movement — fast, flat, step-up stairs, no jump. */

import type { MoveInput } from '../core/input';
import type { LevelData } from '../world/level';
import { floorHeightAt, moveCircle } from '../world/collision';

const MAX_SPEED = 7.2;
const ACCEL = 70;
const FRICTION = 9;
const AIR_CONTROL = 0.25;
const GRAVITY = 24;
const MOUSE_SENS = 0.0023;
const PITCH_LIMIT = Math.PI / 2 - 0.06;

export class Player {
  x = 0;
  y = 0; // feet height
  z = 0;
  yaw = 0;
  pitch = 0;
  velX = 0;
  velY = 0;
  velZ = 0;
  onGround = true;
  radius = 0.35;
  eyeHeight = 1.62;

  // previous-tick state for render interpolation
  px = 0;
  py = 0;
  pz = 0;
  pyaw = 0;
  ppitch = 0;

  health = 100;
  armor = 0;

  spawnAt(x: number, z: number, angle: number, level: LevelData): void {
    this.x = this.px = x;
    this.z = this.pz = z;
    this.yaw = this.pyaw = angle;
    this.pitch = this.ppitch = 0;
    this.y = this.py = floorHeightAt(level, x, z, this.radius, 0);
    this.velX = this.velY = this.velZ = 0;
    this.onGround = true;
  }

  look(dx: number, dy: number): void {
    this.yaw -= dx * MOUSE_SENS;
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch - dy * MOUSE_SENS));
  }

  update(dt: number, move: MoveInput, level: LevelData): void {
    this.px = this.x;
    this.py = this.y;
    this.pz = this.z;
    this.pyaw = this.yaw;
    this.ppitch = this.pitch;

    // wish direction in world space (yaw only — Doom movement is flat)
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    let wx = -sin * move.forward + cos * move.strafe;
    let wz = -cos * move.forward - sin * move.strafe;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) {
      wx /= wl;
      wz /= wl;
    }

    const control = this.onGround ? 1 : AIR_CONTROL;
    this.velX += wx * ACCEL * control * dt;
    this.velZ += wz * ACCEL * control * dt;

    if (this.onGround) {
      const f = Math.max(0, 1 - FRICTION * dt);
      this.velX *= f;
      this.velZ *= f;
    }
    const speed = Math.hypot(this.velX, this.velZ);
    if (speed > MAX_SPEED) {
      this.velX *= MAX_SPEED / speed;
      this.velZ *= MAX_SPEED / speed;
    }

    const res = moveCircle(level, this.x, this.z, this.velX * dt, this.velZ * dt, this.radius, this.y);
    this.x = res.x;
    this.z = res.z;

    // vertical: snap up small steps, fall with gravity otherwise
    const floor = floorHeightAt(level, this.x, this.z, this.radius, this.y);
    if (floor > this.y - 0.001 && (this.onGround || this.y - floor < 0.05)) {
      this.y = floor;
      this.velY = 0;
      this.onGround = true;
    } else {
      this.velY -= GRAVITY * dt;
      this.y += this.velY * dt;
      this.onGround = false;
      if (this.y <= floor) {
        this.y = floor;
        this.velY = 0;
        this.onGround = true;
      }
    }
  }

  /** Interpolated eye position/orientation for rendering. */
  view(alpha: number): { x: number; y: number; z: number; yaw: number; pitch: number } {
    const lerp = (a: number, b: number) => a + (b - a) * alpha;
    const lerpAngle = (a: number, b: number) => {
      let d = b - a;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return a + d * alpha;
    };
    return {
      x: lerp(this.px, this.x),
      y: lerp(this.py, this.y) + this.eyeHeight,
      z: lerp(this.pz, this.z),
      yaw: lerpAngle(this.pyaw, this.yaw),
      pitch: lerp(this.ppitch, this.pitch),
    };
  }
}

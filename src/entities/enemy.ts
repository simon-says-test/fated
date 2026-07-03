/** Enemy entity: state machine AI (idle/chase/attack/pain/dead) with grid steering. */

import type { Rng } from '../core/rng';
import type { EnemyType } from '../world/level';
import { floorHeightAt, hasLineOfSight, moveCircle } from '../world/collision';
import { ENEMY_DEFS, buildEnemyRig, type AnimState, type EnemyDef, type EnemyRig } from './bestiary';
import type { CombatTarget, Game } from '../game';
import { sfx } from '../audio/sfx';

const WAKE_DIST = 22;
const CORPSE_TIME = 12;
const STEER_ANGLES = [0, 0.5, -0.5, 1.1, -1.1, 1.8, -1.8, Math.PI];

export class Enemy {
  def: EnemyDef;
  rig: EnemyRig;
  x: number;
  y: number;
  z: number;
  yaw = 0;
  px: number;
  py: number;
  pz: number;
  pyaw = 0;
  health: number;
  state: AnimState = 'idle';
  stateT = 0;
  animT = 0;
  cooldown = 0;
  awake = false;
  attackDone = false;
  steerDir = 0; // committed steering angle offset
  steerT = 0;
  removeMe = false;
  spawnIndex = 0; // stable id for net sync (same generation order everywhere)
  netX = 0; // client replica smoothing targets
  netY = 0;
  netZ = 0;
  netYaw = 0;

  constructor(type: EnemyType, x: number, z: number, rng: Rng, game: Game) {
    this.def = ENEMY_DEFS[type];
    this.rig = buildEnemyRig(type, rng);
    this.x = this.px = x;
    this.z = this.pz = z;
    this.y = this.py = floorHeightAt(game.level, x, z, this.def.radius, 1000);
    this.health = this.def.health;
    this.yaw = this.pyaw = rng() * Math.PI * 2;
    this.netX = x;
    this.netY = this.y;
    this.netZ = z;
    this.netYaw = this.yaw;
    game.scene.add(this.rig.root);
  }

  get alive(): boolean {
    return this.state !== 'dead';
  }

  /** Wake up (noticing a player or being shot); roars once. */
  wake(game: Game): void {
    if (this.awake || !this.alive) return;
    this.awake = true;
    const s = game.spatialFor(this.x, this.z);
    if (this.def.type === 'boss') sfx.bossRoar(s);
    else sfx.enemyAlert(s);
  }

  hit(damage: number, game: Game): void {
    if (!this.alive) return;
    this.health -= damage;
    this.wake(game);
    if (this.health <= 0) {
      this.setState('dead');
      game.onEnemyDied(this);
      return;
    }
    if (Math.random() < this.def.painChance) {
      this.setState('pain');
      sfx.enemyPain(game.spatialFor(this.x, this.z));
    }
  }

  private setState(s: AnimState): void {
    this.state = s;
    this.stateT = 0;
    this.attackDone = false;
  }

  update(dt: number, game: Game): void {
    this.px = this.x;
    this.py = this.y;
    this.pz = this.z;
    this.pyaw = this.yaw;
    this.stateT += dt;
    this.animT += dt;
    this.cooldown -= dt;

    if (this.state === 'dead') {
      if (this.stateT > CORPSE_TIME) this.removeMe = true;
      return;
    }

    // target the nearest living player (local or remote)
    const targets = game.getTargets();
    let p = targets[0];
    let best = Infinity;
    for (const t of targets) {
      const d = (t.x - this.x) ** 2 + (t.z - this.z) ** 2;
      if (d < best) {
        best = d;
        p = t;
      }
    }
    if (!p) return;
    const dx = p.x - this.x;
    const dz = p.z - this.z;
    const dist = Math.hypot(dx, dz);
    const eyeY = this.y + this.def.eyeHeight;
    const los = dist < 40 && hasLineOfSight(game.level, this.x, eyeY, this.z, p.x, p.y + 1.4, p.z);

    if (!this.awake) {
      if (dist < WAKE_DIST && los) this.wake(game);
      else return;
    }

    if (this.state === 'pain') {
      if (this.stateT > 0.35) this.setState('walk');
      return;
    }

    if (this.state === 'attack') {
      this.faceToward(p.x, p.z, dt, 6);
      if (!this.attackDone && this.stateT >= this.def.windup) {
        this.attackDone = true;
        this.executeAttack(game, p, dist, los);
      }
      if (this.stateT >= this.def.windup + 0.25) this.setState('walk');
      return;
    }

    // chase / idle-awake
    const meleeReach = this.def.meleeRange + 0.35; // + player radius
    const canMelee = this.def.meleeRange > 0 && dist < meleeReach && Math.abs(p.y - this.y) < 1.2;
    const canShoot = this.def.attackRange > 0 && dist < this.def.attackRange && dist > 2 && los;
    if (this.cooldown <= 0 && (canMelee || canShoot)) {
      this.cooldown = this.def.attackCooldown * (0.85 + Math.random() * 0.3);
      this.setState('attack');
      return;
    }

    // steering: head toward the player, deflecting around walls; commit briefly to avoid jitter
    if (this.state !== 'walk' && this.state !== 'idle') this.setState('walk');
    const targetAngle = Math.atan2(dx, dz);
    this.steerT -= dt;
    const speed = this.def.speed;
    let moved = false;
    const tryMove = (angle: number): boolean => {
      const mx = Math.sin(angle) * speed * dt;
      const mz = Math.cos(angle) * speed * dt;
      const res = moveCircle(game.level, this.x, this.z, mx, mz, this.def.radius, this.y);
      const got = Math.hypot(res.x - this.x, res.z - this.z);
      if (got > speed * dt * 0.55) {
        this.x = res.x;
        this.z = res.z;
        return true;
      }
      return false;
    };
    if (this.steerT > 0 && tryMove(targetAngle + this.steerDir)) {
      moved = true;
    } else {
      for (const off of STEER_ANGLES) {
        if (tryMove(targetAngle + off)) {
          this.steerDir = off;
          this.steerT = 0.35 + Math.random() * 0.3;
          moved = true;
          break;
        }
      }
    }
    if (moved) {
      this.state = 'walk';
      this.faceToward(this.x + Math.sin(targetAngle + this.steerDir), this.z + Math.cos(targetAngle + this.steerDir), dt, 8);
    } else {
      this.state = 'idle';
      this.faceToward(p.x, p.z, dt, 8);
    }
    this.y = floorHeightAt(game.level, this.x, this.z, this.def.radius, this.y);
  }

  private faceToward(tx: number, tz: number, dt: number, rate: number): void {
    const target = Math.atan2(tx - this.x, tz - this.z);
    let d = target - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * Math.min(1, rate * dt);
  }

  private executeAttack(game: Game, p: CombatTarget, dist: number, los: boolean): void {
    if (this.def.meleeRange > 0 && dist < this.def.meleeRange + 0.55) {
      game.attackTarget(p, this.def.attackDamage);
      return;
    }
    if (this.def.attackRange > 0 && los) {
      const ox = this.x;
      const oy = this.y + this.def.eyeHeight;
      const oz = this.z;
      if (this.def.projectile) {
        sfx.fireball(game.spatialFor(this.x, this.z));
        const tx = p.x - ox;
        const ty = p.y + 1.2 - oy;
        const tz = p.z - oz;
        const len = Math.hypot(tx, ty, tz) || 1;
        game.spawnProjectile({
          x: ox, y: oy, z: oz,
          vx: (tx / len) * 10, vy: (ty / len) * 10, vz: (tz / len) * 10,
          damage: this.def.attackDamage,
          fromPlayer: false,
          color: 0xff6a1a,
        });
        if (this.def.type === 'boss') {
          // boss fires a spread of three
          for (const s of [-0.35, 0.35]) {
            const ca = Math.cos(s);
            const sa = Math.sin(s);
            game.spawnProjectile({
              x: ox, y: oy, z: oz,
              vx: ((tx * ca - tz * sa) / len) * 10, vy: (ty / len) * 10, vz: ((tx * sa + tz * ca) / len) * 10,
              damage: this.def.attackDamage,
              fromPlayer: false,
              color: 0xff2a5a,
            });
          }
        }
      } else {
        // hitscan volley with distance falloff accuracy
        const hitChance = Math.max(0.25, 0.95 - dist * 0.03);
        game.enemyTracer(ox, oy, oz, p, hitChance, this.def.attackDamage);
      }
    }
  }

  /** Sync render transform (interpolated) + animation. */
  syncRender(alpha: number): void {
    const lerp = (a: number, b: number) => a + (b - a) * alpha;
    let dy = this.yaw - this.pyaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.rig.root.position.set(lerp(this.px, this.x), lerp(this.py, this.y), lerp(this.pz, this.z));
    this.rig.root.rotation.y = this.pyaw + dy * alpha;
    this.rig.animate(this.state, this.animT, this.stateT);
  }

  destroy(game: Game): void {
    game.scene.remove(this.rig.root);
    this.rig.dispose();
  }
}

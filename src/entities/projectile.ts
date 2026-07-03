/** Projectiles: player plasma bolts and enemy fireballs. */

import * as THREE from 'three';
import { castRay } from '../world/collision';
import type { Game } from '../game';
import { sfx } from '../audio/sfx';

export interface ProjectileSpawn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  fromPlayer: boolean;
  color: number;
}

const geo = new THREE.SphereGeometry(0.12, 8, 6);
const matCache = new Map<number, THREE.MeshStandardMaterial>();
function matFor(color: number): THREE.MeshStandardMaterial {
  let m = matCache.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 3.5, roughness: 0.4 });
    matCache.set(color, m);
  }
  return m;
}

let nextId = 1;

export class Projectile {
  readonly id = nextId++;
  x: number;
  y: number;
  z: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  fromPlayer: boolean;
  color: number;
  mesh: THREE.Mesh;
  life = 6;
  dead = false;

  constructor(s: ProjectileSpawn, game: Game) {
    this.x = this.px = s.x;
    this.y = this.py = s.y;
    this.z = this.pz = s.z;
    this.vx = s.vx;
    this.vy = s.vy;
    this.vz = s.vz;
    this.damage = s.damage;
    this.fromPlayer = s.fromPlayer;
    this.color = s.color;
    this.mesh = new THREE.Mesh(geo, matFor(s.color));
    this.mesh.position.set(s.x, s.y, s.z);
    game.scene.add(this.mesh);
  }

  update(dt: number, game: Game): void {
    if (this.dead) return;
    this.px = this.x;
    this.py = this.y;
    this.pz = this.z;
    this.life -= dt;
    if (this.life <= 0) {
      this.explode(game, false);
      return;
    }
    const step = Math.hypot(this.vx, this.vy, this.vz) * dt;
    // wall collision along this tick's segment
    const wall = castRay(game.level, this.x, this.y, this.z, this.vx, this.vy, this.vz, step);
    if (wall) {
      this.x += (this.vx / (step / dt)) * (wall.dist / (step || 1e-9)) * dt;
      this.z += (this.vz / (step / dt)) * (wall.dist / (step || 1e-9)) * dt;
      this.explode(game, true);
      return;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;

    // body collision
    if (this.fromPlayer) {
      for (const e of game.enemies) {
        if (!e.alive) continue;
        const dy = this.y - (e.y + e.def.height * 0.5);
        if (Math.hypot(this.x - e.x, this.z - e.z) < e.def.radius + 0.15 && Math.abs(dy) < e.def.height * 0.62) {
          e.hit(this.damage, game);
          game.particles.burst(this.x, this.y, this.z, {
            count: 14, color: [0x8f0f0f, 0x400505], speed: 3.2, life: 0.5, size: 0.4, gravity: 7,
          });
          this.explode(game, false);
          return;
        }
      }
    } else {
      for (const t of game.getTargets()) {
        if (Math.hypot(this.x - t.x, this.z - t.z) < 0.5 && this.y > t.y && this.y < t.y + 1.8) {
          game.attackTarget(t, this.damage);
          this.explode(game, false);
          return;
        }
      }
    }
  }

  private explode(game: Game, onWall: boolean): void {
    this.dead = true;
    game.scene.remove(this.mesh);
    sfx.explode(game.spatialFor(this.x, this.z));
    game.particles.burst(this.x, this.y, this.z, {
      count: onWall ? 16 : 10,
      color: [this.color, 0xffdd88],
      speed: 4,
      life: 0.4,
      size: 0.5,
      gravity: 2,
      drag: 3,
    });
  }

  syncRender(alpha: number): void {
    const lerp = (a: number, b: number) => a + (b - a) * alpha;
    this.mesh.position.set(lerp(this.px, this.x), lerp(this.py, this.y), lerp(this.pz, this.z));
  }
}

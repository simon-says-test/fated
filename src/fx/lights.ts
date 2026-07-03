/**
 * Dynamic light pool: the generator can emit dozens of light spawns, but forward
 * rendering wants few point lights — each frame the pool binds to the nearest spawns.
 */

import * as THREE from 'three';
import type { LightSpawn } from '../world/level';

const POOL_SIZE = 10;
const MAX_DIST = 34;

export class LightManager {
  private pool: THREE.PointLight[] = [];
  private spawns: LightSpawn[] = [];

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < POOL_SIZE; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 18, 1.6);
      l.visible = false;
      scene.add(l);
      this.pool.push(l);
    }
  }

  setSpawns(spawns: LightSpawn[]): void {
    this.spawns = spawns;
  }

  update(camX: number, camZ: number, time: number): void {
    const nearest = this.spawns
      .map((s) => ({ s, d2: (s.x - camX) ** 2 + (s.z - camZ) ** 2 }))
      .filter((e) => e.d2 < MAX_DIST * MAX_DIST)
      .sort((a, b) => a.d2 - b.d2)
      .slice(0, POOL_SIZE);
    for (let i = 0; i < this.pool.length; i++) {
      const l = this.pool[i];
      const e = nearest[i];
      if (!e) {
        l.visible = false;
        continue;
      }
      l.visible = true;
      l.position.set(e.s.x, e.s.y, e.s.z);
      l.color.setHex(e.s.color);
      let intensity = e.s.intensity;
      if (e.s.flicker) {
        // cheap deterministic flicker: layered sines with per-light phase
        const ph = e.s.x * 12.9898 + e.s.z * 78.233;
        intensity *= 0.72 + 0.28 * (0.6 * Math.sin(time * 11 + ph) + 0.4 * Math.sin(time * 23 + ph * 1.7)) ** 2;
      }
      // fade lights near the cull edge so they don't pop
      intensity *= 1 - Math.max(0, Math.sqrt(e.d2) - (MAX_DIST - 8)) / 8;
      l.intensity = Math.max(0, intensity);
    }
  }
}

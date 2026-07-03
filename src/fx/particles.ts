/** Pooled GPU particle system: one THREE.Points, additive, CPU-simulated. */

import * as THREE from 'three';

const MAX = 4096;

export interface BurstOptions {
  count: number;
  color: number | [number, number]; // single color or [from, to] gradient per particle
  speed: number;
  spread?: number; // 0..1, portion of speed applied as random jitter (default 1 = omni)
  dir?: [number, number, number]; // base direction (normalized-ish)
  life?: number; // seconds
  size?: number;
  gravity?: number;
  drag?: number;
}

export class Particles {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private vel = new Float32Array(MAX * 3);
  private col: Float32Array;
  private life = new Float32Array(MAX);
  private maxLife = new Float32Array(MAX);
  private grav = new Float32Array(MAX);
  private drag = new Float32Array(MAX);
  private sizes: Float32Array;
  private baseSize = new Float32Array(MAX);
  private cursor = 0;
  private geo: THREE.BufferGeometry;

  constructor() {
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 3);
    this.sizes = new Float32Array(MAX);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.geo.setAttribute('psize', new THREE.BufferAttribute(this.sizes, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float psize;
        varying vec3 vColor;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = psize * (220.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.4, d);
          gl_FragColor = vec4(vColor, a);
        }`,
      vertexColors: true,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.life.fill(0);
  }

  burst(x: number, y: number, z: number, o: BurstOptions): void {
    const c1 = new THREE.Color(typeof o.color === 'number' ? o.color : o.color[0]);
    const c2 = new THREE.Color(typeof o.color === 'number' ? o.color : o.color[1]);
    const spread = o.spread ?? 1;
    const [dx, dy, dz] = o.dir ?? [0, 0, 0];
    for (let n = 0; n < o.count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % MAX;
      this.pos[i * 3] = x;
      this.pos[i * 3 + 1] = y;
      this.pos[i * 3 + 2] = z;
      // random unit-ish vector
      const rx = Math.random() * 2 - 1;
      const ry = Math.random() * 2 - 1;
      const rz = Math.random() * 2 - 1;
      const rl = Math.hypot(rx, ry, rz) || 1;
      this.vel[i * 3] = (dx + (rx / rl) * spread) * o.speed;
      this.vel[i * 3 + 1] = (dy + (ry / rl) * spread) * o.speed;
      this.vel[i * 3 + 2] = (dz + (rz / rl) * spread) * o.speed;
      const t = Math.random();
      const c = c1.clone().lerp(c2, t);
      this.col[i * 3] = c.r;
      this.col[i * 3 + 1] = c.g;
      this.col[i * 3 + 2] = c.b;
      this.maxLife[i] = this.life[i] = (o.life ?? 0.6) * (0.6 + Math.random() * 0.8);
      this.grav[i] = o.gravity ?? 6;
      this.drag[i] = o.drag ?? 1.5;
      this.baseSize[i] = (o.size ?? 0.55) * (0.7 + Math.random() * 0.6);
    }
  }

  update(dt: number): void {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) {
        this.sizes[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const f = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i * 3] *= f;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * f - this.grav[i] * dt;
      this.vel[i * 3 + 2] *= f;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.sizes[i] = this.baseSize[i] * Math.max(0, this.life[i] / this.maxLife[i]);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.attributes.psize.needsUpdate = true;
  }
}

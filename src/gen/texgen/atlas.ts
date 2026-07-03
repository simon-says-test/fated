/** Turns painted surface buffers into three.js texture sets, one per theme. */

import * as THREE from 'three';
import { hashSeed, mulberry32 } from '../../core/rng';
import { Theme } from '../../world/level';
import {
  doorSurface,
  hellCeil,
  hellFloor,
  hellWall,
  techCeil,
  techFloor,
  techWall,
  type SurfaceBuffers,
} from './surfaces';

export interface SurfaceTex {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  emissiveMap: THREE.Texture | null;
  roughness: number;
  metalness: number;
}

export interface LevelTextures {
  wall: SurfaceTex[]; // indexed by Theme
  floor: SurfaceTex[];
  ceil: SurfaceTex[];
  door: SurfaceTex;
  doorRed: SurfaceTex;
  doorBlue: SurfaceTex;
  dispose: () => void;
}

function toCanvas(data: Uint8ClampedArray, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const img = new ImageData(size, size);
  img.data.set(data);
  c.getContext('2d')!.putImageData(img, 0, 0);
  return c;
}

/** Sobel over the (tiling) height field -> tangent-space normal map. */
function heightToNormal(height: Float32Array, size: number, strength = 1.3): HTMLCanvasElement {
  const out = new Uint8ClampedArray(size * size * 4);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      out[i] = (-dx * inv * 0.5 + 0.5) * 255;
      out[i + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      out[i + 2] = (inv * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return toCanvas(out, size);
}

function makeTex(canvas: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function build(buf: SurfaceBuffers, roughness: number, metalness: number): SurfaceTex {
  const hasGlow = buf.emissive !== null && buf.emissive.some((v, i) => i % 4 !== 3 && v > 8);
  return {
    map: makeTex(toCanvas(buf.albedo, buf.size), true),
    normalMap: makeTex(heightToNormal(buf.height, buf.size), false),
    emissiveMap: hasGlow ? makeTex(toCanvas(buf.emissive!, buf.size), true) : null,
    roughness,
    metalness,
  };
}

export function generateLevelTextures(seed: string): LevelTextures {
  const rng = mulberry32(hashSeed(`tex:${seed}`));
  const wall: SurfaceTex[] = [];
  const floor: SurfaceTex[] = [];
  const ceil: SurfaceTex[] = [];
  wall[Theme.Tech] = build(techWall(rng), 0.7, 0.3);
  floor[Theme.Tech] = build(techFloor(rng), 0.8, 0.2);
  ceil[Theme.Tech] = build(techCeil(rng), 0.85, 0.15);
  wall[Theme.Hell] = build(hellWall(rng), 0.92, 0.02);
  floor[Theme.Hell] = build(hellFloor(rng), 0.9, 0.02);
  ceil[Theme.Hell] = build(hellCeil(rng), 0.95, 0.02);
  // lava floors use an animated shader; walls/ceilings around lava reuse hell surfaces
  wall[Theme.Lava] = wall[Theme.Hell];
  floor[Theme.Lava] = floor[Theme.Hell];
  ceil[Theme.Lava] = ceil[Theme.Hell];

  const door = build(doorSurface(rng, null), 0.5, 0.6);
  const doorRed = build(doorSurface(rng, [1, 0.12, 0.1]), 0.5, 0.6);
  const doorBlue = build(doorSurface(rng, [0.15, 0.4, 1]), 0.5, 0.6);

  const all = [...wall, ...floor, ...ceil, door, doorRed, doorBlue];
  return {
    wall,
    floor,
    ceil,
    door,
    doorRed,
    doorBlue,
    dispose: () => {
      for (const s of new Set(all)) {
        s.map.dispose();
        s.normalMap.dispose();
        s.emissiveMap?.dispose();
      }
    },
  };
}

/**
 * Per-pixel surface painters. Each returns albedo/height/emissive buffers that
 * atlas.ts converts into three.js textures (normal map derived from height).
 *
 * Painters take (u,v) in [0,1) and must tile seamlessly.
 */

import type { Rng } from '../../core/rng';
import { hash2, makeFbm, makeRidged } from './noise';

export interface SurfaceBuffers {
  size: number;
  albedo: Uint8ClampedArray; // rgba
  height: Float32Array; // 0..1
  emissive: Uint8ClampedArray | null; // rgba, null if surface never glows
}

type Pixel = { r: number; g: number; b: number; h: number; er: number; eg: number; eb: number };

function paint(size: number, glow: boolean, fn: (u: number, v: number, out: Pixel) => void): SurfaceBuffers {
  const albedo = new Uint8ClampedArray(size * size * 4);
  const height = new Float32Array(size * size);
  const emissive = glow ? new Uint8ClampedArray(size * size * 4) : null;
  const px: Pixel = { r: 0, g: 0, b: 0, h: 0, er: 0, eg: 0, eb: 0 };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      px.er = px.eg = px.eb = 0;
      fn(x / size, y / size, px);
      const i = (y * size + x) * 4;
      albedo[i] = px.r * 255;
      albedo[i + 1] = px.g * 255;
      albedo[i + 2] = px.b * 255;
      albedo[i + 3] = 255;
      height[y * size + x] = px.h;
      if (emissive) {
        emissive[i] = px.er * 255;
        emissive[i + 1] = px.eg * 255;
        emissive[i + 2] = px.eb * 255;
        emissive[i + 3] = 255;
      }
    }
  }
  return { size, albedo, height, emissive };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (a: number, b: number, t: number) => {
  const x = clamp01((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};

/** distance to nearest tile edge in tile-local coords (0 at edge, 0.5 at center) */
const edgeDist = (t: number) => Math.min(t, 1 - t);

// ---------------------------------------------------------------- tech theme

export function techWall(rng: Rng, size = 512): SurfaceBuffers {
  const grime = makeFbm(rng, 8, 4);
  const scratch = makeRidged(rng, 16, 3);
  const seed = Math.floor(rng() * 1e9);
  const COLS = 3;
  const ROWS = 3;
  return paint(size, true, (u, v, o) => {
    const pu = u * COLS;
    const pv = v * ROWS;
    const cx = Math.floor(pu);
    const cy = Math.floor(pv);
    const lu = pu - cx;
    const lv = pv - cy;
    const ed = Math.min(edgeDist(lu) * COLS, edgeDist(lv) * ROWS) / COLS; // ~world-uniform
    const bevel = smoothstep(0, 0.05, ed);
    const groove = 1 - smoothstep(0.008, 0.02, ed);

    const panelTint = hash2(cx, cy, seed) * 0.14 - 0.07;
    const g = grime(u * 8, v * 8);
    const s = Math.pow(scratch(u * 16, v * 16), 12) * 0.05;

    let base = 0.3 + panelTint - g * 0.1 + s;
    base *= 0.55 + bevel * 0.45;
    o.r = base * 0.97;
    o.g = base * 0.99;
    o.b = base * 1.04;
    o.h = bevel * 0.85 + g * 0.15;

    // rivets near panel corners
    const rd = Math.hypot(edgeDist(lu) - 0.07, edgeDist(lv) - 0.07);
    if (rd < 0.035) {
      const r = 1 - rd / 0.035;
      o.h = clamp01(o.h + r * 0.5);
      o.r += 0.06 * r;
      o.g += 0.06 * r;
      o.b += 0.06 * r;
    }

    // the occasional panel carries a thin glowing status strip
    if (hash2(cx, cy, seed ^ 0x5f5f) < 0.06) {
      const strip = smoothstep(0.045, 0.03, Math.abs(lv - 0.5)) * smoothstep(0.12, 0.2, edgeDist(lu));
      if (strip > 0) {
        o.er = 0.15 * strip;
        o.eg = 0.55 * strip;
        o.eb = 0.62 * strip;
        o.r += strip * 0.06;
        o.g += strip * 0.18;
        o.b += strip * 0.2;
      }
    }
    if (groove > 0) o.h *= 1 - groove * 0.9;
  });
}

export function techFloor(rng: Rng, size = 512): SurfaceBuffers {
  const grime = makeFbm(rng, 8, 5);
  const seed = Math.floor(rng() * 1e9);
  const N = 2; // 2x2 plates per tile
  return paint(size, false, (u, v, o) => {
    const pu = u * N;
    const pv = v * N;
    const cx = Math.floor(pu);
    const cy = Math.floor(pv);
    const ed = Math.min(edgeDist(pu - cx), edgeDist(pv - cy));
    const groove = 1 - smoothstep(0.01, 0.035, ed);
    const g = grime(u * 8, v * 8);
    const tint = hash2(cx, cy, seed) * 0.08;
    let base = 0.24 + tint - g * 0.12;
    base *= 1 - groove * 0.55;
    o.r = base * 0.98;
    o.g = base;
    o.b = base * 1.02;
    o.h = (1 - groove) * 0.6 + g * 0.15;
    // wear speckles
    if (hash2(Math.floor(u * size), Math.floor(v * size), seed ^ 77) > 0.995) {
      o.r += 0.08;
      o.g += 0.08;
      o.b += 0.08;
    }
  });
}

export function techCeil(rng: Rng, size = 512): SurfaceBuffers {
  const grime = makeFbm(rng, 8, 4);
  const seed = Math.floor(rng() * 1e9);
  const N = 4;
  return paint(size, true, (u, v, o) => {
    const pu = u * N;
    const pv = v * N;
    const cx = Math.floor(pu);
    const cy = Math.floor(pv);
    const ed = Math.min(edgeDist(pu - cx), edgeDist(pv - cy));
    const groove = 1 - smoothstep(0.01, 0.04, ed);
    const g = grime(u * 8, v * 8);
    let base = 0.16 - g * 0.06;
    base *= 1 - groove * 0.5;
    o.r = base;
    o.g = base * 1.02;
    o.b = base * 1.12;
    o.h = (1 - groove) * 0.5;
    // occasional recessed light panel
    if (hash2(cx, cy, seed) < 0.05) {
      const lu = pu - cx;
      const lv = pv - cy;
      const inPanel = smoothstep(0.24, 0.21, Math.abs(lu - 0.5)) * smoothstep(0.24, 0.21, Math.abs(lv - 0.5));
      o.er = inPanel * 0.55;
      o.eg = inPanel * 0.58;
      o.eb = inPanel * 0.62;
      o.r += inPanel * 0.3;
      o.g += inPanel * 0.3;
      o.b += inPanel * 0.3;
    }
  });
}

// ---------------------------------------------------------------- hell theme

export function hellWall(rng: Rng, size = 512): SurfaceBuffers {
  const mottle = makeFbm(rng, 8, 5);
  const crack = makeRidged(rng, 8, 4);
  const seed = Math.floor(rng() * 1e9);
  const COLS = 4;
  const ROWS = 6;
  return paint(size, false, (u, v, o) => {
    const row = Math.floor(v * ROWS);
    const offs = (row & 1) * 0.5;
    const bu = u * COLS + offs;
    const bx = Math.floor(bu);
    const lu = bu - bx;
    const lv = v * ROWS - row;
    const mortar = 1 - smoothstep(0.02, 0.07, Math.min(edgeDist(lu) / 1.4, edgeDist(lv)));
    const m = mottle(u * 8, v * 8);
    const brickVar = hash2(bx, row, seed) * 0.2;
    const c = Math.pow(crack(u * 8, v * 8), 14);

    let base = 0.3 + brickVar - m * 0.18 - c * 0.6;
    base *= 1 - mortar * 0.65;
    o.r = base * 1.15;
    o.g = base * 0.62;
    o.b = base * 0.5;
    o.h = (1 - mortar) * (0.55 + m * 0.3) - c * 0.3;
  });
}

export function hellFloor(rng: Rng, size = 512): SurfaceBuffers {
  const rock = makeFbm(rng, 8, 5);
  const vein = makeRidged(rng, 6, 4);
  return paint(size, true, (u, v, o) => {
    const m = rock(u * 8, v * 8);
    // ridged noise plateaus near 1; window just the crest so veins stay thin lines
    const glow = smoothstep(0.965, 0.995, vein(u * 6, v * 6));
    let base = 0.16 + m * 0.14 - glow * 0.1;
    o.r = base * 1.1;
    o.g = base * 0.72;
    o.b = base * 0.6;
    o.h = m * 0.8 - glow * 0.5;
    // molten veins in the cracks
    o.er = glow * 1.0;
    o.eg = glow * 0.32;
    o.eb = glow * 0.05;
    o.r += glow * 0.5;
    o.g += glow * 0.15;
  });
}

export function hellCeil(rng: Rng, size = 512): SurfaceBuffers {
  const rock = makeFbm(rng, 8, 5);
  return paint(size, false, (u, v, o) => {
    const m = rock(u * 8, v * 8);
    const base = 0.1 + m * 0.1;
    o.r = base * 1.05;
    o.g = base * 0.7;
    o.b = base * 0.62;
    o.h = m;
  });
}

// ------------------------------------------------------------------- doors

export function doorSurface(rng: Rng, accent: [number, number, number] | null, size = 256): SurfaceBuffers {
  const grime = makeFbm(rng, 8, 4);
  return paint(size, true, (u, v, o) => {
    const g = grime(u * 8, v * 8);
    // horizontal slabs
    const slab = Math.abs(((v * 5) % 1) - 0.5);
    const groove = 1 - smoothstep(0.04, 0.1, slab);
    let base = 0.24 - g * 0.1;
    base *= 1 - groove * 0.5;
    o.r = base;
    o.g = base * 0.98;
    o.b = base * 1.02;
    o.h = (1 - groove) * 0.7 + g * 0.1;
    // center warning chevrons
    const band = smoothstep(0.1, 0.08, Math.abs(v - 0.5));
    if (band > 0) {
      const stripe = ((u * 10 + v * 4) % 1) < 0.5 ? 1 : 0;
      const [ar, ag, ab] = accent ?? [0.85, 0.7, 0.1];
      o.r = o.r * (1 - band) + (stripe ? ar : 0.08) * band;
      o.g = o.g * (1 - band) + (stripe ? ag : 0.08) * band;
      o.b = o.b * (1 - band) + (stripe ? ab : 0.08) * band;
      if (accent && stripe) {
        o.er = ar * 0.7;
        o.eg = ag * 0.7;
        o.eb = ab * 0.7;
      }
    }
  });
}

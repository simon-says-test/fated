/** Seamlessly tiling value noise + fBm for texture synthesis. */

import type { Rng } from '../../core/rng';

export type Noise2D = (x: number, y: number) => number;

/**
 * Tileable value noise: lattice wraps at `period`, so sampling
 * n(u * period, v * period) over u,v in [0,1) tiles perfectly.
 */
export function makeValueNoise(rng: Rng, period: number): Noise2D {
  const table = new Float32Array(period * period);
  for (let i = 0; i < table.length; i++) table[i] = rng();
  const lat = (x: number, y: number) => table[((y % period + period) % period) * period + ((x % period + period) % period)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const tx = smooth(x - xi);
    const ty = smooth(y - yi);
    const a = lat(xi, yi);
    const b = lat(xi + 1, yi);
    const c = lat(xi, yi + 1);
    const d = lat(xi + 1, yi + 1);
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
}

/** Tileable fractal brownian motion in [0,1]. Sample with coords in [0, basePeriod). */
export function makeFbm(rng: Rng, basePeriod: number, octaves = 4): Noise2D {
  const layers: Noise2D[] = [];
  for (let o = 0; o < octaves; o++) layers.push(makeValueNoise(rng, basePeriod << o));
  return (x, y) => {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += layers[o](x * (1 << o), y * (1 << o)) * amp;
      norm += amp;
      amp *= 0.5;
    }
    return sum / norm;
  };
}

/** Ridged variant: sharp creases near 1, good for cracks and veins. */
export function makeRidged(rng: Rng, basePeriod: number, octaves = 4): Noise2D {
  const fbm = makeFbm(rng, basePeriod, octaves);
  return (x, y) => 1 - Math.abs(fbm(x, y) * 2 - 1);
}

/** Deterministic 2D integer hash in [0,1) for per-brick / per-panel variation. */
export function hash2(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

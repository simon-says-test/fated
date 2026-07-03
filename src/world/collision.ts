/** 2D circle-vs-grid collision and grid raycasts. Movement is Doom-style: XZ plane + floor heights. */

import { CELL_SIZE, LevelData, cellAt, isSolid, worldToGrid, type Cell } from './level';

export const STEP_HEIGHT = 0.55; // max climbable ledge
export const BODY_HEIGHT = 1.8;

/** Can a body standing at footY walk into this cell? */
function cellWalkable(c: Cell | null, footY: number): boolean {
  if (!c || isSolid(c)) return false;
  if (c.floorH - footY > STEP_HEIGHT) return false; // ledge too tall
  if (c.ceilH - Math.max(c.floorH, footY) < BODY_HEIGHT) return false; // gap too low
  return true;
}

/**
 * Move a circle through the grid, sliding along blocked cell edges.
 * Returns the resolved position.
 */
export function moveCircle(
  level: LevelData,
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius: number,
  footY: number,
): { x: number; z: number } {
  // Substep so fast movement can't tunnel through a cell.
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(dist / (radius * 0.5)));
  let px = x;
  let pz = z;
  for (let i = 0; i < steps; i++) {
    px += dx / steps;
    pz += dz / steps;
    // Resolve against nearby blocked cells (two passes handles corners).
    for (let pass = 0; pass < 2; pass++) {
      const gx0 = worldToGrid(px - radius);
      const gx1 = worldToGrid(px + radius);
      const gz0 = worldToGrid(pz - radius);
      const gz1 = worldToGrid(pz + radius);
      for (let gz = gz0; gz <= gz1; gz++) {
        for (let gx = gx0; gx <= gx1; gx++) {
          if (cellWalkable(cellAt(level, gx, gz), footY)) continue;
          // Closest point on the cell rect to the circle center.
          const cx = Math.max(gx * CELL_SIZE, Math.min(px, (gx + 1) * CELL_SIZE));
          const cz = Math.max(gz * CELL_SIZE, Math.min(pz, (gz + 1) * CELL_SIZE));
          const ox = px - cx;
          const oz = pz - cz;
          const d2 = ox * ox + oz * oz;
          if (d2 >= radius * radius) continue;
          const d = Math.sqrt(d2);
          if (d > 1e-6) {
            const push = (radius - d) / d;
            px += ox * push;
            pz += oz * push;
          } else {
            // Center exactly on the rect edge: push straight back along movement.
            px -= (dx / steps) * 1.01;
            pz -= (dz / steps) * 1.01;
          }
        }
      }
    }
  }
  return { x: px, z: pz };
}

/** Highest floor under a circle footprint (so you stand on ledge edges properly). */
export function floorHeightAt(level: LevelData, x: number, z: number, radius: number, footY: number): number {
  let best = -Infinity;
  const gx0 = worldToGrid(x - radius * 0.7);
  const gx1 = worldToGrid(x + radius * 0.7);
  const gz0 = worldToGrid(z - radius * 0.7);
  const gz1 = worldToGrid(z + radius * 0.7);
  for (let gz = gz0; gz <= gz1; gz++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      const c = cellAt(level, gx, gz);
      if (!c || isSolid(c)) continue;
      if (c.floorH - footY <= STEP_HEIGHT && c.floorH > best) best = c.floorH;
    }
  }
  if (best === -Infinity) {
    const c = cellAt(level, worldToGrid(x), worldToGrid(z));
    best = c && !isSolid(c) ? c.floorH : 0;
  }
  return best;
}

export interface RayHit {
  dist: number;
  gx: number;
  gz: number;
  /** Normal of the wall face hit (axis-aligned). */
  nx: number;
  nz: number;
}

/**
 * DDA raycast through the grid at a given eye height.
 * Hits cells that are solid or whose floor/ceiling blocks the ray's y at that point.
 */
export function castRay(
  level: LevelData,
  x: number,
  y: number,
  z: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxDist: number,
): RayHit | null {
  const len = Math.hypot(dirX, dirZ) || 1e-9;
  const dx = dirX / len;
  const dz = dirZ / len;
  const dyPerXZ = dirY / len; // vertical change per unit of horizontal travel

  let gx = worldToGrid(x);
  let gz = worldToGrid(z);
  const stepX = dx > 0 ? 1 : -1;
  const stepZ = dz > 0 ? 1 : -1;
  const tDeltaX = Math.abs(CELL_SIZE / (dx || 1e-9));
  const tDeltaZ = Math.abs(CELL_SIZE / (dz || 1e-9));
  let tMaxX = dx > 0 ? ((gx + 1) * CELL_SIZE - x) / dx : (gx * CELL_SIZE - x) / dx;
  let tMaxZ = dz > 0 ? ((gz + 1) * CELL_SIZE - z) / dz : (gz * CELL_SIZE - z) / dz;
  if (!isFinite(tMaxX)) tMaxX = Infinity;
  if (!isFinite(tMaxZ)) tMaxZ = Infinity;

  let t = 0;
  for (let i = 0; i < 256 && t < maxDist; i++) {
    let nx = 0;
    let nz = 0;
    if (tMaxX < tMaxZ) {
      t = tMaxX;
      tMaxX += tDeltaX;
      gx += stepX;
      nx = -stepX;
    } else {
      t = tMaxZ;
      tMaxZ += tDeltaZ;
      gz += stepZ;
      nz = -stepZ;
    }
    if (t > maxDist) break;
    const c = cellAt(level, gx, gz);
    const rayY = y + dyPerXZ * t;
    if (!c || isSolid(c) || rayY < c.floorH || rayY > c.ceilH) {
      return { dist: t, gx, gz, nx, nz };
    }
  }
  return null;
}

/** Line of sight between two points at given eye heights. */
export function hasLineOfSight(level: LevelData, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-6) return true;
  const hit = castRay(level, x0, y0, z0, dx, dy, dz, dist);
  return hit === null;
}

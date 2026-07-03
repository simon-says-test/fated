/** Builds render geometry from level data, grouped by surface kind + theme so each gets its material. */

import * as THREE from 'three';
import { CELL_SIZE, LevelData, cellAt, isSolid } from './level';
import type { LevelMaterials, SurfaceKind } from './materials';

const UV_SCALE = 0.5; // texture repeats per world unit

class GeoBuilder {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];

  /** Quad from 4 corners (counter-clockwise seen from the normal side). */
  quad(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    n: [number, number, number],
    uv: [number, number][],
  ): void {
    const base = this.positions.length / 3;
    for (const p of [a, b, c, d]) this.positions.push(...p);
    for (let i = 0; i < 4; i++) this.normals.push(...n);
    for (const t of uv) this.uvs.push(...t);
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setIndex(this.indices);
    return g;
  }
}

export interface LevelMeshes {
  group: THREE.Group;
  dispose: () => void;
}

export function buildLevelMesh(level: LevelData, materials: LevelMaterials): LevelMeshes {
  const builders = new Map<string, GeoBuilder>();
  const builder = (surface: SurfaceKind, theme: number): GeoBuilder => {
    const key = `${surface}:${theme}`;
    let b = builders.get(key);
    if (!b) {
      b = new GeoBuilder();
      builders.set(key, b);
    }
    return b;
  };
  const S = CELL_SIZE;

  // Wall face along one edge of cell (gx,gz), from y0 to y1, facing into the cell.
  const wallFace = (gx: number, gz: number, side: 'n' | 's' | 'e' | 'w', y0: number, y1: number, theme: number) => {
    if (y1 - y0 < 0.01) return;
    const walls = builder('wall', theme);
    const x0 = gx * S;
    const x1 = (gx + 1) * S;
    const z0 = gz * S;
    const z1 = (gz + 1) * S;
    const v = (y: number) => y * UV_SCALE;
    // u runs along the edge in world units so textures tile continuously
    if (side === 'n') {
      walls.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, 1], [
        [x0 * UV_SCALE, v(y0)], [x1 * UV_SCALE, v(y0)], [x1 * UV_SCALE, v(y1)], [x0 * UV_SCALE, v(y1)],
      ]);
    } else if (side === 's') {
      walls.quad([x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [0, 0, -1], [
        [x1 * UV_SCALE, v(y0)], [x0 * UV_SCALE, v(y0)], [x0 * UV_SCALE, v(y1)], [x1 * UV_SCALE, v(y1)],
      ]);
    } else if (side === 'w') {
      walls.quad([x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [1, 0, 0], [
        [z1 * UV_SCALE, v(y0)], [z0 * UV_SCALE, v(y0)], [z0 * UV_SCALE, v(y1)], [z1 * UV_SCALE, v(y1)],
      ]);
    } else {
      walls.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [-1, 0, 0], [
        [z0 * UV_SCALE, v(y0)], [z1 * UV_SCALE, v(y0)], [z1 * UV_SCALE, v(y1)], [z0 * UV_SCALE, v(y1)],
      ]);
    }
  };

  for (let gz = 0; gz < level.h; gz++) {
    for (let gx = 0; gx < level.w; gx++) {
      const c = cellAt(level, gx, gz)!;
      if (isSolid(c)) continue;
      const x0 = gx * S;
      const x1 = (gx + 1) * S;
      const z0 = gz * S;
      const z1 = (gz + 1) * S;
      const u = (w: number) => w * UV_SCALE;

      builder('floor', c.floorTex).quad(
        [x0, c.floorH, z0], [x0, c.floorH, z1], [x1, c.floorH, z1], [x1, c.floorH, z0],
        [0, 1, 0],
        [[u(x0), u(z0)], [u(x0), u(z1)], [u(x1), u(z1)], [u(x1), u(z0)]],
      );
      builder('ceil', c.ceilTex).quad(
        [x0, c.ceilH, z0], [x1, c.ceilH, z0], [x1, c.ceilH, z1], [x0, c.ceilH, z1],
        [0, -1, 0],
        [[u(x0), u(z0)], [u(x1), u(z0)], [u(x1), u(z1)], [u(x0), u(z1)]],
      );

      const neighbors: Array<['n' | 's' | 'e' | 'w', number, number]> = [
        ['n', gx, gz - 1],
        ['s', gx, gz + 1],
        ['w', gx - 1, gz],
        ['e', gx + 1, gz],
      ];
      for (const [side, ngx, ngz] of neighbors) {
        const n = cellAt(level, ngx, ngz);
        if (!n || isSolid(n)) {
          wallFace(gx, gz, side, c.floorH, c.ceilH, c.wallTex);
          continue;
        }
        // lower step (neighbor floor is higher)
        if (n.floorH > c.floorH) wallFace(gx, gz, side, c.floorH, Math.min(n.floorH, c.ceilH), c.wallTex);
        // upper lip (neighbor ceiling is lower)
        if (n.ceilH < c.ceilH) wallFace(gx, gz, side, Math.max(n.ceilH, c.floorH), c.ceilH, c.wallTex);
      }
    }
  }

  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  for (const [key, b] of builders) {
    const [surface, themeStr] = key.split(':') as [SurfaceKind, string];
    const geo = b.build();
    geos.push(geo);
    const mesh = new THREE.Mesh(geo, materials.get(surface, parseInt(themeStr, 10)));
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return {
    group,
    dispose: () => geos.forEach((g) => g.dispose()),
  };
}

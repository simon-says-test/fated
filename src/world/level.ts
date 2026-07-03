/** Doom-style sector grid: each cell has a floor and ceiling height. Solid = no gap. */

export const CELL_SIZE = 2; // world units (meters) per grid cell

export const enum CellFlags {
  None = 0,
  Door = 1 << 0,
  Lava = 1 << 1,
  Exit = 1 << 2,
  Secret = 1 << 3,
  LockedRed = 1 << 4,
  LockedBlue = 1 << 5,
  LockedYellow = 1 << 6,
}

export interface Cell {
  floorH: number;
  ceilH: number; // ceilH <= floorH means solid
  wallTex: number;
  floorTex: number;
  ceilTex: number;
  flags: CellFlags;
}

export const enum Theme {
  Tech = 0,
  Hell = 1,
  Lava = 2,
}

export interface Spawn {
  x: number; // world coords
  z: number;
  angle: number; // yaw radians
}

export type ItemType =
  | 'health'
  | 'armor'
  | 'ammo_shell'
  | 'ammo_cell'
  | 'shotgun'
  | 'plasma'
  | 'key_red'
  | 'key_blue';

export type EnemyType = 'rusher' | 'grunt' | 'caster' | 'boss';

export interface ItemSpawn {
  type: ItemType;
  x: number;
  z: number;
}

export interface EnemySpawn {
  type: EnemyType;
  x: number;
  z: number;
}

export interface LightSpawn {
  x: number;
  y: number;
  z: number;
  color: number;
  intensity: number;
  flicker: boolean;
}

export interface LevelData {
  w: number;
  h: number;
  cells: Cell[];
  spawn: Spawn;
  items: ItemSpawn[];
  enemies: EnemySpawn[];
  lights: LightSpawn[];
  exit: { x: number; z: number } | null;
}

export function makeSolidCell(): Cell {
  return { floorH: 0, ceilH: 0, wallTex: 0, floorTex: 0, ceilTex: 0, flags: CellFlags.None };
}

export function isSolid(c: Cell): boolean {
  return c.ceilH - c.floorH <= 0.01;
}

export function cellAt(level: LevelData, gx: number, gz: number): Cell | null {
  if (gx < 0 || gz < 0 || gx >= level.w || gz >= level.h) return null;
  return level.cells[gz * level.w + gx];
}

/** Cell under a world-space position; out of bounds reads as solid. */
export function cellAtWorld(level: LevelData, x: number, z: number): Cell | null {
  return cellAt(level, Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE));
}

export function worldToGrid(v: number): number {
  return Math.floor(v / CELL_SIZE);
}

export function gridCenter(g: number): number {
  return (g + 0.5) * CELL_SIZE;
}

/**
 * Parse an ASCII map for testing/authored layouts.
 *   '#' solid, '.' floor 0, '1'-'9' floor raised n*0.4, 'S' spawn, 'X' exit, '~' lava pit
 */
export function parseAsciiLevel(rows: string[]): LevelData {
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const cells: Cell[] = [];
  const spawn: Spawn = { x: CELL_SIZE * 1.5, z: CELL_SIZE * 1.5, angle: 0 };
  const CEIL = 3.2;
  for (let z = 0; z < h; z++) {
    for (let x = 0; x < w; x++) {
      const ch = rows[z][x] ?? '#';
      const c = makeSolidCell();
      if (ch !== '#') {
        c.ceilH = CEIL;
        if (ch >= '1' && ch <= '9') c.floorH = (ch.charCodeAt(0) - 48) * 0.4;
        if (ch === '~') {
          c.floorH = -0.6;
          c.flags |= CellFlags.Lava;
        }
        if (ch === 'S') {
          spawn.x = gridCenter(x);
          spawn.z = gridCenter(z);
        }
        if (ch === 'X') c.flags |= CellFlags.Exit;
      }
      cells.push(c);
    }
  }
  return { w, h, cells, spawn, items: [], enemies: [], lights: [], exit: null };
}

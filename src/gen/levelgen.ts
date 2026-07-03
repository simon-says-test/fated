/**
 * Procedural level generator. One seed + level index => identical level everywhere
 * (multiplayer peers regenerate geometry locally from the seed).
 *
 * Pipeline: rooms -> MST corridors (+loop edges) -> stair-stepped floors -> themes
 * -> exit/keys/locks -> lava & secrets -> lights -> enemy/item population.
 */

import { hashSeed, mulberry32, pick, randInt, shuffle, type Rng } from '../core/rng';
import {
  CELL_SIZE,
  CellFlags,
  Theme,
  gridCenter,
  isSolid,
  makeSolidCell,
  type Cell,
  type EnemySpawn,
  type EnemyType,
  type ItemSpawn,
  type LevelData,
  type LightSpawn,
} from '../world/level';
import { STEP_HEIGHT } from '../world/collision';

export interface Room {
  x0: number;
  z0: number;
  x1: number; // exclusive
  z1: number;
  floorH: number;
  ceilH: number;
  theme: Theme;
  secret: boolean;
}

export interface GeneratedLevel extends LevelData {
  rooms: Room[];
  levelIndex: number;
}

export interface GenOptions {
  seed: string;
  levelIndex: number; // 0-based; final level = FINAL_LEVEL
  playerCount?: number;
}

export const RUN_LEVELS = 5;
export const FINAL_LEVEL = RUN_LEVELS - 1;

interface Edge {
  a: number;
  b: number;
  dist: number;
  tree: boolean;
  path: number[]; // carved corridor cell indices, in walk order a->b
  doorCell: number; // cell index of the door candidate, -1 if none
}

const FLOOR_STEP = 0.25;

export function generateLevel(opts: GenOptions): GeneratedLevel {
  const playerCount = Math.max(1, opts.playerCount ?? 1);
  // Retry with a perturbed seed if validation fails (still fully deterministic).
  for (let attempt = 0; attempt < 10; attempt++) {
    const rng = mulberry32(hashSeed(`${opts.seed}:${opts.levelIndex}:${attempt}`));
    const level = tryGenerate(rng, opts.levelIndex, playerCount);
    if (level) return level;
  }
  throw new Error(`level generation failed for seed ${opts.seed}:${opts.levelIndex}`);
}

function tryGenerate(rng: Rng, levelIndex: number, playerCount: number): GeneratedLevel | null {
  const size = Math.min(34 + levelIndex * 7, 64);
  const w = size;
  const h = size;
  const cells: Cell[] = Array.from({ length: w * h }, makeSolidCell);
  const idx = (x: number, z: number) => z * w + x;

  // --- 1. place rooms ---
  const rooms: Room[] = [];
  const hellChance = Math.min(0.15 + levelIndex * 0.2, 0.85);
  const targetRooms = 7 + levelIndex * 2;
  for (let tries = 0; tries < 220 && rooms.length < targetRooms; tries++) {
    const rw = randInt(rng, 4, 9);
    const rh = randInt(rng, 4, 9);
    const x0 = randInt(rng, 2, w - rw - 2);
    const z0 = randInt(rng, 2, h - rh - 2);
    const cand: Room = {
      x0,
      z0,
      x1: x0 + rw,
      z1: z0 + rh,
      floorH: pick(rng, [0, 0, 0, 0.5, 0.5, 1, -0.5]),
      ceilH: 0,
      theme: rng() < hellChance ? Theme.Hell : Theme.Tech,
      secret: false,
    };
    cand.ceilH = cand.floorH + 2.8 + rng() * 1.6;
    const clear = rooms.every(
      (r) => cand.x1 + 1 < r.x0 || r.x1 + 1 < cand.x0 || cand.z1 + 1 < r.z0 || r.z1 + 1 < cand.z0,
    );
    if (clear) rooms.push(cand);
  }
  if (rooms.length < 4) return null;

  const center = (r: Room) => ({ x: (r.x0 + r.x1) >> 1, z: (r.z0 + r.z1) >> 1 });

  // --- 2. carve rooms ---
  for (const r of rooms) {
    for (let z = r.z0; z < r.z1; z++) {
      for (let x = r.x0; x < r.x1; x++) {
        const c = cells[idx(x, z)];
        c.floorH = r.floorH;
        c.ceilH = r.ceilH;
        c.floorTex = c.ceilTex = c.wallTex = r.theme;
      }
    }
  }

  // --- 3. connect rooms: MST + a few loop edges ---
  const edges: Edge[] = [];
  for (let a = 0; a < rooms.length; a++) {
    for (let b = a + 1; b < rooms.length; b++) {
      const ca = center(rooms[a]);
      const cb = center(rooms[b]);
      edges.push({ a, b, dist: Math.hypot(ca.x - cb.x, ca.z - cb.z), tree: false, path: [], doorCell: -1 });
    }
  }
  edges.sort((e1, e2) => e1.dist - e2.dist);
  const parent = rooms.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const carved: Edge[] = [];
  for (const e of edges) {
    if (find(e.a) !== find(e.b)) {
      parent[find(e.a)] = find(e.b);
      e.tree = true;
      carved.push(e);
    }
  }
  // loop edges: shortest non-tree edges, ~1 per 4 rooms
  const extra = edges.filter((e) => !e.tree).slice(0, Math.max(1, rooms.length >> 2));
  carved.push(...extra);

  // --- 4. carve corridors with stair-stepped floors ---
  for (const e of carved) {
    const a = rooms[e.a];
    const b = rooms[e.b];
    const ca = center(a);
    const cb = center(b);
    // L-shaped path, elbow order randomized
    const pts: Array<{ x: number; z: number }> = [];
    const pushLine = (x0: number, z0: number, x1: number, z1: number) => {
      const dx = Math.sign(x1 - x0);
      const dz = Math.sign(z1 - z0);
      let x = x0;
      let z = z0;
      pts.push({ x, z });
      while (x !== x1 || z !== z1) {
        if (x !== x1) x += dx;
        else z += dz;
        pts.push({ x, z });
      }
    };
    if (rng() < 0.5) {
      pushLine(ca.x, ca.z, cb.x, ca.z);
      pushLine(cb.x, ca.z, cb.x, cb.z);
    } else {
      pushLine(ca.x, ca.z, ca.x, cb.z);
      pushLine(ca.x, cb.z, cb.x, cb.z);
    }
    // interpolate floor a->b, quantized so each step is climbable
    const n = pts.length;
    const theme = rng() < 0.5 ? a.theme : b.theme;
    for (let i = 0; i < n; i++) {
      const { x, z } = pts[i];
      if (x < 1 || z < 1 || x >= w - 1 || z >= h - 1) continue;
      const t = n > 1 ? i / (n - 1) : 0;
      const f = Math.round((a.floorH + (b.floorH - a.floorH) * t) / FLOOR_STEP) * FLOOR_STEP;
      const c = cells[idx(x, z)];
      if (isSolid(c)) {
        c.floorH = f;
        c.ceilH = f + 2.6;
        c.floorTex = c.ceilTex = c.wallTex = theme;
        e.path.push(idx(x, z));
      } else {
        e.path.push(idx(x, z));
      }
    }
  }

  // --- 4b. drop edges whose corridor is physically broken ---
  // Corridors that cross earlier geometry at an incompatible height leave an
  // unwalkable seam; the room graph must not rely on them (locks would be unsound).
  const walkableEdge = (e: Edge): boolean => {
    if (e.path.length === 0) return false;
    for (let i = 1; i < e.path.length; i++) {
      const a = cells[e.path[i - 1]];
      const b = cells[e.path[i]];
      if (isSolid(a) || isSolid(b)) return false;
      if (Math.abs(a.floorH - b.floorH) > STEP_HEIGHT) return false;
      // adjacent path cells can be diagonal-ish only if the L-elbow repeated a cell; enforce adjacency
      const ax = e.path[i - 1] % w;
      const az = Math.floor(e.path[i - 1] / w);
      const bx = e.path[i] % w;
      const bz = Math.floor(e.path[i] / w);
      if (Math.abs(ax - bx) + Math.abs(az - bz) > 1) return false;
    }
    return true;
  };
  const validEdges = carved.filter(walkableEdge);
  {
    // full connectivity over valid edges only, else retry with a new attempt
    const par2 = rooms.map((_, i) => i);
    const find2 = (i: number): number => (par2[i] === i ? i : (par2[i] = find2(par2[i])));
    for (const e of validEdges) par2[find2(e.a)] = find2(e.b);
    const root = find2(0);
    if (rooms.some((_, i) => find2(i) !== root)) return null;
  }

  // --- 4c. door candidates: corridor-only cells used by exactly ONE edge ---
  const pathUse = new Map<number, number>();
  for (const e of validEdges) {
    for (const ci of e.path) pathUse.set(ci, (pathUse.get(ci) ?? 0) + 1);
  }
  for (const e of validEdges) {
    for (const ci of e.path) {
      const x = ci % w;
      const z = Math.floor(ci / w);
      const inRoom = rooms.some((r) => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1);
      if (!inRoom && pathUse.get(ci) === 1) {
        e.doorCell = ci;
        break;
      }
    }
  }

  // --- 5. spawn + exit rooms (farthest apart over the room graph) ---
  const bfsDist = (from: number, blocked?: Edge): number[] => {
    const dist = rooms.map(() => -1);
    dist[from] = 0;
    const q = [from];
    while (q.length) {
      const r = q.shift()!;
      for (const e of validEdges) {
        if (e === blocked) continue;
        const other = e.a === r ? e.b : e.b === r ? e.a : -1;
        if (other >= 0 && dist[other] < 0) {
          dist[other] = dist[r] + 1;
          q.push(other);
        }
      }
    }
    return dist;
  };
  const spawnRoom = 0;
  const d0 = bfsDist(spawnRoom);
  if (d0.some((d) => d < 0)) return null; // disconnected (shouldn't happen with MST)
  let exitRoom = 0;
  for (let i = 0; i < rooms.length; i++) if (d0[i] > d0[exitRoom]) exitRoom = i;
  if (d0[exitRoom] < 2) return null;

  const sc = center(rooms[spawnRoom]);
  const ec = center(rooms[exitRoom]);
  const spawn = { x: gridCenter(sc.x), z: gridCenter(sc.z), angle: Math.atan2(sc.x - ec.x, sc.z - ec.z) };
  const exitCell = cells[idx(ec.x, ec.z)];
  exitCell.flags |= CellFlags.Exit;
  const exit = { x: gridCenter(ec.x), z: gridCenter(ec.z) };

  // --- 6. locked doors + keys ---
  const items: ItemSpawn[] = [];
  // shortest edge path spawn->exit over the valid graph
  const treePath: Edge[] = [];
  {
    const prev = new Map<number, Edge>();
    const seen = new Set([spawnRoom]);
    const q = [spawnRoom];
    while (q.length) {
      const r = q.shift()!;
      for (const e of validEdges) {
        const other = e.a === r ? e.b : e.b === r ? e.a : -1;
        if (other >= 0 && !seen.has(other)) {
          seen.add(other);
          prev.set(other, e);
          q.push(other);
        }
      }
    }
    let r = exitRoom;
    while (r !== spawnRoom) {
      const e = prev.get(r)!;
      treePath.unshift(e);
      r = e.a === r ? e.b : e.a;
    }
  }
  const keyRooms = new Set<number>();
  const lockEdge = (e: Edge, flag: CellFlags, keyType: 'key_red' | 'key_blue', extraLocked: Edge[]): boolean => {
    if (e.doorCell < 0) return false;
    // lock only if it actually gates the exit (loops might bypass it)
    const dist = bfsDist(spawnRoom, e);
    if (dist[exitRoom] >= 0) return false;
    // key goes in a reachable room on the spawn side, as deep as possible
    const reachable = rooms
      .map((_, i) => i)
      .filter((i) => dist[i] >= 0 && i !== spawnRoom && !rooms[i].secret && !keyRooms.has(i))
      .filter((i) => extraLocked.every((le) => bfsDist(spawnRoom, le)[i] >= 0));
    if (!reachable.length) return false;
    let keyRoom = reachable[0];
    for (const i of reachable) if (dist[i] > dist[keyRoom]) keyRoom = i;
    const kc = center(rooms[keyRoom]);
    cells[e.doorCell].flags |= CellFlags.Door | flag;
    items.push({ type: keyType, x: gridCenter(kc.x), z: gridCenter(kc.z) });
    keyRooms.add(keyRoom);
    return true;
  };
  const lockedEdges: Edge[] = [];
  if (treePath.length >= 3) {
    const mid = treePath[Math.floor(treePath.length / 2)];
    if (lockEdge(mid, CellFlags.LockedRed, 'key_red', [])) lockedEdges.push(mid);
  }
  if (levelIndex >= 2 && treePath.length >= 4) {
    const late = treePath[treePath.length - 1];
    if (!lockedEdges.includes(late) && lockEdge(late, CellFlags.LockedBlue, 'key_blue', lockedEdges)) {
      lockedEdges.push(late);
    }
  }
  // plain doors on some remaining junctions
  for (const e of validEdges) {
    if (e.doorCell >= 0 && !(cells[e.doorCell].flags & CellFlags.Door) && rng() < 0.35) {
      cells[e.doorCell].flags |= CellFlags.Door;
    }
  }

  // --- 7. lava pools in sunken rooms ---
  for (const r of rooms) {
    if (r.floorH > -0.4 || r === rooms[spawnRoom] || r === rooms[exitRoom]) continue;
    for (let z = r.z0 + 1; z < r.z1 - 1; z++) {
      for (let x = r.x0 + 1; x < r.x1 - 1; x++) {
        const c = cells[idx(x, z)];
        c.floorH -= 0.5;
        c.floorTex = Theme.Lava;
        c.flags |= CellFlags.Lava;
      }
    }
  }

  // --- 8. secret closets ---
  const secretCount = 1 + (rng() < 0.5 ? 1 : 0);
  let secretsPlaced = 0;
  for (const r of shuffle(rng, [...rooms])) {
    if (secretsPlaced >= secretCount || r.secret) break;
    // try to attach a 2x2 closet on a random side
    const side = pick(rng, ['n', 's', 'e', 'w'] as const);
    let cx0: number, cz0: number;
    if (side === 'n') { cx0 = r.x0 + 1; cz0 = r.z0 - 3; }
    else if (side === 's') { cx0 = r.x0 + 1; cz0 = r.z1 + 1; }
    else if (side === 'w') { cx0 = r.x0 - 3; cz0 = r.z0 + 1; }
    else { cx0 = r.x1 + 1; cz0 = r.z0 + 1; }
    if (cx0 < 1 || cz0 < 1 || cx0 + 2 >= w - 1 || cz0 + 2 >= h - 1) continue;
    let free = true;
    for (let z = cz0 - 1; z <= cz0 + 2 && free; z++) {
      for (let x = cx0 - 1; x <= cx0 + 2 && free; x++) {
        if (!isSolid(cells[idx(x, z)])) free = false;
      }
    }
    if (!free) continue;
    for (let z = cz0; z < cz0 + 2; z++) {
      for (let x = cx0; x < cx0 + 2; x++) {
        const c = cells[idx(x, z)];
        c.floorH = r.floorH;
        c.ceilH = r.floorH + 2.4;
        c.floorTex = c.ceilTex = c.wallTex = r.theme;
      }
    }
    // secret door cell links closet to room
    const dx = side === 'w' ? cx0 + 2 : side === 'e' ? cx0 - 1 : cx0;
    const dz = side === 'n' ? cz0 + 2 : side === 's' ? cz0 - 1 : cz0;
    const dc = cells[idx(dx, dz)];
    dc.floorH = r.floorH;
    dc.ceilH = r.floorH + 2.4;
    dc.floorTex = dc.ceilTex = dc.wallTex = r.theme;
    dc.flags |= CellFlags.Door | CellFlags.Secret;
    items.push({ type: secretsPlaced === 0 ? 'armor' : 'ammo_cell', x: gridCenter(cx0), z: gridCenter(cz0) });
    rooms.push({ x0: cx0, z0: cz0, x1: cx0 + 2, z1: cz0 + 2, floorH: r.floorH, ceilH: r.floorH + 2.4, theme: r.theme, secret: true });
    secretsPlaced++;
  }

  // --- 9. lights ---
  const lights: LightSpawn[] = [];
  for (const r of rooms) {
    const n = r.secret ? 1 : Math.max(1, Math.floor(((r.x1 - r.x0) * (r.z1 - r.z0)) / 24));
    for (let i = 0; i < n; i++) {
      const x = gridCenter(randInt(rng, r.x0, r.x1 - 1));
      const z = gridCenter(randInt(rng, r.z0, r.z1 - 1));
      const hell = r.theme === Theme.Hell;
      // tech zones alternate cool fluorescent and warm amber; hell burns orange
      const techColor = rng() < 0.6 ? 0xbfd4ff : 0xffc98a;
      lights.push({
        x,
        y: r.ceilH - 0.4,
        z,
        color: hell ? 0xff5a22 : techColor,
        intensity: hell ? 34 : 26,
        flicker: hell,
      });
    }
  }

  // --- 10. population: enemies & items (scaled by level index and player count) ---
  const enemies: EnemySpawn[] = [];
  const coopScale = 1 + 0.6 * (playerCount - 1);
  const budget = Math.round((8 + levelIndex * 5) * coopScale);
  const table: Array<[EnemyType, number]> = [
    ['rusher', 3],
    ['grunt', 2],
    ['caster', levelIndex >= 1 ? 2 : 0],
  ];
  const totalW = table.reduce((s, [, wgt]) => s + wgt, 0);
  const normalRooms = rooms.filter((r, i) => i !== spawnRoom && !r.secret);
  const roomFloorCells = (r: Room): number[] => {
    const out: number[] = [];
    for (let z = r.z0; z < r.z1; z++) {
      for (let x = r.x0; x < r.x1; x++) {
        const c = cells[idx(x, z)];
        if (!isSolid(c) && !(c.flags & CellFlags.Lava)) out.push(idx(x, z));
      }
    }
    return out;
  };
  for (let i = 0; i < budget; i++) {
    const r = pick(rng, normalRooms);
    const spots = roomFloorCells(r);
    if (!spots.length) continue;
    let roll = rng() * totalW;
    let type: EnemyType = 'rusher';
    for (const [t, wgt] of table) {
      roll -= wgt;
      if (roll <= 0) {
        type = t;
        break;
      }
    }
    const ci = pick(rng, spots);
    enemies.push({ type, x: gridCenter(ci % w), z: gridCenter(Math.floor(ci / w)) });
  }
  if (levelIndex === FINAL_LEVEL) {
    enemies.push({ type: 'boss', x: exit.x, z: exit.z - CELL_SIZE });
  }

  // pickups: health/ammo scattered; weapons by progression
  const pickupCount = 6 + levelIndex * 2 + (playerCount - 1) * 2;
  for (let i = 0; i < pickupCount; i++) {
    const r = pick(rng, normalRooms);
    const spots = roomFloorCells(r);
    if (!spots.length) continue;
    const ci = pick(rng, spots);
    items.push({
      type: pick(rng, ['health', 'health', 'ammo_shell', 'ammo_shell', 'ammo_cell'] as const),
      x: gridCenter(ci % w),
      z: gridCenter(Math.floor(ci / w)),
    });
  }
  if (levelIndex === 0) {
    const r = normalRooms[0];
    const c = center(r);
    items.push({ type: 'shotgun', x: gridCenter(c.x), z: gridCenter(c.z) });
  }
  if (levelIndex === 2) {
    const r = normalRooms[Math.min(1, normalRooms.length - 1)];
    const c = center(r);
    items.push({ type: 'plasma', x: gridCenter(c.x), z: gridCenter(c.z) });
  }

  const level: GeneratedLevel = {
    w,
    h,
    cells,
    spawn,
    items,
    enemies,
    lights,
    exit,
    rooms,
    levelIndex,
  };
  if (!validate(level, spawnRoom, rooms)) return null;
  return level;
}

/** Every non-secret room center must be walk-reachable from spawn (ignoring doors). */
function validate(level: GeneratedLevel, spawnRoom: number, rooms: Room[]): boolean {
  const { w, h, cells } = level;
  const idx = (x: number, z: number) => z * w + x;
  const sc = rooms[spawnRoom];
  const start = idx((sc.x0 + sc.x1) >> 1, (sc.z0 + sc.z1) >> 1);
  const seen = new Uint8Array(w * h);
  seen[start] = 1;
  const q = [start];
  while (q.length) {
    const ci = q.pop()!;
    const x = ci % w;
    const z = Math.floor(ci / w);
    const cur = cells[ci];
    for (const [nx, nz] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]] as const) {
      if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
      const ni = idx(nx, nz);
      if (seen[ni]) continue;
      const n = cells[ni];
      if (isSolid(n)) continue;
      // walkable both ways (steps climbable in both directions)
      if (Math.abs(n.floorH - cur.floorH) > STEP_HEIGHT && !(n.flags & CellFlags.Lava) && !(cur.flags & CellFlags.Lava)) continue;
      seen[ni] = 1;
      q.push(ni);
    }
  }
  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];
    if (r.secret) continue;
    if (!seen[idx((r.x0 + r.x1) >> 1, (r.z0 + r.z1) >> 1)]) return false;
  }
  return true;
}

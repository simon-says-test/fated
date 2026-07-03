/**
 * Node-side generator tests (no browser needed):
 *  - determinism: same seed twice => identical level
 *  - reachability: exit reachable from spawn respecting locked doors & key order
 *  - variety/sanity across many seeds and all level indices
 *
 * Run: npx tsx scripts/test-gen.ts
 */
import { generateLevel, RUN_LEVELS, type GeneratedLevel } from '../src/gen/levelgen';
import { CellFlags, isSolid, worldToGrid, type Cell } from '../src/world/level';
import { STEP_HEIGHT } from '../src/world/collision';

let failures = 0;
function check(cond: boolean, msg: string): void {
  if (!cond) {
    failures++;
    console.error('FAIL:', msg);
  }
}

function levelHash(l: GeneratedLevel): string {
  return JSON.stringify([l.cells, l.spawn, l.items, l.enemies, l.exit]);
}

/** BFS from spawn honoring locks: doors with LockedX only pass once the key was picked up. */
function exitReachableWithKeys(l: GeneratedLevel): boolean {
  const keys = new Set<string>();
  const lockBlocks = (c: Cell): boolean =>
    (!!(c.flags & CellFlags.LockedRed) && !keys.has('key_red')) ||
    (!!(c.flags & CellFlags.LockedBlue) && !keys.has('key_blue'));

  // iterate: BFS, collect reachable keys, repeat until stable
  for (let round = 0; round < 4; round++) {
    const seen = new Uint8Array(l.w * l.h);
    const start = worldToGrid(l.spawn.z) * l.w + worldToGrid(l.spawn.x);
    seen[start] = 1;
    const q = [start];
    while (q.length) {
      const ci = q.pop()!;
      const x = ci % l.w;
      const z = Math.floor(ci / l.w);
      const cur = l.cells[ci];
      for (const [nx, nz] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]] as const) {
        if (nx < 0 || nz < 0 || nx >= l.w || nz >= l.h) continue;
        const ni = nz * l.w + nx;
        if (seen[ni]) continue;
        const n = l.cells[ni];
        if (isSolid(n) || lockBlocks(n)) continue;
        if (n.floorH - cur.floorH > STEP_HEIGHT) continue; // one-way drops are fine toward exit
        seen[ni] = 1;
        q.push(ni);
      }
    }
    const newKeys = new Set(keys);
    for (const it of l.items) {
      if (it.type.startsWith('key_') && seen[worldToGrid(it.z) * l.w + worldToGrid(it.x)]) {
        newKeys.add(it.type);
      }
    }
    const exitIdx = worldToGrid(l.exit!.z) * l.w + worldToGrid(l.exit!.x);
    if (seen[exitIdx]) return true;
    if (newKeys.size === keys.size) return false; // no progress
    for (const k of newKeys) keys.add(k);
  }
  return false;
}

const seeds = ['alpha', 'bravo', 'chaos', 'doom93', 'fated', 'zz9pza', 'mixtape', 'krakow'];
let totalRooms = 0;
for (const seed of seeds) {
  for (let lvl = 0; lvl < RUN_LEVELS; lvl++) {
    const a = generateLevel({ seed, levelIndex: lvl });
    const b = generateLevel({ seed, levelIndex: lvl });
    check(levelHash(a) === levelHash(b), `${seed}:${lvl} not deterministic`);
    check(a.exit !== null, `${seed}:${lvl} has no exit`);
    check(exitReachableWithKeys(a), `${seed}:${lvl} exit unreachable respecting locks`);
    check(a.enemies.length > 0, `${seed}:${lvl} has no enemies`);
    check(a.items.length > 0, `${seed}:${lvl} has no items`);
    const spawnCell = a.cells[worldToGrid(a.spawn.z) * a.w + worldToGrid(a.spawn.x)];
    check(!isSolid(spawnCell), `${seed}:${lvl} spawn inside a wall`);
    totalRooms += a.rooms.length;
    if (lvl === RUN_LEVELS - 1) {
      check(a.enemies.some((e) => e.type === 'boss'), `${seed}:${lvl} final level missing boss`);
    }
    // co-op scaling
    const solo = generateLevel({ seed, levelIndex: lvl, playerCount: 1 });
    const coop = generateLevel({ seed, levelIndex: lvl, playerCount: 3 });
    check(coop.enemies.length > solo.enemies.length, `${seed}:${lvl} co-op enemy count not scaled`);
  }
}
// different seeds should differ
const l1 = generateLevel({ seed: 'alpha', levelIndex: 0 });
const l2 = generateLevel({ seed: 'bravo', levelIndex: 0 });
check(levelHash(l1) !== levelHash(l2), 'different seeds produced identical levels');

console.log(`levels: ${seeds.length * RUN_LEVELS}, avg rooms: ${(totalRooms / (seeds.length * RUN_LEVELS)).toFixed(1)}`);
if (failures) {
  console.error(`${failures} failure(s)`);
  process.exit(1);
}
console.log('GEN TESTS OK');

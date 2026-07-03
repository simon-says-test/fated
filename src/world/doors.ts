/**
 * Sliding doors. A closed door's cell is made solid (ceilH = floorH), which makes
 * collision, raycasts and enemy LOS "just work"; opening restores the gap and
 * slides the slab into the ceiling.
 */

import * as THREE from 'three';
import { CELL_SIZE, CellFlags, cellAt, isSolid, worldToGrid, type LevelData } from './level';
import type { LevelMaterials } from './materials';

export type DoorKind = 'plain' | 'red' | 'blue' | 'secret';
type DoorState = 'closed' | 'opening' | 'open' | 'closing';

const OPEN_TIME = 0.7;
const STAY_OPEN = 4.5;

export interface DoorUseResult {
  message: string | null;
  opened: boolean;
  secret: boolean;
}

class Door {
  state: DoorState = 'closed';
  t = 0;
  stayT = 0;
  constructor(
    readonly gx: number,
    readonly gz: number,
    readonly kind: DoorKind,
    readonly mesh: THREE.Mesh,
    readonly floorH: number,
    readonly ceilH: number, // original gap ceiling
    readonly slabH: number,
  ) {}
}

export class DoorSystem {
  private doors = new Map<number, Door>();
  readonly group = new THREE.Group();
  secretsTotal = 0;
  onOpen: (x: number, z: number) => void = () => {};

  constructor(private level: LevelData, materials: LevelMaterials) {
    for (let gz = 0; gz < level.h; gz++) {
      for (let gx = 0; gx < level.w; gx++) {
        const c = cellAt(level, gx, gz)!;
        if (!(c.flags & CellFlags.Door) || isSolid(c)) continue;
        const kind: DoorKind =
          c.flags & CellFlags.Secret ? 'secret'
          : c.flags & CellFlags.LockedRed ? 'red'
          : c.flags & CellFlags.LockedBlue ? 'blue'
          : 'plain';
        if (kind === 'secret') this.secretsTotal++;

        // slab orientation: corridor axis = direction of open neighbors
        const north = cellAt(level, gx, gz - 1);
        const openNS = north && !isSolid(north);
        const h = c.ceilH - c.floorH;
        const geo = openNS
          ? new THREE.BoxGeometry(CELL_SIZE - 0.02, h, 0.3)
          : new THREE.BoxGeometry(0.3, h, CELL_SIZE - 0.02);
        const mat = kind === 'secret' ? materials.get('wall', c.wallTex) : materials.door(kind === 'plain' ? 'plain' : kind);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set((gx + 0.5) * CELL_SIZE, c.floorH + h / 2, (gz + 0.5) * CELL_SIZE);
        this.group.add(mesh);

        const door = new Door(gx, gz, kind, mesh, c.floorH, c.ceilH, h);
        this.doors.set(gz * level.w + gx, door);
        // start closed: cell becomes solid
        c.ceilH = c.floorH;
      }
    }
  }

  /** Player pressed use: try doors adjacent to the player. */
  tryUse(px: number, pz: number, keys: Set<string>): DoorUseResult {
    let best: Door | null = null;
    let bestD = 2.0;
    for (const d of this.doors.values()) {
      const dist = Math.hypot((d.gx + 0.5) * CELL_SIZE - px, (d.gz + 0.5) * CELL_SIZE - pz);
      if (dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    if (!best || best.state === 'opening' || best.state === 'open') return { message: null, opened: false, secret: false };
    if (best.kind === 'red' && !keys.has('red')) return { message: 'THE RED KEY IS REQUIRED', opened: false, secret: false };
    if (best.kind === 'blue' && !keys.has('blue')) return { message: 'THE BLUE KEY IS REQUIRED', opened: false, secret: false };
    const wasSecret = best.kind === 'secret' && best.state === 'closed' && !best.mesh.userData.found;
    if (wasSecret) best.mesh.userData.found = true;
    this.open(best);
    return { message: wasSecret ? 'A SECRET IS REVEALED' : null, opened: true, secret: wasSecret };
  }

  private open(d: Door): void {
    if (d.state === 'open' || d.state === 'opening') return;
    d.state = 'opening';
    this.onOpen((d.gx + 0.5) * CELL_SIZE, (d.gz + 0.5) * CELL_SIZE);
  }

  /** Enemies bump plain doors open. Call with each awake enemy position. */
  enemyTouch(x: number, z: number): void {
    const gx = worldToGrid(x);
    const gz = worldToGrid(z);
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const d = this.doors.get((gz + dz) * this.level.w + (gx + dx));
      if (d && d.kind === 'plain' && d.state === 'closed') this.open(d);
    }
  }

  /** Serialize for network snapshots (host). */
  snapshot(): Array<{ ci: number; t: number; st: string }> {
    const out: Array<{ ci: number; t: number; st: string }> = [];
    for (const [ci, d] of this.doors) {
      if (d.state !== 'closed' || d.t > 0) out.push({ ci, t: d.t, st: d.state });
    }
    return out;
  }

  /** Apply host state on clients: position slabs + keep cell solidity in sync. */
  applySnap(snaps: Array<{ ci: number; t: number; st: string }>): void {
    const seen = new Set<number>();
    for (const s of snaps) {
      const d = this.doors.get(s.ci);
      if (!d) continue;
      seen.add(s.ci);
      d.t = s.t;
      d.state = s.st as Door['state'];
      const c = this.level.cells[s.ci];
      c.ceilH = s.t > 0.75 ? d.ceilH : d.floorH;
      d.mesh.position.y = d.floorH + d.slabH / 2 + (d.slabH - 0.15) * easeInOut(d.t);
    }
    for (const [ci, d] of this.doors) {
      if (seen.has(ci) || d.state === 'closed') continue;
      d.state = 'closed';
      d.t = 0;
      this.level.cells[ci].ceilH = d.floorH;
      d.mesh.position.y = d.floorH + d.slabH / 2;
    }
  }

  /** occupied: positions that keep a door from closing (players + enemies). */
  update(dt: number, occupied: Array<{ x: number; z: number }>): void {
    for (const [ci, d] of this.doors) {
      const c = this.level.cells[ci];
      if (d.state === 'opening') {
        d.t += dt / OPEN_TIME;
        if (d.t >= 1) {
          d.t = 1;
          d.state = 'open';
          d.stayT = STAY_OPEN;
        }
        // unblock once mostly open
        if (d.t > 0.75) c.ceilH = d.ceilH;
      } else if (d.state === 'open') {
        const blocked = occupied.some(
          (o) => Math.abs(o.x - (d.gx + 0.5) * CELL_SIZE) < CELL_SIZE && Math.abs(o.z - (d.gz + 0.5) * CELL_SIZE) < CELL_SIZE,
        );
        if (blocked) d.stayT = STAY_OPEN;
        else if (d.kind === 'secret') d.stayT = STAY_OPEN; // secrets stay open
        else {
          d.stayT -= dt;
          if (d.stayT <= 0) d.state = 'closing';
        }
      } else if (d.state === 'closing') {
        d.t -= dt / OPEN_TIME;
        if (d.t <= 0.75) c.ceilH = d.floorH; // re-block early so nothing clips through
        if (d.t <= 0) {
          d.t = 0;
          d.state = 'closed';
        }
      }
      d.mesh.position.y = d.floorH + d.slabH / 2 + (d.slabH - 0.15) * easeInOut(d.t);
    }
  }
}

function easeInOut(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * Co-op wire protocol. Host-authoritative:
 *  - every peer simulates & owns its OWN body (position, health)
 *  - the host simulates enemies, projectiles, doors and pickups and snapshots them
 *  - geometry/textures are never sent: everyone regenerates from (seed, level, playerCount)
 */

import type { ItemType } from '../world/level';
import type { WeaponName } from '../combat/weapons';

/** Each connected player's self-reported body state (sent ~20Hz to everyone). */
export interface PlayerState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  health: number;
  weapon: WeaponName;
}

export interface EnemySnap {
  i: number; // spawn index (stable id — same generation everywhere)
  x: number;
  y: number;
  z: number;
  yaw: number;
  st: string; // AnimState
  hp: number;
}

export interface ProjSnap {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  c: number; // color
}

export interface DoorSnap {
  ci: number; // cell index
  t: number; // 0..1 open amount
  st: string;
}

/** Host -> all, ~15Hz. */
export interface Snapshot {
  enemies: EnemySnap[];
  projs: ProjSnap[];
  doors: DoorSnap[];
  taken: number[]; // pickup indices collected
  keys: string[]; // team keys
}

export interface TeamStats {
  kills: number;
  totalEnemies: number;
  secrets: number;
  totalSecrets: number;
  timeSec: number;
}

export type Evt =
  | { t: 'start'; seed: string; level: number; players: number }
  | { t: 'complete'; stats: TeamStats }
  | { t: 'gameover' }
  | { t: 'fire'; ox: number; oy: number; oz: number; dx: number; dy: number; dz: number; weapon: WeaponName }
  | { t: 'use'; x: number; z: number }
  | { t: 'damage'; target: string; amount: number }
  | { t: 'pickup'; target: string; item: ItemType }
  | { t: 'died' }
  | { t: 'hitfx'; x: number; y: number; z: number; kind: 'blood' | 'spark' }
  | { t: 'toast'; text: string };

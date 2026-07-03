/**
 * Co-op session glue. Full-mesh WebRTC: every peer receives every other peer's
 * body state directly; the lobby creator additionally runs the authoritative sim
 * (enemies / projectiles / doors / pickups) and broadcasts snapshots.
 */

import * as THREE from 'three';
import type { Game } from '../game';
import type { ItemType } from '../world/level';
import { NetRoom } from './room';
import { Avatar } from './avatar';
import type { Evt, ProjSnap, Snapshot } from './protocol';
import type { LevelStats } from '../ui/menus';
import type { WeaponName } from '../combat/weapons';
import { sfx } from '../audio/sfx';

const STATE_HZ = 20;
const SNAP_HZ = 15;

const projGeo = new THREE.SphereGeometry(0.12, 8, 6);
const projMats = new Map<number, THREE.MeshStandardMaterial>();
function projMat(color: number): THREE.MeshStandardMaterial {
  let m = projMats.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 3.5, roughness: 0.4 });
    projMats.set(color, m);
  }
  return m;
}

export class NetSession {
  readonly room: NetRoom;
  readonly avatars = new Map<string, Avatar>();
  onStart: (seed: string, level: number, players: number) => void = () => {};
  onComplete: (stats: LevelStats) => void = () => {};
  onRoster: () => void = () => {};
  onHostLeft: () => void = () => {};

  private game: Game;
  private stateTimer = 0;
  private snapTimer = 0;
  private projMeshes = new Map<number, THREE.Mesh>();
  private projVel = new Map<number, ProjSnap>();
  private takenApplied = new Set<number>();

  constructor(game: Game, roomId: string | null) {
    this.game = game;
    this.room = new NetRoom(roomId, {
      onPeerJoin: (id) => {
        const av = new Avatar(id);
        this.avatars.set(id, av);
        game.scene.add(av.root);
        game.hud.message('A MARINE HAS ARRIVED');
        this.onRoster();
      },
      onPeerLeave: (id) => {
        const av = this.avatars.get(id);
        if (av) {
          game.scene.remove(av.root);
          av.dispose();
          this.avatars.delete(id);
        }
        if (id === this.room.hostId && !this.isHost) {
          this.onHostLeft();
        } else {
          game.hud.message('A MARINE HAS FALLEN AWAY');
        }
        this.onRoster();
      },
      onEvt: (e, from) => this.handleEvt(e, from),
      onState: (s, from) => this.avatars.get(from)?.applyState(s),
      onSnap: (s) => this.applySnap(s),
    });
  }

  get isHost(): boolean {
    return this.room.isHost;
  }

  get playerCount(): number {
    return this.room.playerCount;
  }

  /** Living remote players, as combat targets (host AI). */
  aliveAvatars(): Array<{ x: number; y: number; z: number; health: number; peerId: string }> {
    const out: Array<{ x: number; y: number; z: number; health: number; peerId: string }> = [];
    for (const [id, av] of this.avatars) {
      if (av.hasState && av.state.health > 0) {
        out.push({ x: av.state.x, y: av.state.y, z: av.state.z, health: av.state.health, peerId: id });
      }
    }
    return out;
  }

  /** Call when a level (re)loads: reset replica bookkeeping. */
  onLevelLoaded(): void {
    for (const m of this.projMeshes.values()) this.game.scene.remove(m);
    this.projMeshes.clear();
    this.projVel.clear();
    this.takenApplied.clear();
    for (const av of this.avatars.values()) {
      av.hasState = false;
      av.root.visible = false;
    }
  }

  /** Fixed-tick work: outgoing state, host snapshots, client replica smoothing. */
  tick(dt: number): void {
    const g = this.game;
    this.stateTimer -= dt;
    if (this.stateTimer <= 0 && g.hasLevel) {
      this.stateTimer = 1 / STATE_HZ;
      const p = g.player;
      this.room.sendState({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, health: p.health, weapon: g.weapons.current });
    }

    if (this.isHost) {
      this.snapTimer -= dt;
      if (this.snapTimer <= 0 && g.hasLevel) {
        this.snapTimer = 1 / SNAP_HZ;
        this.room.sendSnap(this.buildSnap());
      }
    } else if (g.hasLevel) {
      // smooth enemies toward net state; dead-reckon projectiles
      const k = Math.min(1, 10 * dt);
      for (const e of g.enemies) {
        e.px = e.x;
        e.py = e.y;
        e.pz = e.z;
        e.pyaw = e.yaw;
        e.animT += dt;
        e.stateT += dt;
        e.x += (e.netX - e.x) * k;
        e.y += (e.netY - e.y) * k;
        e.z += (e.netZ - e.z) * k;
        let dyaw = e.netYaw - e.yaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        e.yaw += dyaw * k;
      }
      for (const [id, d] of this.projVel) {
        const m = this.projMeshes.get(id);
        if (!m) continue;
        m.position.x += d.vx * dt;
        m.position.y += d.vy * dt;
        m.position.z += d.vz * dt;
      }
    }
  }

  /** Per-render-frame avatar smoothing. */
  frame(dt: number): void {
    for (const av of this.avatars.values()) av.update(dt);
  }

  private buildSnap(): Snapshot {
    const g = this.game;
    return {
      enemies: g.enemies.map((e) => ({
        i: e.spawnIndex,
        x: round2(e.x), y: round2(e.y), z: round2(e.z), yaw: round2(e.yaw),
        st: e.state, hp: Math.round(e.health),
      })),
      projs: g.projectiles.map((p) => ({
        id: p.id, x: round2(p.x), y: round2(p.y), z: round2(p.z),
        vx: round2(p.vx), vy: round2(p.vy), vz: round2(p.vz), c: p.color,
      })),
      doors: g.doors.snapshot(),
      taken: g.pickups.map((p, i) => (p.taken ? i : -1)).filter((i) => i >= 0),
      keys: [...g.keys],
    };
  }

  private applySnap(s: Snapshot): void {
    const g = this.game;
    if (this.isHost || !g.hasLevel) return;

    // enemies by stable spawn index
    const byIndex = new Map<number, (typeof g.enemies)[number]>();
    for (const e of g.enemies) byIndex.set(e.spawnIndex, e);
    const seen = new Set<number>();
    for (const es of s.enemies) {
      const e = byIndex.get(es.i);
      if (!e) continue;
      seen.add(es.i);
      e.netX = es.x;
      e.netY = es.y;
      e.netZ = es.z;
      e.netYaw = es.yaw;
      e.health = es.hp;
      if (e.state !== es.st) {
        const wasAlive = e.state !== 'dead';
        e.state = es.st as (typeof e)['state'];
        e.stateT = 0;
        if (es.st === 'dead' && wasAlive) g.onEnemyDied(e);
      }
    }
    g.enemies = g.enemies.filter((e) => {
      if (!seen.has(e.spawnIndex)) {
        e.destroy(g);
        return false;
      }
      return true;
    });

    // projectiles
    const liveIds = new Set<number>();
    for (const ps of s.projs) {
      liveIds.add(ps.id);
      let m = this.projMeshes.get(ps.id);
      if (!m) {
        m = new THREE.Mesh(projGeo, projMat(ps.c));
        this.projMeshes.set(ps.id, m);
        g.scene.add(m);
        m.position.set(ps.x, ps.y, ps.z);
      } else {
        // gentle correction toward authoritative position
        m.position.set((m.position.x + ps.x) / 2, (m.position.y + ps.y) / 2, (m.position.z + ps.z) / 2);
      }
      this.projVel.set(ps.id, ps);
    }
    for (const [id, m] of this.projMeshes) {
      if (!liveIds.has(id)) {
        const color = this.projVel.get(id)?.c ?? 0xffaa44;
        g.scene.remove(m);
        this.projMeshes.delete(id);
        this.projVel.delete(id);
        g.particles.burst(m.position.x, m.position.y, m.position.z, {
          count: 10, color: [color, 0xffdd88], speed: 4, life: 0.35, size: 0.45, drag: 3,
        });
      }
    }

    g.doors.applySnap(s.doors);

    for (const i of s.taken) {
      if (this.takenApplied.has(i)) continue;
      this.takenApplied.add(i);
      const pk = g.pickups[i];
      if (pk && !pk.taken) {
        pk.taken = true;
        pk.mesh.removeFromParent();
      }
    }

    for (const k of s.keys) g.keys.add(k);
  }

  private handleEvt(e: Evt, from: string): void {
    const g = this.game;
    switch (e.t) {
      case 'start':
        this.onStart(e.seed, e.level, e.players);
        break;
      case 'complete':
        this.onComplete(e.stats);
        break;
      case 'fire':
        if (this.isHost && g.hasLevel) {
          g.alert(e.ox, e.oz);
          g.playerFire(e.weapon, e.ox, e.oy, e.oz, e.dx, e.dy, e.dz, from);
        }
        break;
      case 'use':
        if (this.isHost && g.hasLevel) {
          const res = g.doors.tryUse(e.x, e.z, g.keys);
          if (res.message) this.room.sendEvt({ t: 'toast', text: res.message }, from);
          if (res.secret) {
            g.stats.secrets++;
            this.toastAll('A SECRET IS REVEALED');
            g.hud.message('A SECRET IS REVEALED');
          }
        }
        break;
      case 'damage':
        if (e.target === this.room.selfId) g.damagePlayer(e.amount, 0, 0);
        break;
      case 'pickup':
        if (e.target === this.room.selfId) {
          const msg = g.applyPickupEffect(e.item);
          if (msg) g.hud.message(msg);
        }
        break;
      case 'hitfx':
        g.particles.burst(e.x, e.y, e.z, e.kind === 'blood'
          ? { count: 10, color: [0x8f0f0f, 0x400505], speed: 3, life: 0.5, size: 0.38, gravity: 7 }
          : { count: 6, color: [0xffcc66, 0x886622], speed: 2.5, life: 0.3, size: 0.22, gravity: 4 });
        break;
      case 'toast':
        g.hud.message(e.text);
        if (e.text === 'A SECRET IS REVEALED') sfx.secret();
        break;
      case 'died':
      case 'gameover':
        break; // co-op uses respawn; kept for protocol compat
    }
  }

  // ------------------------------------------------------------ send helpers

  sendFire(weapon: WeaponName, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): void {
    this.room.sendEvt({ t: 'fire', weapon, ox, oy, oz, dx, dy, dz });
  }

  sendUse(x: number, z: number): void {
    this.room.sendEvt({ t: 'use', x, z });
  }

  sendDamage(peerId: string, amount: number): void {
    this.room.sendEvt({ t: 'damage', target: peerId, amount });
  }

  sendPickup(peerId: string, item: ItemType): void {
    this.room.sendEvt({ t: 'pickup', target: peerId, item });
  }

  sendHitFx(x: number, y: number, z: number, kind: 'blood' | 'spark', exclude: string | null): void {
    const targets = [...this.room.peers].filter((p) => p !== exclude);
    if (targets.length) this.room.sendEvtTo(targets, { t: 'hitfx', x: round2(x), y: round2(y), z: round2(z), kind });
  }

  toastAll(text: string): void {
    this.room.sendEvt({ t: 'toast', text });
  }

  broadcastStart(seed: string, level: number, players: number): void {
    this.room.sendEvt({ t: 'start', seed, level, players });
  }

  broadcastComplete(stats: LevelStats): void {
    this.room.sendEvt({ t: 'complete', stats });
  }

  leave(): void {
    for (const av of this.avatars.values()) {
      this.game.scene.remove(av.root);
      av.dispose();
    }
    this.avatars.clear();
    for (const m of this.projMeshes.values()) this.game.scene.remove(m);
    this.projMeshes.clear();
    this.room.leave();
  }
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

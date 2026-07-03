/**
 * Game: owns one loaded level and everything living in it.
 *
 * Net roles: solo (no net), co-op host (authoritative sim), co-op client
 * (owns only its own body; enemies/projectiles/doors/pickups are replicas).
 */

import * as THREE from 'three';
import { hashSeed, mulberry32 } from './core/rng';
import type { Input } from './core/input';
import { generateLevel, FINAL_LEVEL, type GeneratedLevel } from './gen/levelgen';
import { CELL_SIZE, cellAtWorld, CellFlags, type ItemType } from './world/level';
import { buildLevelMesh, type LevelMeshes } from './world/mesh';
import { LevelMaterials } from './world/materials';
import { castRay, hasLineOfSight } from './world/collision';
import { DoorSystem } from './world/doors';
import { Player } from './entities/player';
import { Enemy } from './entities/enemy';
import { Projectile, type ProjectileSpawn } from './entities/projectile';
import { Pickup } from './entities/pickup';
import { WeaponSystem, WEAPON_DEFS, type WeaponName } from './combat/weapons';
import { Particles } from './fx/particles';
import { LightManager } from './fx/lights';
import type { PostFX } from './fx/post';
import { Hud } from './ui/hud';
import type { LevelStats } from './ui/menus';
import type { NetSession } from './net/session';
import { sfx, spatial, type Spatial } from './audio/sfx';
import { Music } from './audio/music';
import { ensureAudio } from './audio/synth';

const ALERT_RADIUS = 16;
const EXIT_DIST = 1.3;

export interface CombatTarget {
  x: number;
  y: number; // feet
  z: number;
  health: number;
  peerId: string | null; // null = the local player
}

export class Game {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly player = new Player();
  readonly weapons = new WeaponSystem();
  readonly particles = new Particles();
  readonly hud = new Hud();
  readonly music = new Music();
  level!: GeneratedLevel;
  enemies: Enemy[] = [];
  projectiles: Projectile[] = [];
  pickups: Pickup[] = [];
  keys = new Set<string>();
  doors!: DoorSystem;
  net: NetSession | null = null;
  playerCount = 1;
  private materials!: LevelMaterials;
  private levelMesh: LevelMeshes | null = null;
  private pickupGroup = new THREE.Group();
  private exitPortal: THREE.Mesh | null = null;
  private lightMgr: LightManager;
  private post: PostFX;
  private damageFlash = 0;
  private shake = 0;
  private levelDone = false;
  private lastFrameT = 0;
  seed: string;
  levelIndex = 0;

  stats: LevelStats = { kills: 0, totalEnemies: 0, secrets: 0, totalSecrets: 0, timeSec: 0 };
  totals: LevelStats = { kills: 0, totalEnemies: 0, secrets: 0, totalSecrets: 0, timeSec: 0 };

  onLevelComplete: () => void = () => {};
  onPlayerDied: () => void = () => {};

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, post: PostFX, seed: string) {
    this.scene = scene;
    this.camera = camera;
    this.post = post;
    this.seed = seed;
    this.lightMgr = new LightManager(scene);
    scene.add(this.particles.points);
    scene.add(camera);
    camera.add(this.weapons.root);
  }

  get hasLevel(): boolean {
    return this.level !== undefined;
  }

  /** Start/resume the audio context (must be called from a user gesture). */
  audioOn(): void {
    ensureAudio();
    this.music.start();
  }

  /** Pan/volume of a world position relative to the local player's ears. */
  spatialFor(x: number, z: number): Spatial {
    return spatial(this.player.x, this.player.z, this.player.yaw, x, z);
  }

  get isClient(): boolean {
    return this.net !== null && !this.net.isHost;
  }

  get isHost(): boolean {
    return this.net !== null && this.net.isHost;
  }

  attachNet(net: NetSession): void {
    this.net = net;
  }

  detachNet(): void {
    this.net = null;
    this.playerCount = 1;
  }

  /** Start a fresh run: reset inventory and stats, load level 0. */
  startRun(seed: string, playerCount = this.net?.playerCount ?? 1): void {
    this.seed = seed;
    this.totals = { kills: 0, totalEnemies: 0, secrets: 0, totalSecrets: 0, timeSec: 0 };
    this.player.health = 100;
    this.player.armor = 0;
    this.weapons.reset();
    this.loadLevel(0, playerCount);
  }

  /** Enter a level announced by the co-op host (fresh joiners get a reset). */
  netStart(seed: string, level: number, players: number): void {
    const fresh = !this.hasLevel || this.seed !== seed || level === 0;
    this.seed = seed;
    if (fresh) {
      this.totals = { kills: 0, totalEnemies: 0, secrets: 0, totalSecrets: 0, timeSec: 0 };
      this.player.health = 100;
      this.player.armor = 0;
      this.weapons.reset();
    }
    this.loadLevel(level, players);
  }

  loadLevel(levelIndex: number, playerCount = this.playerCount): void {
    // tear down previous
    if (this.levelMesh) {
      this.scene.remove(this.levelMesh.group);
      this.levelMesh.dispose();
      this.materials.dispose();
    }
    if (this.doors) this.scene.remove(this.doors.group);
    this.scene.remove(this.pickupGroup);
    if (this.exitPortal) this.scene.remove(this.exitPortal);
    for (const e of this.enemies) e.destroy(this);
    for (const p of this.projectiles) if (!p.dead) this.scene.remove(p.mesh);
    this.enemies = [];
    this.projectiles = [];
    this.pickups = [];
    this.keys.clear();
    this.levelDone = false;

    this.levelIndex = levelIndex;
    this.playerCount = playerCount;
    this.level = generateLevel({ seed: this.seed, levelIndex, playerCount });
    this.materials = new LevelMaterials(`${this.seed}:${levelIndex}`);
    this.levelMesh = buildLevelMesh(this.level, this.materials);
    this.scene.add(this.levelMesh.group);
    this.lightMgr.setSpawns(this.level.lights);

    this.doors = new DoorSystem(this.level, this.materials);
    this.doors.onOpen = (x, z) => sfx.door(this.spatialFor(x, z));
    this.scene.add(this.doors.group);

    const rng = mulberry32(hashSeed(`${this.seed}:${levelIndex}:mobs`));
    this.level.enemies.forEach((s, i) => {
      const e = new Enemy(s.type, s.x, s.z, rng, this);
      e.spawnIndex = i;
      this.enemies.push(e);
    });

    this.pickupGroup = new THREE.Group();
    for (const it of this.level.items) {
      const p = new Pickup(it.type, it.x, it.z, this.level);
      this.pickups.push(p);
      this.pickupGroup.add(p.mesh);
    }
    this.scene.add(this.pickupGroup);

    if (this.level.exit) {
      const c = cellAtWorld(this.level, this.level.exit.x, this.level.exit.z);
      this.exitPortal = new THREE.Mesh(
        new THREE.TorusGeometry(0.8, 0.12, 10, 28),
        new THREE.MeshStandardMaterial({ color: 0x66ff99, emissive: 0x33ff77, emissiveIntensity: 1.6 }),
      );
      this.exitPortal.position.set(this.level.exit.x, (c?.floorH ?? 0) + 1.3, this.level.exit.z);
      this.scene.add(this.exitPortal);
    }

    this.stats = { kills: 0, totalEnemies: this.enemies.length, secrets: 0, totalSecrets: this.doors.secretsTotal, timeSec: 0 };
    this.player.spawnAt(this.level.spawn.x, this.level.spawn.z, this.level.spawn.angle, this.level);
    this.hud.setTag(`LVL ${levelIndex + 1}/${FINAL_LEVEL + 1} · ${this.seed}${this.net ? ` · ${playerCount}P` : ''}`);
    this.net?.onLevelLoaded();
  }

  private get bossAlive(): boolean {
    return this.enemies.some((e) => e.def.type === 'boss' && e.alive);
  }

  update(dt: number, input: Input): void {
    if (!this.hasLevel) return;
    const client = this.isClient;
    if (!this.levelDone) this.stats.timeSec += dt;

    const look = input.consumeMouseDelta();
    this.player.look(look.dx, look.dy);
    const move = input.consumeMove();
    this.player.update(dt, move, this.level);

    // use: doors
    if (move.use) {
      if (client) {
        this.net!.sendUse(this.player.x, this.player.z);
      } else {
        const res = this.doors.tryUse(this.player.x, this.player.z, this.keys);
        if (res.message) {
          this.hud.message(res.message);
          sfx.locked();
        }
        if (res.secret) {
          sfx.secret();
          this.stats.secrets++;
          this.hud.message('A SECRET IS REVEALED');
          this.net?.toastAll('A SECRET IS REVEALED');
        }
      }
    }

    const speed01 = Math.min(1, Math.hypot(this.player.velX, this.player.velZ) / 7);
    const fired = this.weapons.update(dt, move.fire, move.weaponSlot, speed01, this);
    if (fired) {
      if (this.weapons.current === 'pistol') sfx.pistol();
      else if (this.weapons.current === 'shotgun') {
        sfx.shotgun();
        this.shake = Math.min(1, this.shake + 0.22);
      } else sfx.plasma();
      if (!client) this.alert(this.player.x, this.player.z);
    }

    if (!client) {
      // authoritative sim
      for (const e of this.enemies) {
        e.update(dt, this);
        if (e.alive && e.awake) this.doors.enemyTouch(e.x, e.z);
      }
      this.enemies = this.enemies.filter((e) => {
        if (e.removeMe) {
          e.destroy(this);
          return false;
        }
        return true;
      });
      for (const p of this.projectiles) p.update(dt, this);
      this.projectiles = this.projectiles.filter((p) => !p.dead);
      this.doors.update(dt, [this.player, ...this.enemies.filter((e) => e.alive), ...(this.net?.aliveAvatars() ?? [])]);
      this.collectPickups();
      this.checkExit();
    }

    this.net?.tick(dt);
    this.particles.update(dt);

    // lava hurts (always local)
    const cell = cellAtWorld(this.level, this.player.x, this.player.z);
    if (cell && cell.flags & CellFlags.Lava && this.player.y <= cell.floorH + 0.05) {
      this.lavaTick -= dt;
      if (this.lavaTick <= 0) {
        this.lavaTick = 0.5;
        this.damagePlayer(8, this.player.x, this.player.z);
      }
    }

    // music follows combat pressure
    this.musicT -= dt;
    if (this.musicT <= 0) {
      this.musicT = 0.5;
      let near = 0;
      for (const e of this.enemies) {
        if (e.alive && e.awake && Math.hypot(e.x - this.player.x, e.z - this.player.z) < 26) near++;
      }
      this.music.setIntensity(Math.min(1, near / 4));
    }

    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.6);
    this.shake = Math.max(0, this.shake - dt * 3.2);
    this.post.setDamage(this.damageFlash);
    this.hud.update(dt);
    this.syncHud();
  }
  private lavaTick = 0;
  private exitHintT = 0;
  private musicT = 0;

  private checkExit(): void {
    if (!this.level.exit || this.levelDone) return;
    const near = (x: number, z: number) => Math.hypot(x - this.level.exit!.x, z - this.level.exit!.z) < EXIT_DIST;
    const anyAtExit =
      (this.player.health > 0 && near(this.player.x, this.player.z)) ||
      (this.net?.aliveAvatars().some((a) => near(a.x, a.z)) ?? false);
    if (!anyAtExit) return;
    if (this.levelIndex === FINAL_LEVEL && this.bossAlive) {
      this.exitHintT -= 1 / 60;
      if (this.exitHintT <= 0) {
        this.exitHintT = 3;
        this.hud.message('THE WARDEN STILL LIVES');
        this.net?.toastAll('THE WARDEN STILL LIVES');
      }
      return;
    }
    this.levelDone = true;
    sfx.portal();
    this.totals.kills += this.stats.kills;
    this.totals.totalEnemies += this.stats.totalEnemies;
    this.totals.secrets += this.stats.secrets;
    this.totals.totalSecrets += this.stats.totalSecrets;
    this.totals.timeSec += this.stats.timeSec;
    this.net?.broadcastComplete(this.stats);
    this.onLevelComplete();
  }

  /** Apply a pickup's effect to the local player. Returns HUD message, or null if it would be wasted (and !forced). */
  applyPickupEffect(type: ItemType, forced = false): string | null {
    const msg = this.applyPickupInner(type, forced);
    if (msg !== null) {
      if (type.startsWith('key')) sfx.keyPickup();
      else if (type === 'shotgun' || type === 'plasma') sfx.weaponPickup();
      else sfx.pickup();
    }
    return msg;
  }

  private applyPickupInner(type: ItemType, forced: boolean): string | null {
    const p = this.player;
    switch (type) {
      case 'health':
        if (!forced && p.health >= 100) return null;
        p.health = Math.min(100, p.health + 25);
        return 'MEDKIT +25';
      case 'armor':
        if (!forced && p.armor >= 100) return null;
        p.armor = Math.min(100, p.armor + 50);
        return 'ARMOR +50';
      case 'ammo_shell':
        if (!this.weapons.addAmmo('shell', 8) && !forced) return null;
        return 'SHELLS +8';
      case 'ammo_cell':
        if (!this.weapons.addAmmo('cell', 30) && !forced) return null;
        return 'CELLS +30';
      case 'key_red':
        this.keys.add('red');
        return 'THE RED KEY';
      case 'key_blue':
        this.keys.add('blue');
        return 'THE BLUE KEY';
      case 'shotgun':
        this.weapons.give('shotgun');
        this.weapons.addAmmo('shell', 8);
        return 'SHOTGUN';
      case 'plasma':
        this.weapons.give('plasma');
        this.weapons.addAmmo('cell', 40);
        return 'PLASMA RIFLE';
    }
  }

  private collectPickups(): void {
    const p = this.player;
    const avatars = this.net?.aliveAvatars() ?? [];
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      if (p.health > 0 && pk.inRange(p.x, p.y, p.z)) {
        const msg = this.applyPickupEffect(pk.type, false);
        if (msg === null) continue;
        pk.taken = true;
        this.pickupGroup.remove(pk.mesh);
        this.hud.message(msg);
        this.pickupBurst(pk);
        continue;
      }
      for (const a of avatars) {
        if (!pk.inRange(a.x, a.y, a.z)) continue;
        pk.taken = true;
        this.pickupGroup.remove(pk.mesh);
        // team keys live on the host too
        if (pk.type === 'key_red') this.keys.add('red');
        if (pk.type === 'key_blue') this.keys.add('blue');
        this.net!.sendPickup(a.peerId, pk.type);
        this.pickupBurst(pk);
        break;
      }
    }
  }

  private pickupBurst(pk: Pickup): void {
    this.particles.burst(pk.x, pk.baseY + 0.3, pk.z, {
      count: 8, color: 0xfff2c0, speed: 1.6, life: 0.4, size: 0.3, gravity: -1.5, drag: 2,
    });
  }

  render(alpha: number, time: number): void {
    if (!this.hasLevel) return;
    const frameDt = this.lastFrameT ? Math.min(0.1, time - this.lastFrameT) : 0.016;
    this.lastFrameT = time;
    const v = this.player.view(alpha);
    this.camera.position.set(v.x, v.y, v.z);
    this.camera.rotation.set(v.pitch, v.yaw, 0);
    if (this.shake > 0) {
      const s = this.shake * this.shake;
      this.camera.position.x += (Math.random() - 0.5) * 0.06 * s;
      this.camera.position.y += (Math.random() - 0.5) * 0.05 * s;
      this.camera.rotation.z += (Math.random() - 0.5) * 0.02 * s;
    }
    for (const e of this.enemies) e.syncRender(alpha);
    for (const p of this.projectiles) p.syncRender(alpha);
    this.weapons.syncRender();
    this.materials.update(time);
    this.lightMgr.update(v.x, v.z, time);
    this.net?.frame(frameDt);
    for (const pk of this.pickups) if (!pk.taken) pk.animate(time);
    if (this.exitPortal) {
      this.exitPortal.rotation.y = time * 1.2;
      const active = !(this.levelIndex === FINAL_LEVEL && this.bossAlive);
      (this.exitPortal.material as THREE.MeshStandardMaterial).emissiveIntensity = active ? 1.6 + Math.sin(time * 3) * 0.4 : 0.15;
    }
    this.post.update(time);
  }

  // ------------------------------------------------------------- combat api

  /** A player pulled the trigger (local viewmodel already animated). */
  playerFire(weapon: WeaponName, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, fromPeer: string | null = null): void {
    const def = WEAPON_DEFS[weapon];
    if (this.isClient && fromPeer === null) {
      // cosmetic feedback now; the host resolves real damage
      if (!def.projectile) {
        for (let i = 0; i < def.pellets; i++) {
          const [sx, sy, sz] = spreadDir(dx, dy, dz, def.spread);
          this.hitscan(ox, oy, oz, sx, sy, sz, 60, def.damage, true, { applyDamage: false });
        }
      }
      this.net!.sendFire(weapon, ox, oy, oz, dx, dy, dz);
      return;
    }
    if (def.projectile) {
      this.spawnProjectile({
        x: ox + dx * 0.5, y: oy + dy * 0.5 - 0.08, z: oz + dz * 0.5,
        vx: dx * 26, vy: dy * 26, vz: dz * 26,
        damage: def.damage,
        fromPlayer: true,
        color: 0x33aaff,
      });
      return;
    }
    for (let i = 0; i < def.pellets; i++) {
      const [sx, sy, sz] = spreadDir(dx, dy, dz, def.spread);
      this.hitscan(ox, oy, oz, sx, sy, sz, 60, def.damage, true, { fxExclude: fromPeer });
    }
  }

  /** Hitscan: walls + (optionally) enemies. */
  hitscan(
    ox: number, oy: number, oz: number,
    dx: number, dy: number, dz: number,
    maxDist: number, damage: number, hitEnemies: boolean,
    opts: { applyDamage?: boolean; fxExclude?: string | null } = {},
  ): void {
    const applyDamage = opts.applyDamage ?? true;
    const wall = castRay(this.level, ox, oy, oz, dx, dy, dz, maxDist);
    let dist = wall ? wall.dist : maxDist;
    let target: Enemy | null = null;
    if (hitEnemies) {
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const cx = e.x - ox;
        const cy = e.y + e.def.height * 0.55 - oy;
        const cz = e.z - oz;
        const t = cx * dx + cy * dy + cz * dz;
        if (t < 0 || t > dist) continue;
        const qx = ox + dx * t - e.x;
        const qy = oy + dy * t - (e.y + e.def.height * 0.55);
        const qz = oz + dz * t - e.z;
        if (qx * qx + qz * qz < e.def.radius * e.def.radius * 1.3 && Math.abs(qy) < e.def.height * 0.62) {
          dist = t;
          target = e;
        }
      }
    }
    const hx = ox + dx * dist;
    const hy = oy + dy * dist;
    const hz = oz + dz * dist;
    if (target) {
      if (applyDamage) target.hit(damage, this);
      this.particles.burst(hx, hy, hz, { count: 10, color: [0x8f0f0f, 0x400505], speed: 3, life: 0.5, size: 0.38, gravity: 7 });
      if (applyDamage && this.isHost) this.net!.sendHitFx(hx, hy, hz, 'blood', opts.fxExclude ?? null);
    } else if (wall) {
      this.particles.burst(hx, hy, hz, {
        count: 6, color: [0xffcc66, 0x886622], speed: 2.5, life: 0.3, size: 0.22, gravity: 4,
        dir: [wall.nx, 0.4, wall.nz], spread: 0.7,
      });
      if (applyDamage && this.isHost) this.net!.sendHitFx(hx, hy, hz, 'spark', opts.fxExclude ?? null);
    }
  }

  /** Living players this enemy AI can target (host/solo only). */
  getTargets(): CombatTarget[] {
    const out: CombatTarget[] = [];
    if (this.player.health > 0) {
      out.push({ x: this.player.x, y: this.player.y, z: this.player.z, health: this.player.health, peerId: null });
    }
    if (this.net?.isHost) out.push(...this.net.aliveAvatars());
    return out;
  }

  attackTarget(t: CombatTarget, damage: number): void {
    if (t.peerId === null) this.damagePlayer(damage, t.x, t.z);
    else this.net!.sendDamage(t.peerId, damage);
  }

  /** Enemy hitscan volley at a player, with a visible tracer. */
  enemyTracer(ox: number, oy: number, oz: number, target: CombatTarget, hitChance: number, damage: number): void {
    const tx = target.x - ox;
    const ty = target.y + 1.3 - oy;
    const tz = target.z - oz;
    const len = Math.hypot(tx, ty, tz) || 1;
    const steps = Math.min(10, Math.floor(len / 1.5));
    for (let i = 1; i <= steps; i++) {
      const t = (i / (steps + 1)) * len;
      this.particles.burst(ox + (tx / len) * t, oy + (ty / len) * t, oz + (tz / len) * t, {
        count: 1, color: 0xffe9a0, speed: 0.1, life: 0.12, size: 0.16, gravity: 0,
      });
    }
    if (Math.random() < hitChance) {
      this.attackTarget(target, damage);
    } else {
      this.particles.burst(target.x + (Math.random() - 0.5) * 1.4, target.y + 1 + (Math.random() - 0.5), target.z + (Math.random() - 0.5) * 1.4, {
        count: 4, color: 0xffcc66, speed: 2, life: 0.25, size: 0.18,
      });
    }
  }

  spawnProjectile(s: ProjectileSpawn): void {
    this.projectiles.push(new Projectile(s, this));
  }

  damagePlayer(dmg: number, _fromX: number, _fromZ: number): void {
    const p = this.player;
    if (p.health <= 0) return;
    const absorbed = Math.min(p.armor, Math.round(dmg * 0.5));
    p.armor -= absorbed;
    p.health -= dmg - absorbed;
    this.damageFlash = Math.min(1, this.damageFlash + 0.45 + dmg * 0.01);
    this.shake = Math.min(1, this.shake + 0.15 + dmg * 0.012);
    sfx.playerHurt();
    if (p.health <= 0) {
      p.health = 0;
      if (this.net) {
        // co-op: classic respawn at the level start, gear lost
        p.health = 100;
        p.armor = 0;
        this.weapons.reset();
        p.spawnAt(this.level.spawn.x, this.level.spawn.z, this.level.spawn.angle, this.level);
        this.damageFlash = 1;
        sfx.respawn();
        this.hud.message('FATE REWINDS YOU');
        this.net.toastAll('A MARINE HAS FALLEN');
      } else {
        this.onPlayerDied();
      }
    }
  }

  onEnemyDied(e: Enemy): void {
    this.stats.kills++;
    this.particles.burst(e.x, e.y + e.def.height * 0.5, e.z, {
      count: 26, color: [0x9f1111, 0x3a0404], speed: 4, life: 0.7, size: 0.5, gravity: 8,
    });
    sfx.enemyDie(this.spatialFor(e.x, e.z));
    if (e.def.type === 'boss') this.hud.message('THE WARDEN FALLS');
  }

  /** Wake enemies near a noise (gunfire). */
  alert(x: number, z: number): void {
    for (const e of this.enemies) {
      if (!e.alive || e.awake) continue;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d < ALERT_RADIUS && (d < CELL_SIZE * 3 || hasLineOfSight(this.level, x, 1.5, z, e.x, e.y + 1.5, e.z))) {
        e.awake = true;
      }
    }
  }

  private syncHud(): void {
    const a = this.weapons.def.ammo;
    this.hud.set(
      this.player.health,
      this.player.armor,
      this.weapons.current,
      a === 'none' ? null : this.weapons.ammo[a],
      this.keys,
    );
  }
}

/** Random cone spread around a direction. */
function spreadDir(dx: number, dy: number, dz: number, spread: number): [number, number, number] {
  // orthonormal basis around the direction
  const up = Math.abs(dy) > 0.99 ? [1, 0, 0] : [0, 1, 0];
  let rx = dy * up[2] - dz * up[1];
  let ry = dz * up[0] - dx * up[2];
  let rz = dx * up[1] - dy * up[0];
  const rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl;
  ry /= rl;
  rz /= rl;
  const ux = ry * dz - rz * dy;
  const uy = rz * dx - rx * dz;
  const uz = rx * dy - ry * dx;
  const a = (Math.random() * 2 - 1) * spread;
  const b = (Math.random() * 2 - 1) * spread;
  const sx = dx + rx * a + ux * b;
  const sy = dy + ry * a + uy * b;
  const sz = dz + rz * a + uz * b;
  const l = Math.hypot(sx, sy, sz) || 1;
  return [sx / l, sy / l, sz / l];
}

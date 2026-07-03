/** Weapons: defs, procedural viewmodels (camera-attached), firing, bob/recoil. */

import * as THREE from 'three';
import type { Game } from '../game';

export type WeaponName = 'pistol' | 'shotgun' | 'plasma';
export type AmmoType = 'none' | 'shell' | 'cell';

export interface WeaponDef {
  name: WeaponName;
  slot: number;
  damage: number; // per pellet
  pellets: number;
  spread: number; // radians
  cooldown: number;
  ammo: AmmoType;
  ammoPerShot: number;
  projectile: boolean;
  auto: boolean;
}

export const WEAPON_DEFS: Record<WeaponName, WeaponDef> = {
  pistol: { name: 'pistol', slot: 1, damage: 14, pellets: 1, spread: 0.018, cooldown: 0.34, ammo: 'none', ammoPerShot: 0, projectile: false, auto: false },
  shotgun: { name: 'shotgun', slot: 2, damage: 9, pellets: 7, spread: 0.075, cooldown: 0.95, ammo: 'shell', ammoPerShot: 1, projectile: false, auto: false },
  plasma: { name: 'plasma', slot: 3, damage: 22, pellets: 1, spread: 0.012, cooldown: 0.18, ammo: 'cell', ammoPerShot: 1, projectile: true, auto: true },
};

function metal(color: number, rough = 0.45): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.75 });
}

function buildViewModel(name: WeaponName): THREE.Group {
  const g = new THREE.Group();
  const dark = metal(0x2b2d33);
  const mid = metal(0x4a4d55);
  if (name === 'pistol') {
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.06, 0.24), mid);
    slide.position.set(0, 0.02, -0.1);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.13, 0.06), dark);
    grip.position.set(0, -0.07, 0);
    grip.rotation.x = 0.25;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.08, 8), dark);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, -0.26);
    g.add(slide, grip, barrel);
  } else if (name === 'shotgun') {
    for (const s of [-1, 1]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.5, 10), dark);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(s * 0.025, 0.02, -0.25);
      g.add(barrel);
    }
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.3), metal(0x4a3220, 0.8));
    stock.position.set(0, -0.03, 0.08);
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.14), metal(0x3a2a1a, 0.8));
    pump.position.set(0, -0.02, -0.28);
    g.add(stock, pump);
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.1, 0.34), mid);
    body.position.set(0, 0, -0.08);
    const coil = new THREE.Mesh(
      new THREE.TorusGeometry(0.05, 0.014, 8, 16),
      new THREE.MeshStandardMaterial({ color: 0x2299ff, emissive: 0x2299ff, emissiveIntensity: 2.2, roughness: 0.3 }),
    );
    coil.position.set(0, 0.01, -0.3);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.06), dark);
    grip.position.set(0, -0.09, 0.02);
    g.add(body, coil, grip);
  }
  return g;
}

export class WeaponSystem {
  readonly root = new THREE.Group(); // attach to camera
  private models = new Map<WeaponName, THREE.Group>();
  private flash: THREE.Mesh;
  private flashT = 0;
  current: WeaponName = 'pistol';
  owned = new Set<WeaponName>(['pistol']);
  ammo = { shell: 12, cell: 40 };
  maxAmmo = { shell: 50, cell: 200 };
  private cooldown = 0;
  private bobT = 0;
  private recoil = 0;
  private switchAnim = 0;

  constructor() {
    this.root.position.set(0.24, -0.22, -0.5);
    for (const name of Object.keys(WEAPON_DEFS) as WeaponName[]) {
      const m = buildViewModel(name);
      m.visible = name === this.current;
      this.models.set(name, m);
      this.root.add(m);
    }
    this.flash = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffcc55, transparent: true, opacity: 0.9 }),
    );
    this.flash.visible = false;
    this.flash.position.set(0, 0.02, -0.36);
    this.root.add(this.flash);
  }

  get def(): WeaponDef {
    return WEAPON_DEFS[this.current];
  }

  /** Fresh-run loadout. */
  reset(): void {
    this.owned = new Set(['pistol']);
    this.ammo = { shell: 12, cell: 40 };
    this.current = 'pistol';
    this.cooldown = 0;
    for (const [name, m] of this.models) m.visible = name === 'pistol';
  }

  give(name: WeaponName): void {
    this.owned.add(name);
    this.switchTo(WEAPON_DEFS[name].slot);
  }

  addAmmo(type: 'shell' | 'cell', n: number): boolean {
    if (this.ammo[type] >= this.maxAmmo[type]) return false;
    this.ammo[type] = Math.min(this.maxAmmo[type], this.ammo[type] + n);
    return true;
  }

  switchTo(slot: number): void {
    const target = (Object.values(WEAPON_DEFS).find((d) => d.slot === slot) ?? this.def).name;
    if (target === this.current || !this.owned.has(target)) return;
    this.current = target;
    this.switchAnim = 0.25;
    for (const [name, m] of this.models) m.visible = name === target;
  }

  /** Called each sim tick. Returns true if a shot was fired (for audio/alerts). */
  update(dt: number, wantFire: boolean, slotPressed: number, moveSpeed01: number, game: Game): boolean {
    if (slotPressed) this.switchTo(slotPressed);
    this.cooldown -= dt;
    this.flashT -= dt;
    this.switchAnim = Math.max(0, this.switchAnim - dt);
    this.recoil = Math.max(0, this.recoil - dt * 4);
    this.bobT += dt * (1 + moveSpeed01 * 6);
    this.flash.visible = this.flashT > 0;

    let fired = false;
    const d = this.def;
    if (wantFire && this.cooldown <= 0 && this.switchAnim <= 0) {
      if (d.ammo === 'none' || this.ammo[d.ammo] >= d.ammoPerShot) {
        if (d.ammo !== 'none') this.ammo[d.ammo] -= d.ammoPerShot;
        this.fire(game);
        this.cooldown = d.cooldown;
        this.recoil = 1;
        this.flashT = 0.06;
        fired = true;
      } else {
        // dry click -> auto-switch down to pistol
        this.switchTo(1);
        this.cooldown = 0.3;
      }
    }
    return fired;
  }

  private fire(game: Game): void {
    const cam = game.camera;
    const origin = new THREE.Vector3();
    cam.getWorldPosition(origin);
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    game.playerFire(this.current, origin.x, origin.y, origin.z, dir.x, dir.y, dir.z);
  }

  /** Per-frame viewmodel motion. */
  syncRender(): void {
    const kick = this.recoil * this.recoil;
    const raise = this.switchAnim > 0 ? this.switchAnim / 0.25 : 0;
    this.root.position.set(
      0.24 + Math.sin(this.bobT * 1.1) * 0.006,
      -0.22 + Math.abs(Math.sin(this.bobT * 2.2)) * 0.012 - raise * 0.25,
      -0.5 + kick * 0.07,
    );
    this.root.rotation.set(kick * 0.12 - raise * 0.6, 0, Math.sin(this.bobT * 1.1) * 0.004);
    if (this.flash.visible) {
      this.flash.scale.setScalar(0.8 + Math.random() * 0.6);
    }
  }
}

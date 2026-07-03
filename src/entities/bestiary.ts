/** Enemy definitions + procedural low-poly rigs assembled from primitives. */

import * as THREE from 'three';
import type { EnemyType } from '../world/level';
import type { Rng } from '../core/rng';

export interface EnemyDef {
  type: EnemyType;
  name: string;
  health: number;
  speed: number;
  radius: number;
  height: number;
  eyeHeight: number;
  meleeRange: number; // 0 = no melee
  attackRange: number; // ranged attack distance (0 = melee only)
  attackDamage: number;
  attackCooldown: number;
  windup: number; // seconds between attack start and damage
  projectile: boolean;
  painChance: number;
  hovers: boolean;
}

export const ENEMY_DEFS: Record<EnemyType, EnemyDef> = {
  rusher: {
    type: 'rusher', name: 'Hollow',
    health: 60, speed: 4.6, radius: 0.4, height: 1.7, eyeHeight: 1.5,
    meleeRange: 1.1, attackRange: 0, attackDamage: 12, attackCooldown: 1.0, windup: 0.35,
    projectile: false, painChance: 0.55, hovers: false,
  },
  grunt: {
    type: 'grunt', name: 'Husk',
    health: 45, speed: 2.8, radius: 0.4, height: 1.8, eyeHeight: 1.6,
    meleeRange: 0, attackRange: 16, attackDamage: 7, attackCooldown: 1.6, windup: 0.45,
    projectile: false, painChance: 0.7, hovers: false,
  },
  caster: {
    type: 'caster', name: 'Cinder',
    health: 90, speed: 2.2, radius: 0.45, height: 1.9, eyeHeight: 1.4,
    meleeRange: 0, attackRange: 20, attackDamage: 14, attackCooldown: 2.2, windup: 0.6,
    projectile: true, painChance: 0.35, hovers: true,
  },
  boss: {
    type: 'boss', name: 'Fate Warden',
    health: 900, speed: 3.2, radius: 0.9, height: 3.2, eyeHeight: 2.8,
    meleeRange: 2.0, attackRange: 24, attackDamage: 22, attackCooldown: 1.8, windup: 0.5,
    projectile: true, painChance: 0.08, hovers: false,
  },
};

export type AnimState = 'idle' | 'walk' | 'attack' | 'pain' | 'dead';

export interface EnemyRig {
  root: THREE.Group;
  animate: (state: AnimState, t: number, stateT: number) => void;
  dispose: () => void;
}

function mat(color: number, rough = 0.85, emissive = 0, emissiveColor = color): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: rough,
    metalness: 0.05,
    emissive: emissiveColor,
    emissiveIntensity: emissive,
  });
}

function box(w: number, h: number, d: number, m: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  return mesh;
}

/** Shift a color's hue/brightness a little so individuals differ. */
function vary(rng: Rng, base: number, amount = 0.08): number {
  const c = new THREE.Color(base);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(
    (hsl.h + (rng() - 0.5) * amount + 1) % 1,
    Math.min(1, Math.max(0, hsl.s + (rng() - 0.5) * amount)),
    Math.min(1, Math.max(0, hsl.l + (rng() - 0.5) * amount)),
  );
  return c.getHex();
}

interface Humanoid {
  root: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
}

/** Generic biped scaffold; limbs pivot at their attachment joints. */
function humanoid(skin: THREE.Material, scale = 1): Humanoid {
  const root = new THREE.Group();
  const torso = new THREE.Group();
  torso.position.y = 0.95 * scale;
  const chest = box(0.55 * scale, 0.62 * scale, 0.32 * scale, skin);
  chest.position.y = 0.32 * scale;
  torso.add(chest);
  root.add(torso);

  const head = new THREE.Group();
  head.position.y = 0.72 * scale;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.17 * scale, 8, 7), skin);
  skull.position.y = 0.12 * scale;
  head.add(skull);
  torso.add(head);

  const mkLimb = (x: number, y: number, len: number, thick: number): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    const seg = box(thick, len, thick, skin);
    seg.position.y = -len / 2;
    g.add(seg);
    return g;
  };
  const armL = mkLimb(-0.36 * scale, 0.55 * scale, 0.62 * scale, 0.13 * scale);
  const armR = mkLimb(0.36 * scale, 0.55 * scale, 0.62 * scale, 0.13 * scale);
  torso.add(armL, armR);
  const legL = mkLimb(-0.16 * scale, 0, 0.92 * scale, 0.16 * scale);
  const legR = mkLimb(0.16 * scale, 0, 0.92 * scale, 0.16 * scale);
  legL.position.y = 0.95 * scale;
  legR.position.y = 0.95 * scale;
  root.add(legL, legR);
  return { root, torso, head, armL, armR, legL, legR };
}

function addHorns(head: THREE.Group, m: THREE.Material, scale: number, angle = 0.5): void {
  for (const s of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.05 * scale, 0.28 * scale, 5), m);
    horn.position.set(s * 0.13 * scale, 0.24 * scale, 0);
    horn.rotation.z = -s * angle;
    head.add(horn);
  }
}

function addEyes(head: THREE.Group, scale: number, color = 0xff2200): void {
  const m = mat(color, 0.4, 2.5, color);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035 * scale, 6, 5), m);
    eye.position.set(s * 0.07 * scale, 0.12 * scale, 0.15 * scale);
    head.add(eye);
  }
}

const swing = (t: number, rate: number, amp: number, phase = 0) => Math.sin(t * rate + phase) * amp;

function bipedAnimate(h: Humanoid, def: EnemyDef) {
  return (state: AnimState, t: number, stateT: number): void => {
    if (state === 'dead') {
      const k = Math.min(1, stateT * 2.2);
      h.root.rotation.x = (-Math.PI / 2) * k;
      h.root.position.y = -0.6 * k * k;
      return;
    }
    h.root.rotation.x = 0;
    const rate = def.speed * 2.6;
    if (state === 'walk') {
      h.legL.rotation.x = swing(t, rate, 0.7);
      h.legR.rotation.x = swing(t, rate, 0.7, Math.PI);
      h.armL.rotation.x = swing(t, rate, 0.5, Math.PI) - 0.2;
      h.armR.rotation.x = swing(t, rate, 0.5) - 0.2;
      h.torso.rotation.y = swing(t, rate, 0.06);
    } else if (state === 'attack') {
      const k = Math.min(1, stateT / def.windup);
      h.armL.rotation.x = -2.1 * k;
      h.armR.rotation.x = -2.1 * k;
      h.legL.rotation.x = 0;
      h.legR.rotation.x = 0;
    } else if (state === 'pain') {
      h.torso.rotation.x = -0.35;
      h.armL.rotation.x = 0.4;
      h.armR.rotation.x = 0.4;
    } else {
      h.legL.rotation.x = 0;
      h.legR.rotation.x = 0;
      h.armL.rotation.x = swing(t, 1.2, 0.06) - 0.1;
      h.armR.rotation.x = swing(t, 1.2, 0.06, 1.3) - 0.1;
      h.torso.rotation.x = 0;
    }
    if (state !== 'pain') h.torso.rotation.x = state === 'walk' ? 0.12 : h.torso.rotation.x;
  };
}

export function buildEnemyRig(type: EnemyType, rng: Rng): EnemyRig {
  const def = ENEMY_DEFS[type];
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  if (type === 'rusher') {
    const skin = track(mat(vary(rng, 0x8a3a24)));
    const bone = track(mat(vary(rng, 0xcabb9d), 0.6));
    const h = humanoid(skin);
    addHorns(h.head, bone, 1, 0.55);
    addEyes(h.head, 1, 0xffcc22);
    // claws
    for (const arm of [h.armL, h.armR]) {
      for (let i = -1; i <= 1; i++) {
        const claw = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.16, 4), bone);
        claw.position.set(i * 0.05, -0.68, 0.02);
        claw.rotation.x = Math.PI;
        arm.add(claw);
      }
    }
    const animate = bipedAnimate(h, def);
    return { root: h.root, animate, dispose: () => disposables.forEach((d) => d.dispose()) };
  }

  if (type === 'grunt') {
    const skin = track(mat(vary(rng, 0x5a6a4a)));
    const metal = track(mat(0x3a3d42, 0.45));
    const h = humanoid(skin);
    addEyes(h.head, 1, 0x77ff66);
    // gun arm
    const gun = box(0.1, 0.1, 0.55, metal);
    gun.position.set(0, -0.6, 0.18);
    h.armR.add(gun);
    // shoulder plate
    const plate = box(0.2, 0.12, 0.3, metal);
    plate.position.set(0.36, 0.62, 0);
    h.torso.add(plate);
    const base = bipedAnimate(h, def);
    const animate = (state: AnimState, t: number, stateT: number): void => {
      base(state, t, stateT);
      if (state === 'attack') {
        h.armR.rotation.x = -Math.PI / 2; // level the gun
        h.armL.rotation.x = -0.3;
      }
    };
    return { root: h.root, animate, dispose: () => disposables.forEach((d) => d.dispose()) };
  }

  if (type === 'caster') {
    const robe = track(mat(vary(rng, 0x2c1a30), 0.95));
    const emberM = track(mat(0xff6a1a, 0.4, 3, 0xff6a1a));
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.6, 8, 1, true), robe);
    skirt.position.y = 0.9;
    body.add(skirt);
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 7), robe);
    hood.position.y = 1.85;
    body.add(hood);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 7), emberM);
    core.position.set(0, 1.35, 0.15);
    body.add(core);
    const arms: THREE.Group[] = [];
    for (const s of [-1, 1]) {
      const a = new THREE.Group();
      a.position.set(s * 0.4, 1.5, 0);
      const seg = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.7, 5), robe);
      seg.position.y = -0.35;
      a.add(seg);
      body.add(a);
      arms.push(a);
    }
    const animate = (state: AnimState, t: number, stateT: number): void => {
      if (state === 'dead') {
        const k = Math.min(1, stateT * 1.8);
        body.scale.setScalar(Math.max(0.01, 1 - k));
        body.position.y = -k * 0.4;
        return;
      }
      body.position.y = Math.sin(t * 2.1) * 0.12;
      body.rotation.y = Math.sin(t * 0.7) * 0.15;
      const cast = state === 'attack' ? Math.min(1, stateT / def.windup) : 0;
      core.scale.setScalar(1 + cast * 1.6 + Math.sin(t * 5) * 0.08);
      for (let i = 0; i < arms.length; i++) {
        arms[i].rotation.z = (i === 0 ? 1 : -1) * (0.3 + cast * 1.1);
        arms[i].rotation.x = -0.4 - cast * 0.8;
      }
      if (state === 'pain') body.rotation.x = -0.3;
      else body.rotation.x = 0;
    };
    return { root, animate, dispose: () => disposables.forEach((d) => d.dispose()) };
  }

  // boss
  const skin = track(mat(vary(rng, 0x501818, 0.04)));
  const bone = track(mat(0xd9c9a0, 0.55));
  const h = humanoid(skin, 1.9);
  addHorns(h.head, bone, 1.9, 0.75);
  addEyes(h.head, 1.9, 0xff3300);
  for (const s of [-1, 1]) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.5, 5), bone);
    spike.position.set(s * 0.72, 1.25, 0);
    spike.rotation.z = -s * 0.9;
    h.torso.add(spike);
  }
  const animate = bipedAnimate(h, ENEMY_DEFS.boss);
  return { root: h.root, animate, dispose: () => disposables.forEach((d) => d.dispose()) };
}

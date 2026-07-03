/** Floating pickups: health, armor, ammo, keys, weapons. */

import * as THREE from 'three';
import { cellAtWorld, type ItemType, type LevelData } from '../world/level';

const COLLECT_DIST = 0.9;

function mat(color: number, glow = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.3, emissive: color, emissiveIntensity: glow });
}

function buildMesh(type: ItemType): THREE.Object3D {
  const g = new THREE.Group();
  switch (type) {
    case 'health': {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.18, 0.34), mat(0xdddDD8));
      const crossA = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.07), mat(0xcc2222, 0.35));
      const crossB = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.2, 0.22), mat(0xcc2222, 0.35));
      crossA.position.y = crossB.position.y = 0.05;
      g.add(base, crossA, crossB);
      break;
    }
    case 'armor': {
      const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.3, 6), mat(0x2a8f3c, 0.3));
      g.add(vest);
      break;
    }
    case 'ammo_shell': {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.2), mat(0x7a5a2a));
      for (let i = 0; i < 3; i++) {
        const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.14, 6), mat(0xcc3333, 0.15));
        shell.position.set(-0.08 + i * 0.08, 0.13, 0);
        g.add(shell);
      }
      g.add(box);
      break;
    }
    case 'ammo_cell': {
      const cell = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.26, 0.2), mat(0x1a6a8a, 0.5));
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.22), mat(0x33ccff, 1.4));
      g.add(cell, stripe);
      break;
    }
    case 'key_red':
    case 'key_blue': {
      const color = type === 'key_red' ? 0xff2222 : 0x2266ff;
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), mat(color, 1.6));
      gem.position.y = 0.15;
      g.add(gem);
      break;
    }
    case 'shotgun': {
      for (const s of [-1, 1]) {
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.85, 8), mat(0x2b2d33));
        barrel.rotation.z = Math.PI / 2;
        barrel.position.set(0, 0.1, s * 0.04);
        g.add(barrel);
      }
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.12), mat(0x4a3220));
      stock.position.set(-0.5, 0.08, 0);
      g.add(stock);
      break;
    }
    case 'plasma': {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.16, 0.16), mat(0x4a4d55));
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.024, 8, 14), mat(0x2299ff, 2));
      coil.rotation.y = Math.PI / 2;
      coil.position.set(0.32, 0.02, 0);
      body.position.y = 0.02;
      g.add(body, coil);
      break;
    }
  }
  return g;
}

export class Pickup {
  readonly mesh: THREE.Object3D;
  readonly baseY: number;
  taken = false;

  constructor(readonly type: ItemType, readonly x: number, readonly z: number, level: LevelData) {
    this.mesh = buildMesh(type);
    this.baseY = (cellAtWorld(level, x, z)?.floorH ?? 0) + 0.28;
    this.mesh.position.set(x, this.baseY, z);
  }

  /** bob + spin */
  animate(time: number): void {
    this.mesh.rotation.y = time * 1.6 + this.x;
    this.mesh.position.y = this.baseY + Math.sin(time * 2.2 + this.x * 0.7) * 0.06;
  }

  inRange(px: number, py: number, pz: number): boolean {
    return Math.hypot(this.x - px, this.z - pz) < COLLECT_DIST && Math.abs(this.baseY - py) < 1.6;
  }
}

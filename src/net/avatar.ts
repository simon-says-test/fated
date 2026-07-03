/** Remote-player marine rig: simple tinted biped, smoothed toward network state. */

import * as THREE from 'three';
import type { PlayerState } from './protocol';

const TINTS = [0x3a7bd5, 0x2fa860, 0xc9a227, 0xb04ac9, 0xd45537, 0x38b8b0];

function tintFor(peerId: string): number {
  let h = 0;
  for (let i = 0; i < peerId.length; i++) h = (h * 31 + peerId.charCodeAt(i)) | 0;
  return TINTS[Math.abs(h) % TINTS.length];
}

export class Avatar {
  readonly root = new THREE.Group();
  state: PlayerState = { x: 0, y: 0, z: 0, yaw: 0, health: 100, weapon: 'pistol' };
  private legL: THREE.Mesh;
  private legR: THREE.Mesh;
  private walkT = 0;
  private lastX = 0;
  private lastZ = 0;
  private mats: THREE.MeshStandardMaterial[] = [];
  hasState = false;

  constructor(peerId: string) {
    const tint = tintFor(peerId);
    const armor = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.55, metalness: 0.35 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x23252a, roughness: 0.6, metalness: 0.4 });
    const visor = new THREE.MeshStandardMaterial({ color: 0x1a3040, roughness: 0.2, metalness: 0.8, emissive: 0x66ccff, emissiveIntensity: 0.5 });
    this.mats.push(armor, dark, visor);

    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.6, 0.3), armor);
    chest.position.y = 1.22;
    const belly = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.26), dark);
    belly.position.y = 0.85;
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 7), armor);
    helmet.position.y = 1.68;
    const visorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.1), visor);
    visorMesh.position.set(0, 1.68, 0.12);
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 0.42), dark);
    gun.position.set(0.24, 1.15, 0.25);
    this.legL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.72, 0.16), dark);
    this.legR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.72, 0.16), dark);
    this.legL.position.set(-0.14, 0.36, 0);
    this.legR.position.set(0.14, 0.36, 0);
    this.root.add(chest, belly, helmet, visorMesh, gun, this.legL, this.legR);
  }

  applyState(s: PlayerState): void {
    if (!this.hasState) {
      this.root.position.set(s.x, s.y, s.z);
      this.lastX = s.x;
      this.lastZ = s.z;
    }
    this.state = s;
    this.hasState = true;
  }

  /** Smooth toward the latest network state; call every render frame. */
  update(dt: number): void {
    const k = Math.min(1, 12 * dt);
    const p = this.root.position;
    p.x += (this.state.x - p.x) * k;
    p.y += (this.state.y - p.y) * k;
    p.z += (this.state.z - p.z) * k;
    let dyaw = this.state.yaw - this.root.rotation.y;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    this.root.rotation.y += dyaw * k;
    // walk cycle from actual movement
    const moved = Math.hypot(p.x - this.lastX, p.z - this.lastZ);
    this.lastX = p.x;
    this.lastZ = p.z;
    this.walkT += moved * 6;
    const sw = Math.sin(this.walkT) * Math.min(0.6, moved * 60);
    this.legL.rotation.x = sw;
    this.legR.rotation.x = -sw;
    this.root.visible = this.state.health > 0;
  }

  dispose(): void {
    this.mats.forEach((m) => m.dispose());
  }
}

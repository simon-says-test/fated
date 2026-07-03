/** Theme-aware level materials driven by the procedural texture atlas, plus the animated lava shader. */

import * as THREE from 'three';
import { generateLevelTextures, type LevelTextures, type SurfaceTex } from '../gen/texgen/atlas';
import { Theme } from './level';

export type SurfaceKind = 'floor' | 'ceil' | 'wall';

const LAVA_VERT = /* glsl */ `
#include <fog_pars_vertex>
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const LAVA_FRAG = /* glsl */ `
#include <fog_pars_fragment>
uniform float uTime;
varying vec2 vUv;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += noise(p) * a;
    p *= 2.03;
    a *= 0.5;
  }
  return s;
}

void main() {
  vec2 p = vUv * 1.6;
  vec2 q = vec2(fbm(p + uTime * 0.07), fbm(p + vec2(5.2, 1.3) - uTime * 0.05));
  float n = fbm(p + q * 1.8);
  // hot core -> cooling crust
  vec3 hot = vec3(1.6, 1.05, 0.25);
  vec3 mid = vec3(0.95, 0.2, 0.02);
  vec3 crust = vec3(0.07, 0.02, 0.015);
  vec3 col = mix(hot, mid, smoothstep(0.25, 0.62, n));
  col = mix(col, crust, smoothstep(0.58, 0.82, n));
  // slow pulsing
  col *= 0.9 + 0.15 * sin(uTime * 0.8 + n * 6.283);
  gl_FragColor = vec4(col, 1.0);
  #include <fog_fragment>
}`;

export class LevelMaterials {
  private tex: LevelTextures;
  private cache = new Map<string, THREE.MeshStandardMaterial>();
  readonly lava: THREE.ShaderMaterial;

  constructor(seed: string) {
    this.tex = generateLevelTextures(seed);
    this.lava = new THREE.ShaderMaterial({
      vertexShader: LAVA_VERT,
      fragmentShader: LAVA_FRAG,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
      fog: true,
    });
  }

  private fromTex(t: SurfaceTex): THREE.MeshStandardMaterial {
    const params: THREE.MeshStandardMaterialParameters = {
      map: t.map,
      normalMap: t.normalMap,
      roughness: t.roughness,
      metalness: t.metalness,
    };
    if (t.emissiveMap) {
      params.emissiveMap = t.emissiveMap;
      params.emissive = new THREE.Color(0xffffff);
      params.emissiveIntensity = 1.0;
    }
    return new THREE.MeshStandardMaterial(params);
  }

  get(surface: SurfaceKind, theme: number): THREE.Material {
    if (surface === 'floor' && theme === Theme.Lava) return this.lava;
    const key = `${surface}:${theme}`;
    let m = this.cache.get(key);
    if (!m) {
      m = this.fromTex(this.tex[surface][theme] ?? this.tex[surface][Theme.Tech]);
      this.cache.set(key, m);
    }
    return m;
  }

  door(kind: 'plain' | 'red' | 'blue'): THREE.MeshStandardMaterial {
    const key = `door:${kind}`;
    let m = this.cache.get(key);
    if (!m) {
      m = this.fromTex(kind === 'red' ? this.tex.doorRed : kind === 'blue' ? this.tex.doorBlue : this.tex.door);
      this.cache.set(key, m);
    }
    return m;
  }

  update(time: number): void {
    this.lava.uniforms.uTime.value = time;
  }

  dispose(): void {
    for (const m of this.cache.values()) m.dispose();
    this.lava.dispose();
    this.tex.dispose();
  }
}

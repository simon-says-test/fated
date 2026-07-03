/** Post stack: bloom for emissive glow, then vignette + film grain, then output. */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uDamage: { value: 0 }, // red flash when hurt (driven in Phase 4)
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uDamage;
    varying vec2 vUv;
    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    void main() {
      vec4 col = texture2D(tDiffuse, vUv);
      // vignette
      float d = distance(vUv, vec2(0.5));
      col.rgb *= 1.0 - smoothstep(0.42, 0.92, d) * 0.55;
      // film grain
      float g = hash(vUv * 731.7 + fract(uTime) * 913.1) - 0.5;
      col.rgb += g * 0.016;
      // damage flash: red creeping in from the edges
      col.rgb = mix(col.rgb, vec3(0.65, 0.03, 0.02), uDamage * smoothstep(0.15, 0.75, d));
      gl_FragColor = col;
    }`,
};

export interface PostFX {
  render: () => void;
  setSize: (w: number, h: number) => void;
  update: (time: number) => void;
  setDamage: (v: number) => void;
}

export function makePost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): PostFX {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.4, 0.35, 0.9);
  composer.addPass(bloom);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  composer.addPass(new OutputPass());
  return {
    render: () => composer.render(),
    setSize: (w, h) => composer.setSize(w, h),
    update: (time) => {
      grade.uniforms.uTime.value = time;
    },
    setDamage: (v) => {
      grade.uniforms.uDamage.value = v;
    },
  };
}

// @node: F17.7
// The fire on the crawling spiders: every flame on the screen is one quad of ONE instanced mesh (one draw call),
// turned to face the camera in the vertex shader. Each flame has its own random scale, tilt, flicker speed and phase
// (seeded, so tests repeat). The flame picture is made in code. No particles, no per-spider objects.
import {
  AdditiveBlending, DoubleSide, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial, Vector3, type Texture,
} from 'three';
import { makeFlameTexture } from './textures';

export interface FlameLook { scale: number; tilt: number; speed: number; phase: number }

/** Seeded random 0..1 (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random look of each flame: scale 0.7 to 1.3, tilt -0.35 to 0.35 rad, flicker 6 to 14 Hz, any phase. */
export function flameLooks(count: number, seed = 7): FlameLook[] {
  const r = seeded(seed);
  return Array.from({ length: count }, () => ({ scale: 0.7 + r() * 0.6, tilt: (r() - 0.5) * 0.7, speed: 6 + r() * 8, phase: r() * Math.PI * 2 }));
}

const VERT = /* glsl */ `
attribute float aScale;
attribute float aTilt;
attribute float aSpeed;
attribute float aPhase;
uniform float uTime;
varying vec2 vUv;
varying float vFlick;
void main() {
  vUv = uv;
  float f = 0.82 + 0.18 * sin(uTime * aSpeed + aPhase) * cos(uTime * aSpeed * 0.53 + aPhase * 1.7);
  vFlick = f;
  vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float size = length(instanceMatrix[0].xyz) * aScale;
  float c = cos(aTilt), s = sin(aTilt);
  vec2 p = vec2(position.x, position.y * f + 0.5 * (f - 1.0));
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  centre.xy += p * size;
  gl_Position = projectionMatrix * centre;
}`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform float uFade;
varying vec2 vUv;
varying float vFlick;
void main() {
  vec4 t = texture2D(uMap, vUv);
  gl_FragColor = vec4(t.rgb * (0.85 + 0.3 * vFlick), t.a * uFade);
}`;

export interface FlameField {
  mesh: InstancedMesh;
  capacity: number;
  /** Puts flame `i` at a world point with a world size; 0 size hides it. */
  place(i: number, x: number, y: number, z: number, size: number): void;
  setCount(n: number): void;
  /** Seconds; frozen at 0 with reduced motion. */
  tick(seconds: number): void;
  commit(): void;
  dispose(): void;
}

export function createFlameField(capacity: number, seed = 7): FlameField {
  const geo = new PlaneGeometry(1, 1.6);
  geo.translate(0, 0.8, 0); // the flame stands on its base
  const looks = flameLooks(capacity, seed);
  geo.setAttribute('aScale', new InstancedBufferAttribute(Float32Array.from(looks, (l) => l.scale), 1));
  geo.setAttribute('aTilt', new InstancedBufferAttribute(Float32Array.from(looks, (l) => l.tilt), 1));
  geo.setAttribute('aSpeed', new InstancedBufferAttribute(Float32Array.from(looks, (l) => l.speed), 1));
  geo.setAttribute('aPhase', new InstancedBufferAttribute(Float32Array.from(looks, (l) => l.phase), 1));
  const map: Texture = makeFlameTexture();
  const mat = new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uMap: { value: map }, uFade: { value: 1 } },
    vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
  });
  const mesh = new InstancedMesh(geo, mat, capacity);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  const m = new Matrix4();
  const s = new Vector3();
  return {
    mesh,
    capacity,
    place(i, x, y, z, size) {
      if (i < 0 || i >= capacity) return;
      s.setScalar(Math.max(0, size));
      m.makeScale(s.x, s.y, s.z).setPosition(x, y, z);
      mesh.setMatrixAt(i, m);
    },
    setCount(n) { mesh.count = Math.max(0, Math.min(capacity, n)); },
    tick(seconds) { mat.uniforms.uTime!.value = seconds; },
    commit() { mesh.instanceMatrix.needsUpdate = true; },
    dispose() { geo.dispose(); mat.dispose(); map.dispose(); mesh.dispose(); },
  };
}

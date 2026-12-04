// @node: F17.7
// Phase 5 D3: the portal's two custom shaders, ported from the user's portal viewer (no bloom, no post-processing).
//   - The vortex: the viewer's `portalShaderMat` (an fbm swirl, spiral arms and a rim band) with the Arcane Violet
//     palette. It reads the arch shape's own x and y from the vortex mesh's uv (the shape geometry's uv are its x and y),
//     so the viewer's local coordinates are unchanged. The values are the viewer's: 0.7 speed, 0.5 intensity.
//   - The basalt rock: `onBeforeCompile` on the glTF rock material. The vertex colour is the lava mask: it no longer
//     darkens the stone (the colour_fragment chunk is replaced) and it adds `lavaMask * 2.55 * uLavaBoost * pulse` to the
//     emissive light, so the crevices and the inner arch walls glow.
import { Color, DoubleSide, ShaderMaterial, type IUniform, type MeshStandardMaterial } from 'three';
import { SCREEN4_3D } from '../config/screen4Limits';

const P = SCREEN4_3D.portal;

/** The arch shape of the viewer, in the shape's own units: half its width and the height of its straight part. */
export const ARCH = { halfW: 0.7, straightH: 1.14 } as const;

export interface PortalUniforms {
  uTime: IUniform<number>;
  uSpeed: IUniform<number>;
  uIntensity: IUniform<number>;
  uHalfW: IUniform<number>;
  uStraightH: IUniform<number>;
  uColorCore: IUniform<Color>;
  uColorMid: IUniform<Color>;
  uColorRim: IUniform<Color>;
}

export interface LavaUniforms {
  uTime: IUniform<number>;
  uLavaBoost: IUniform<number>;
}

export function makePortalUniforms(): PortalUniforms {
  return {
    uTime: { value: 0 },
    uSpeed: { value: P.speed },
    uIntensity: { value: P.intensity },
    uHalfW: { value: ARCH.halfW },
    uStraightH: { value: ARCH.straightH },
    uColorCore: { value: new Color(P.palette.core) },
    uColorMid: { value: new Color(P.palette.mid) },
    uColorRim: { value: new Color(P.palette.rim) },
  };
}

export function makeLavaUniforms(): LavaUniforms {
  return { uTime: { value: 0 }, uLavaBoost: { value: P.lava.normal } };
}

const VORTEX_VERTEX = /* glsl */ `
  varying vec2 vLocalPos;
  void main() {
    vLocalPos = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const VORTEX_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uSpeed;
  uniform float uIntensity;
  uniform float uHalfW;
  uniform float uStraightH;
  uniform vec3 uColorCore;
  uniform vec3 uColorMid;
  uniform vec3 uColorRim;
  varying vec2 vLocalPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float t = uTime * uSpeed;
    vec2 p = vLocalPos;

    float dEdge;
    if (p.y > uStraightH) {
      dEdge = uHalfW - length(vec2(p.x, p.y - uStraightH));
    } else {
      dEdge = min(uHalfW - abs(p.x), p.y - 0.02);
    }

    vec2 center = vec2(0.0, (uStraightH + uHalfW) * 0.52);
    vec2 rel = (p - center) / vec2(uHalfW, uHalfW * 1.25);
    float r = length(rel);
    float ang = atan(rel.y, rel.x);

    float swirlAng = ang + 3.4 / (r + 0.32) - t * 1.45;
    vec2 swirlUV = vec2(cos(swirlAng), sin(swirlAng)) * (r * 2.6) + vec2(t * 0.25, -t * 0.38);
    float n1 = fbm(swirlUV * 1.35);
    float n2 = fbm(swirlUV * 2.4 - vec2(n1 * 1.4, t * 0.55));
    float filaments = pow(smoothstep(0.28, 0.86, n2), 1.6);

    float centerPull = exp(-r * 2.6);
    float spiralArms = 0.5 + 0.5 * sin(ang * 3.0 + r * 8.5 - t * 3.0 + n1 * 4.2);

    float rimNoise = fbm(p * 5.2 + vec2(0.0, -t * 1.8));
    float rimBand = smoothstep(0.22, 0.0, dEdge + (rimNoise - 0.5) * 0.09);
    float sharpRim = smoothstep(0.065, 0.0, dEdge);

    vec3 col = mix(uColorCore, uColorMid, clamp(filaments * 0.9 + spiralArms * 0.45 * (1.0 - centerPull * 0.65), 0.0, 1.0));
    col = mix(col, uColorRim, clamp(pow(filaments, 2.2) * 0.72 + rimBand * 0.92, 0.0, 1.0));
    col += uColorRim * sharpRim * 1.25;
    col = mix(col, uColorCore * 0.55, centerPull * 0.65);

    float alpha = smoothstep(-0.01, 0.04, dEdge) * (0.86 + 0.14 * rimBand);
    gl_FragColor = vec4(col * uIntensity, clamp(alpha, 0.0, 0.97));
  }
`;

/** The see-through vortex material (drawn after the stone, no depth write). */
export function makeVortexMaterial(uniforms: PortalUniforms): ShaderMaterial {
  const m = new ShaderMaterial({ uniforms: uniforms as unknown as Record<string, IUniform>, vertexShader: VORTEX_VERTEX, fragmentShader: VORTEX_FRAGMENT });
  m.transparent = true;
  m.depthWrite = false;
  m.side = DoubleSide;
  m.name = 'portal-vortex';
  return m;
}

/** The viewer's rock-glow patch, as strings (kept apart so a test can check them without a GPU). */
export const ROCK_GLOW = {
  uniforms: 'uniform float uLavaBoost;\n       uniform float uTime;',
  mask: 'vec3 lavaMask = vColor.rgb;',
  emissive: `float pulse = 0.92 + 0.08 * sin(uTime * 2.4 + vColor.r * 6.0);
       totalEmissiveRadiance += lavaMask * ${P.glow.rock.toFixed(2)} * uLavaBoost * pulse;`,
} as const;

/** Makes the rock glow through its vertex colours (the colours must stay on the geometry). */
export function applyRockGlow(rock: MeshStandardMaterial, uniforms: LavaUniforms): void {
  rock.vertexColors = true;
  rock.onBeforeCompile = (shader) => {
    shader.uniforms.uLavaBoost = uniforms.uLavaBoost;
    shader.uniforms.uTime = uniforms.uTime;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n       ${ROCK_GLOW.uniforms}`)
      .replace('#include <color_fragment>', ROCK_GLOW.mask)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n       ${ROCK_GLOW.emissive}`);
  };
  rock.customProgramCacheKey = () => 'portal-rock-glow';
  rock.needsUpdate = true;
}

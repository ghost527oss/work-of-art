// @node: F17.7 (the same rig is in the scene when Loading A compiles the shaders)
// @node: F17.9 (the Screen 4 lights)
// Screen 4's light rig, made in one place so Loading A's "3D shaders" step compiles exactly the programs Screen 4
// draws (three.js keys a material's program on the number and kind of lights and on the tone mapping). No shadows.
// Phase 5 D3: Screen 4 adds the portal viewer's two warm lava lights (`{ lava: true }`); Screen 5 keeps the five.
import { ACESFilmicToneMapping, DirectionalLight, HemisphereLight, PointLight, type Light } from 'three';
import { SCREEN4_3D } from '../config/screen4Limits';

export const CREW_TONE_MAPPING = ACESFilmicToneMapping;
export const CREW_EXPOSURE = 1.05;

export interface CrewLights {
  hemi: HemisphereLight;
  key: DirectionalLight;
  rim: DirectionalLight;
  /** The vortex's violet glow. */
  vortex: PointLight;
  /** A warm low fill in front of the portal, so its dark basalt reads against the charcoal picture. */
  portalFill: PointLight;
  /** Phase 5 D3 (Screen 4 only): the viewer's warm light on the stairs and its lava light over the platform. */
  stairWarm: PointLight | null;
  platformLava: PointLight | null;
  all: Light[];
  dispose(): void;
}

export function makeCrewLights(opts: { lava?: boolean } = {}): CrewLights {
  const L = SCREEN4_3D.portal.lights;
  const hemi = new HemisphereLight(0xc9c2e6, 0x2a1810, 1.15);
  const key = new DirectionalLight(0xffe2c0, 1.25);
  key.position.set(-600, 900, 900);
  const rim = new DirectionalLight(0x8a96ff, 0.55);
  rim.position.set(500, 600, -900);
  const vortex = new PointLight(opts.lava ? SCREEN4_3D.portal.palette.light : 0xa855f7, 1.6, 1, 0);
  const portalFill = new PointLight(0xff9a5a, 1.1, 1, 0);
  const all: Light[] = [hemi, key, rim, vortex, portalFill];
  let stairWarm: PointLight | null = null;
  let platformLava: PointLight | null = null;
  if (opts.lava) {
    // Intensity and distance are set by the scene once it knows the portal's scale (the falloff is in model units).
    stairWarm = new PointLight(L.stairWarm.color, 0, 1, L.stairWarm.decay);
    platformLava = new PointLight(L.platformLava.color, 0, 1, L.platformLava.decay);
    all.push(stairWarm, platformLava);
  }
  return { hemi, key, rim, vortex, portalFill, stairWarm, platformLava, all, dispose() { for (const l of all) l.dispose(); } };
}

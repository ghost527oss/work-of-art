// @node: F17.7
// The spider kit, built from the real AggressiveAnimal_Spider.fbx in Node through crewPrep's "Spider and fur" part:
// one parse, copies that share the one geometry, material and fur; the clips; a frozen watcher with no mixer; the
// URL modifier that keeps the FBX's own texture names from being fetched; dispose.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Mesh, MeshPhongMaterial, Object3D } from 'three';
import { BLANK_IMAGE, disposeCrewKit, fbxTextureUrl, loadSpider, takeCrewKit, type CrewKit } from '../src/three/crewPrep';
import { SPIDER_CLIPS, SPIDER_HELPERS } from '../src/three/spiderKit';
import { requested, restoreCrewAssets, stubCrewAssets } from './helpers/crewAssets';

const meshesOf = (o: Object3D) => o.getObjectsByProperty('isMesh', true) as Mesh[];

let kit: CrewKit;
beforeAll(async () => {
  stubCrewAssets();
  takeCrewKit(); // start from an empty slot
  await loadSpider(new AbortController().signal);
  kit = takeCrewKit()!;
});
afterAll(() => { disposeCrewKit(kit); restoreCrewAssets(); });

describe('the URL modifier', () => {
  it('turns every picture name into the blank image and leaves other URLs alone', () => {
    for (const u of ['Spider_D.png', 'a/b/c.JPG', 'fur.jpeg', 'x.tga', 'x.bmp', 'x.gif', 'x.dds', 'x.psd']) expect(fbxTextureUrl(u)).toBe(BLANK_IMAGE);
    expect(fbxTextureUrl('/asset/screen4/AggressiveAnimal_Spider.fbx')).toBe('/asset/screen4/AggressiveAnimal_Spider.fbx');
    expect(BLANK_IMAGE.startsWith('data:image/svg+xml,')).toBe(true);
  });
  it('the part fetched the FBX once and the fur once; any texture the FBX names went to the blank image', () => {
    expect(requested.filter((r) => r.startsWith('fetch:'))).toEqual(['fetch:/asset/screen4/AggressiveAnimal_Spider.fbx']);
    const textures = requested.filter((r) => r.startsWith('texture:'));
    expect(textures.filter((r) => r === 'texture:/asset/screen4/spider_fur.png')).toHaveLength(1);
    for (const r of textures) expect([`texture:${BLANK_IMAGE}`, 'texture:/asset/screen4/spider_fur.png']).toContain(r);
  });
});

describe('the kit', () => {
  it('has every clip the model carries', () => {
    expect([...kit.spiders!.clips.keys()].sort()).toEqual([...SPIDER_CLIPS].sort());
  });
  it('drops the empty helper groups', () => {
    const a = kit.spiders!.make(false);
    for (const n of SPIDER_HELPERS) expect(a.holder.getObjectByName(n)).toBeUndefined();
  });
  it('copies share the one geometry, the one material and the fur; each has its own bones', () => {
    const a = kit.spiders!.make(true);
    const b = kit.spiders!.make(true);
    const [ma] = meshesOf(a.holder);
    const [mb] = meshesOf(b.holder);
    expect(meshesOf(a.holder)).toHaveLength(1);
    expect(ma!.geometry).toBe(mb!.geometry);
    expect(ma!.material).toBe(mb!.material);
    expect((ma!.material as MeshPhongMaterial).map?.name).toBe('/asset/screen4/spider_fur.png');
    const tri = (ma!.geometry.index?.count ?? ma!.geometry.getAttribute('position').count) / 3;
    expect(tri).toBe(942);
    const bonesA = (ma as unknown as { skeleton: { bones: unknown[] } }).skeleton.bones;
    const bonesB = (mb as unknown as { skeleton: { bones: unknown[] } }).skeleton.bones;
    expect(bonesA).toHaveLength(28);
    expect(bonesA[0]).not.toBe(bonesB[0]);
  });
  it('a crawling copy has a mixer with an action per clip; a non-moving copy has none', () => {
    const moving = kit.spiders!.make(true);
    expect(moving.mixer).not.toBeNull();
    expect([...moving.actions.keys()].sort()).toEqual([...SPIDER_CLIPS].sort());
    const still = kit.spiders!.make(false);
    expect(still.mixer).toBeNull();
    expect(still.actions.size).toBe(0);
  });
  it('the watcher is posed once and frozen: no mixer, no actions, every matrix fixed', () => {
    const w = kit.spiders!.makeStill();
    expect(w.mixer).toBeNull();
    expect(w.actions.size).toBe(0);
    let auto = 0, all = 0;
    w.holder.traverse((o) => { all++; if (o.matrixAutoUpdate) auto++; });
    expect(all).toBeGreaterThan(29);
    expect(auto).toBe(0);
  });
  it('is normalised to body length 1 with its feet on y 0', async () => {
    const { Box3, Vector3 } = await import('three');
    const c = kit.spiders!.make(false);
    c.holder.updateMatrixWorld(true);
    const box = new Box3().setFromObject(c.holder);
    const size = box.getSize(new Vector3());
    expect(Math.max(size.x, size.z)).toBeCloseTo(1, 1);
    expect(box.min.y).toBeCloseTo(0, 1);
  });
});

describe('dispose', () => {
  it('frees the shared geometry, the material and the fur once', async () => {
    stubCrewAssets();
    await loadSpider(new AbortController().signal);
    const k = takeCrewKit()!;
    const c = k.spiders!.make(true);
    const [m] = meshesOf(c.holder);
    const mat = m!.material as MeshPhongMaterial;
    const fur = mat.map!;
    const counts = { geo: 0, mat: 0, fur: 0 };
    m!.geometry.addEventListener('dispose', () => counts.geo++);
    mat.addEventListener('dispose', () => counts.mat++);
    fur.addEventListener('dispose', () => counts.fur++);
    k.spiders!.dispose();
    expect(counts).toEqual({ geo: 1, mat: 1, fur: 1 });
    expect(c.holder.children).toHaveLength(0);
  });
});

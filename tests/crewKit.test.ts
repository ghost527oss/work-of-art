// @node: F17.7
// The skeleton kit and the kit slot, built from the real Skeleton_Warrior.glb and the two rig files in Node through
// crewPrep's parts: the eleven clips, four copies that share geometry and materials but not bones, the rig meshes
// freed, height 1 with feet on y 0, brighter eyes; one kit at a time, handed over once, freed by Back or by
// another screen; the "3D shaders" part needs the shared renderer.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AnimationClip, BoxGeometry, Box3, BufferGeometry, Mesh, MeshStandardMaterial, Object3D, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildSkeletonKit, disposeTree, pickClips, SKELETON_CLIPS } from '../src/three/crewKit';
import { compileKit, disposeCrewKit, loadPortal, loadRig, loadSkeletonModel, releaseCrewKit, takeCrewKit } from '../src/three/crewPrep';
import { releaseScreen } from '../src/three/scenePrep';
import { fileBytes, requested, restoreCrewAssets, stubCrewAssets } from './helpers/crewAssets';

const signal = () => new AbortController().signal;
const parse = (rel: string) => new GLTFLoader().parseAsync(fileBytes(rel), '');

beforeAll(() => { stubCrewAssets(); takeCrewKit(); });
afterAll(() => { releaseCrewKit(); restoreCrewAssets(); });

describe('pickClips and disposeTree (synthetic)', () => {
  it('takes the named clips, the first rig wins a shared name, and lists the missing ones', () => {
    const a = new AnimationClip('Idle_A', 1, []);
    const a2 = new AnimationClip('Idle_A', 2, []);
    const w = new AnimationClip('Walking_A', 1, []);
    const { clips, missing } = pickClips([{ animations: [a] }, { animations: [a2, w] }], ['Idle_A', 'Walking_A', 'Throw']);
    expect(clips.get('Idle_A')).toBe(a);
    expect(clips.get('Walking_A')).toBe(w);
    expect(missing).toEqual(['Throw']);
  });
  it('disposeTree frees every geometry, material and texture under a root', () => {
    const root = new Object3D();
    const tex = new Texture();
    const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ map: tex }));
    root.add(mesh);
    const freed: string[] = [];
    mesh.geometry.addEventListener('dispose', () => freed.push('geo'));
    (mesh.material as MeshStandardMaterial).addEventListener('dispose', () => freed.push('mat'));
    tex.addEventListener('dispose', () => freed.push('tex'));
    disposeTree(root);
    expect(freed.sort()).toEqual(['geo', 'mat', 'tex']);
  });
});

describe('buildSkeletonKit from the real files', () => {
  it('finds all eleven clips (Running_A joined for Screen 5), frees the rig meshes, and makes copies that share geometry but not bones', async () => {
    const [model, general, movement] = await Promise.all([parse('asset/screen3/Skeleton_Warrior.glb'), parse('assets/screen1/Rig_Medium_General.glb'), parse('assets/screen2/Rig_Medium_MovementBasic.glb')]);
    const rigGeos: BufferGeometry[] = [];
    for (const r of [general, movement]) r.scene.traverse((o) => { const m = o as Mesh; if (m.isMesh) rigGeos.push(m.geometry); });
    let rigFreed = 0;
    for (const g of rigGeos) g.addEventListener('dispose', () => rigFreed++);
    const kit = buildSkeletonKit(model.scene, [general, movement].map((g) => ({ scene: g.scene, animations: g.animations })));
    expect(kit.missing).toEqual([]);
    expect([...kit.clips.keys()]).toEqual([...SKELETON_CLIPS]);
    expect(rigFreed).toBe(rigGeos.length);

    const a = kit.make();
    const b = kit.make();
    const ma = a.holder.getObjectsByProperty('isSkinnedMesh', true) as Mesh[];
    const mb = b.holder.getObjectsByProperty('isSkinnedMesh', true) as Mesh[];
    expect(ma.length).toBeGreaterThan(0);
    expect(ma.map((m) => m.geometry)).toEqual(mb.map((m) => m.geometry));
    expect(ma.map((m) => m.material)).toEqual(mb.map((m) => m.material));
    expect(a.head).toBeDefined();
    expect(a.chest).toBeDefined();
    expect(a.head).not.toBe(b.head);
    expect(a.mixer).not.toBe(b.mixer);
    expect([...a.actions.keys()]).toEqual([...SKELETON_CLIPS]);

    a.holder.updateMatrixWorld(true);
    const box = new Box3().setFromObject(a.holder);
    expect(box.getSize(new Vector3()).y).toBeCloseTo(1, 2);
    expect(box.min.y).toBeCloseTo(0, 2);

    const eyes = a.holder.getObjectByName('Skeleton_Warrior_Eyes') as Mesh | undefined;
    expect((eyes?.material as MeshStandardMaterial | undefined)?.emissiveIntensity).toBe(1.4);

    const freed = new Set<object>();
    for (const m of ma) { m.geometry.addEventListener('dispose', () => freed.add(m.geometry)); (m.material as MeshStandardMaterial).addEventListener('dispose', () => freed.add(m.material as object)); }
    kit.dispose();
    expect(freed.size).toBe(new Set([...ma.map((m) => m.geometry), ...ma.map((m) => m.material)]).size);
    expect(a.holder.children).toHaveLength(0);
  });
});

describe('the kit slot (crewPrep)', () => {
  it('the parts fill one kit: portal, skeleton model, both rigs (then the four-copy kit), handed over once', async () => {
    await loadPortal(signal());
    await loadSkeletonModel(signal());
    await loadRig('general', signal());
    await loadRig('movement', signal());
    const k = takeCrewKit();
    expect(k?.portal?.meshes.size).toBe(5);
    expect(k?.skeletons?.clips.size).toBe(11);
    expect(k?.skeletonModel).toBeNull();
    expect(k?.rigs).toEqual([]);
    expect(takeCrewKit()).toBeNull();
    disposeCrewKit(k!);
  });
  it('a part that already has its thing does not load it again', async () => {
    await loadPortal(signal());
    const fetches = requested.filter((r) => r.startsWith('fetch:')).length;
    await loadPortal(signal());
    expect(requested.filter((r) => r.startsWith('fetch:')).length).toBe(fetches);
    disposeCrewKit(takeCrewKit()!);
  });
  it('a kit nobody took is freed by releaseScreen(4) (Back on Loading A, or another screen)', async () => {
    await loadPortal(signal());
    const spy = vi.spyOn(BufferGeometry.prototype, 'dispose');
    releaseScreen(4, []);
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(5); // the five merged portal meshes
    spy.mockRestore();
    expect(takeCrewKit()).toBeNull();
  });
  it('the "3D shaders" part needs the shared renderer and says so', async () => {
    await expect(compileKit(signal())).rejects.toThrow('there is no 3D renderer here');
    releaseCrewKit();
  });
});

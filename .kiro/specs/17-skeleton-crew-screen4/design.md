# Design: 17 skeleton-crew-screen4 (Phase 4, Screen 4, loading screens A and B, Screen 5 link)

Implements `requirements.md` in this folder. Status: **approved for W1 and W2** (Spec Step 2 of 3, revised 2026-12-03 for the final Screen 4 assets). Node family **F17**, plan id `P4-S4`.
Everything below was read from `main` at `512cb51`. Items marked **Inspect first** are named in a task and read again before that task edits anything.

## 0. Answers to the open questions
| Q | Answer used | Where it matters |
|---|---|---|
| Q1 | **Approved by the user (2026-12-03):** E1 (area-limited run) and E2 (stop and save keeps the bookmark). W10 may change `useCrewRun.ts` and `useHarness.ts` once it gets its "Go". | 11.1, 11.2, W10 |
| Q2 | With Preview closed, the run skips page measuring and recipes with its existing plain reasons. It never opens a hidden Sandbox. | 6.4 |
| Q3 | The first skeleton placed starts the run at once (Review mode). | 11.3 |
| Q4 | Loading A and B leap as soon as every part is finished **and** the warrior has reached the middle. There is no 5 s minimum. | 4.4 |
| Q5 | **Open.** `SCREEN4_ASSETS.loadingBg = null`, so the loading screens show a dark gradient and request no picture (no 404). | 4.5 |
| Q6 | After Complete, the block's spiders stay away until the next scan result. The "N left" text stays. | 13.3 |
| Q7 | **Open.** The Stop / Complete button sits in the painted stop frame at (866, 66), at the top, 63% across. | 5.2 |

## 1. What exists today (read from the repo)
| Need | Existing piece | Fact that shapes the design |
|---|---|---|
| Screen state | `src/store/shellView.ts` (F3.2), `src/hooks/useShell.ts` | `ShellView` is `studio`, `skeleton`, or `domain` + area. A move that is not allowed returns the same object. Tests set `shellStore` directly to `skeleton` or `domain` and render with `renderToStaticMarkup`. |
| Screen routing | `StudioLayout.tsx` (F3.5, F16.4) | `StudioRoot` draws the Stop bar on every screen except Screen 3. `StudioScreens` renders Screens 4 and 5 **statically** (not lazily); seven static-markup test files depend on that. |
| Session | `src/store/sessionRecord.ts` (strict zod, `ScreenSchema` = `studio`, `skeleton`, `domain`), `useSessionRestore.ts` (`applyScreen`, lines 86 to 90; `finish`, line 75) | The record must not gain new screen values. Restore tests (`sessionApply`, `sessionRestore`, `refreshMatrix`, `screen5Scan`, `phase2Rapid`) expect the shell to be exactly `skeleton` or `domain` after a restore. |
| Saved keys and Reset | `clearAllSession` and `SAVED_PARTS` in `sessionRecord.ts` | A new key must be added to both lists. |
| Preloader | `src/three/scenePrep.ts` (F1.7) | Parts are `model` or `image`, prepared one at a time with `PART_TIMEOUT_MS` (10 s). A failure is skipped with a reason, progress is real counts in `PrepView`, and a decoded model is compiled with `peekRenderer()`. `takeDecoded`, `releaseScreen`, and `releasePictures` exist. `PREP_PARTS` has only Screen 3 parts. |
| Loading street | `src/components/screen2/LoadingStreet.tsx`, `warriorScene.ts`, `streetLayout.ts`, `styles/screen2.css` | One rAF loop in one effect drives the camera, the shadow, the warrior, the leap, and the fade. The finish rule is `stoodLongEnough` plus `checkFinish` (`MIN_STAND_MS` 5000, `WAIT_FOR_WARRIOR_MS` 3000, `FINISH_SAFETY_MS` 9000, `STUCK_MS` 20000). `.s2-pop .stages` styles a part list, and `.s2-reveal` fades in from black. |
| Shared renderer | `src/three/sharedRenderer.ts` | One lease at a time; a new lease revokes the old one. |
| Crew run | `src/hooks/useCrewRun.ts` (F14) | `drive()` builds the queue from `mergedFindings(state)` (lines 1016 to 1039). `finalize()` calls `clearBookmark()` (line 498), and `stop()` is at line 1173. `CrewBridge` in `useHarness.ts` has `start` and `stop`. `CrewItem` has `id` and `area`. |
| UI parts | `PopupWindow`, `AnchoredMenu`, `IconButton`, `HoverHint`, `LazyPart`, `icons.tsx` | Pop-ups stop Escape from reaching the page. New icons are added to `SHAPES`. |
| Theme | `styles/screen3.css` tokens on `.studio-root`; `LOCK_CLASS = 's3-locked'` | Screens 4 and 5 render inside `.studio-root`. |
| Tests | `vite.config.ts`: `environment: 'node'`; no jsdom and no testing library | UI tests use `renderToStaticMarkup` and source-text checks. Loops and timers are tested through pure functions with fake clocks. No DOM test library is added. |
| Assets | `public/asset/screen4/*` (requirements 2.1) | The portal has 153 mesh parts, and the spider is one 942-triangle skinned mesh with 8 clips. Both facts shape sections 8 and 9. |

## 2. Screen flow
### 2.1 `ShellView` (in `shellView.ts`, still plain data)
```ts
type StudioView = { screen: 'studio' };
type SkeletonView = { screen: 'skeleton'; victory?: readonly AreaId[] };   // victory: added in W13
type DomainView = { screen: 'domain'; area: AreaId };
export type LoadTarget = SkeletonView | DomainView;
export type LoadingView = { screen: 'loading'; to: LoadTarget; from: StudioView | SkeletonView | DomainView };
export type ShellView = StudioView | SkeletonView | DomainView | LoadingView;
```
- **The existing pure moves keep their results:** `openSkeleton`, `openDomain`, `backToSkeleton`, and `backToStudio`. So every existing test of them stays valid. Each move also returns the same object when given a `loading` view, except `backToStudio`, which cancels to `studio`.
- **New pure functions:**
  - `viaLoading(from, next)`: returns `from` when `next === from`. When `next` is `skeleton` or `domain`, it returns `{ screen: 'loading', to: next, from }`. Otherwise it returns `next`.
  - `loadingDone(v)`: returns `v.to`.
  - `loadingBack(v)`: returns `v.from`.
  - `savedScreenOf(v)`: returns `v.to` for a loading view, otherwise `v`.
  - `consumeVictory(v)`: added in W13.
- **`shellActions` (in `useShell.ts`) wrap the moves:**
  - `openSkeleton()` is `update((v) => viaLoading(v, openSkeleton(v)))`;
  - `openDomain(area)` and `backToSkeleton()` work the same way;
  - `backToStudio()` stays instant (Screen 3 loads its own lazy skeleton);
  - `loadingDone()` and `loadingBack()` are new;
  - `loadRestored()` turns a restored `skeleton` or `domain` view into `viaLoading(STUDIO, view)`.
- `toolbarVisible` stays true only on `studio`. `viewWhenStudio` already returns `studio` for a `loading` view when the experience leaves the Studio.

### 2.2 Session
- `buildSessionRecord` saves `savedScreenOf(view)`. The schema does not change, so old records still load.
- `useSessionRestore.finish` counts the screen number from `savedScreenOf(view)`.
- **Restore through loading without changing the restore tests:** `SessionDeps` gains an optional `screenRestored?(): void`, which `applyScreen` calls after it sets the shell. Only the app's instance (`useSessionRestore`) passes `() => shellActions.loadRestored()`. Test harnesses do not pass it, so their shell stays exactly `skeleton` or `domain` as their assertions expect. In the app, a refresh that restores Screen 4 or 5 shows its loading screen first (R1.4), and Back from it returns to Screen 3 (R2.9).

### 2.3 What `StudioLayout` draws
- `studio`: Screen 3, unchanged.
- `loading`: `<TransitionLoading view={view} />` (section 4).
- `skeleton` and `domain`: unchanged in W1 and W2. Screen 4 becomes the lazy `screen4/Screen4` in W3, and Screen 5 becomes the lazy `screen5/Screen5` in W11. Those tasks also edit the static-markup tests that read the old pages.
- **Stop bar:** it stays on Screens 4 and 5 until W3. W3 removes it together with adding the Stop / Complete menu, so a Stop control always exists (this changes the order from the first design, where W1 removed it).
- **Fade in:** when the view changes from `loading` to its target, `StudioScreens` shows `.s2-reveal` (the Screen 2 fade from black) for 360 ms.
- **Pictures:** after arriving on Screen 4, `releasePictures(4)` closes the decoded pictures, because the page shows them from the HTTP cache.
- **Unmount order (R2.6):** when the view changes, React runs the old screen's unmount cleanups (scene dispose, lease release) before `TransitionLoading`'s effects start. In addition, `TransitionLoading` waits one animation frame before preparing.

## 3. Return to Studio and Escape (R1.2, R1.3)
- `screen4/ReturnButton.tsx`: a translucent round `IconButton` (new `return` icon: an arrow bending left), placed inside the painted frame through the background map (5.1). It calls `leave(shellActions.backToStudio)`.
- `leave(fn)` runs `saveNowInBrowser()` and then `fn()`. Every way off Screens 4 and 5 uses it.
- `useEscapeToStudio(enabled)` puts one `keydown` listener on `window` and removes it on unmount. It acts only when:
  - the key is Escape and `!e.defaultPrevented`;
  - the target is not a text field (`input`, `textarea`, `select`, `[contenteditable]`);
  - no `dialog[open]` and no `[role="menu"]` is open;
  - no skeleton is picked.

## 4. Loading screens A and B (R2)
### 4.1 Sharing the Screen 2 stage without changing Screen 2
- **Pure finish rule:** `src/components/screen2/streetTimeline.ts` holds the finish logic of `LoadingStreet` as it is today, as pure functions with the same constants:
  ```ts
  stoodLongEnough({ now, reduced, warriorState, hasWarrior, shownAt, standSince, minStandMs }): boolean
  finishStep({ now, allDone, readyAt, reduced, warriorState, hasWarrior, stood, leapDone, leapAt }): { readyAt: number; dark: boolean }
  ```
  `tests/screen2Timeline.test.ts` pins Screen 2's numbers: the 5 s stand, the 3 s wait for the warrior, the 9 s leap safety, the 20 s stuck limit, and the reduced-motion and no-WebGL paths.
- **Shared hook:** the effect body of `LoadingStreet` (layout, follow camera, shadow, warrior, leap, fade, listeners, dispose) moves into `src/components/screen2/useStreetStage.ts`:
  ```ts
  useStreetStage(refs: { root; stage; shadow; host; bg?: RefObject<HTMLImageElement | null> },
                 live: RefObject<{ isDone(): boolean; isFailed(): boolean; onDark(): void }>,
                 opts: { minStandMs: number })
  ```
  It calls the pure functions above. `LoadingStreet` passes `isDone = finished && scenesDone && !failed` and `minStandMs: 5000`. Its markup, classes, and assets do not change.
- `streetLayout.ts` does not change in W2. Without a picture, the stage uses the Screen 2 street numbers for its camera and foot line.

### 4.2 `TransitionLoading.tsx` (new, `src/components/loading/`)
- It uses the same DOM and classes as `LoadingStreet`: root `s1 s2 ld`, `.s2-stage` (no `<img>` while `loadingBg` is null), `.s2-shadow`, `.s2-warrior-host`, `.s2-word`, the `#` button, the `dialog.s1-pop.s2-pop`, and `.s2-dark`.
- `.ld` sets the background gradient `radial-gradient(ellipse at 50% 38%, #1b1b1e 0%, #0b0b0c 62%, #050506 100%)`, in the Screen 3 colours.
- **Progress bar:** under the word, `.ld-bar` with `role="progressbar"`, `aria-label="Loading Screen 4"` (or 5), `aria-valuemin=0`, `aria-valuemax=total`, and `aria-valuenow=finished`.
  - The fill is `transform: scaleX(f)` with `transform-origin: left`. `f` comes from the pure `progressShare(view, highest)`, which never decreases.
  - When there are 0 parts, the bar is full.
- **Pop-up:**
  - a heading, "Loading Screen 4" or "Loading Screen 5";
  - one line, "X of Y parts ready", or "Nothing to load for this screen yet." when there are 0 parts;
  - the part list (`ol.stages`, the same markup as `LoadingScene`, with each status in plain words and the skipped reason);
  - a **Back** button.
- The red number on `#` is the count of skipped parts.
- **Back:** aborts the preparation, releases the target screen's parts, and calls `shellActions.loadingBack()`.

### 4.3 Real progress: the part lists
- `PREP_PARTS` gains parts with `screen: 4` and `screen: 5` as their tasks build them (requirements R2.3).
- **W2 adds:**
  - `s4-bg` (image, `asset/screen4/screen4-bg.webp`, "Screen 4 background");
  - `s4-window` (image, `asset/screen4/window-frame.png`, "Window frame picture").
  - Screen 5 has no parts in W2: its loading screen says "Nothing to load for this screen yet." and the bar is full.
- **Later tasks add:**
  - task parts, as a new `PrepKind` `'task'` with `run(signal)`, added in W3;
  - the portal, skeleton, clips, spider, and shader parts, added in W7.
- **Order in `TransitionLoading`:**
  1. the mount effect calls `releaseScreen` for every other screen (3, 4, 5 except the target);
  2. it waits one animation frame;
  3. it calls `prepareScreen(target, { signal, onUpdate })`.

  The abort signal is cancelled on unmount.

### 4.4 Ending (R2.7, Q4)
- `isDone()` is `view.status === 'done'`, and `minStandMs` is 0.
- After the fade to black, `onDark` calls `shellActions.loadingDone()`. The target screen then shows under the `.s2-reveal` fade.
- The safety timers are the same as on Screen 2.

### 4.5 Background (R2.2, Q5)
- `SCREEN4_ASSETS.loadingBg` (in `src/config/screen4Limits.ts`) is `null`, so no `<img>` is rendered and no request is made.
- When the user names a picture, the constant becomes its path, and `TransitionLoading` passes its size to `computeStreet`. That needs a small optional-size change in `streetLayout.ts`, made in that later task.

### 4.6 Reduced motion, no WebGL, hidden tab
These behave exactly as on Screen 2, because the stage hook is the same code.

## 5. Screen 4 layout (R3)
### 5.1 Background map (`src/components/screen4/bgMap.ts`, pure)
- The picture is `BG = { w: 1376, h: 768 }`.
- `bgMap(vw, vh)` returns `{ s, x, y }`:
  - landscape (`vw / vh >= 1.2`): cover fit and centred, so `s = max(vw / 1376, vh / 768)`, `x = (vw - 1376 s) / 2`, and `y = (vh - 768 s) / 2`;
  - narrower windows: `s = vh / 768`, anchored left (`x = 0`), so the preview box and the portal stay visible. W14 then rearranges the windows.
- `toScreen(px, py) = (x + px * s, y + py * s)`.
- One `ResizeObserver` on the root writes `--bg-s`, `--bg-x`, and `--bg-y` on the root element, and publishes the map in a tiny store for the 3D scene and the strands.
- Controls use `left: calc(var(--bg-x) + <px> * var(--bg-s))`, so the page is not measured on every frame.
- **Painted frames** (`SCREEN4_FRAMES` in `screen4Limits.ts`, picture pixels; W3 tunes them on screenshots):
  - `ret` (65, 61, r 24);
  - `stop` (866, 66, r 24);
  - `preview` (140, 296) to (342, 472) with radius 14;
  - `ground` y 700 to 768;
  - `watcher` (1290, 70).

### 5.2 Layers
```
.s4-root  (fixed, inset 0, 100dvh, overflow hidden, background #0b0b0c, then screen4-bg.webp as cover)
 |- z0  .s4-bg        <img src="screen4-bg.webp"> placed by the map (not CSS cover, so the map is exact)
 |- z1  .s4-strands   <svg> full screen: four silk strands, card -> blocks (pointer-events none)
 |- z2  .s4-card      preview card inside the painted box; [Preview] [Crew] small buttons under it
 |- z2  .s4-blocks    four WindowBlock buttons, absolutely placed (section 7)
 |- z3  canvas        the shared WebGL canvas, full screen, pointer-events none, aria-hidden
 |- z4  .s4-hits      one transparent <button> per skeleton, moved over it every frame
 |- z5  ReturnButton (painted return frame), StopMenu button (painted stop frame)
 '- z6  .s3-layer     pop-ups (Preview, Crew, approval) and hover help (existing layer)
```

## 6. Preview card, Preview pop-up, strands (R4)
### 6.1 Card (`screen4/PreviewCard.tsx`)
- A task part "Preview card" (W5) builds the look-only page once. It calls `buildStaticPreview` with the `SandboxPanel` input (**Inspect first**) and keeps it when the build is `ok` and under 300,000 characters.
- The card draws it in `<iframe sandbox="" srcdoc tabIndex={-1} aria-hidden>`, which blocks scripts, forms, and pop-ups.
  - It is drawn at 1280 x 800 and scaled to fit the painted box's inner area, inset 8 px from the gold border, with rounded corners clipped to the box radius.
  - It has `pointer-events: none`.
- **Fallback:** the repository name, the entry page title, and the file count, in `--s3-text` on the dark box.

### 6.2 Preview pop-up (`screen4/PreviewPopup.tsx`, shared with Screen 5)
- The **Preview** button (new `preview` icon plus the word) opens `PopupWindow size="wide"` holding `<SandboxPanel preview={preview} variant="stage" />`.
- Closing it unmounts the Sandbox: its existing cleanup clears the `previewHandle` hooks and calls `onSandboxGone`.
- `screen4Ui.previewOpen` pauses the scene.

### 6.3 Strands (`screen4/WebStrands.tsx`)
- One `<svg>` draws one strand per block. Each runs from four anchor points on the preview box's right edge to the block's frame, at the left side of its sill.
- The curve is quadratic with a sag of `0.06 x length`, and has two short cross threads.
- **Dim:** `rgba(236, 222, 190, 0.22)` at 1 px.
- **Lit:** `--s3-gold-hi` at 1.4 px, plus a 4 px stroke at 0.2 opacity. There is no SVG filter.
- The strands are rebuilt only when the background map changes.

### 6.4 Measuring while Preview is closed (R4.6, Q2)
No change to the run. The Crew pop-up shows "Open Preview to let the crew measure the page." while `previewHandle.canMeasureNow === null`.

## 7. Window blocks and counts (R5)
- **`screen4/WindowBlock.tsx`:** a `<button data-area>`, absolutely placed by the map with its frame centre and width (`SCREEN4_WINDOWS` in `screen4Limits.ts`, starting values in requirement R5.1). It holds:
  - the title (`.s4-win-title`) above the frame;
  - `.s4-win-light`: the opening area (picture-relative inset `29%` left, `18.5%` top, `29.3%` right, `24.8%` bottom, from the frame picture's opening at (150, 95) to (362, 385) out of 512). Dim, it is `#0d0d10`. Lit, it is `radial-gradient(#ffe9a8, #ffc24a 55%, #b86414)`;
  - `<img src="window-frame.png" alt="">` above the light;
  - the count line under the sill (`.s4-win-count`).
- **Dim:** the frame has `filter: brightness(0.45) saturate(0.7)` and the title has `--s3-dim`.
- **Lit:**
  - the frame has `filter: drop-shadow(0 0 18px rgba(255, 186, 72, 0.75)) drop-shadow(0 0 4px rgba(255, 214, 140, 0.9))`, set once with no animation, so the golden-amber halo follows the wood's outline;
  - the title gets `--s3-gold-hi`, a small inline SVG flame mark, and the text "Active" visually hidden;
  - the button's name adds ", active".
- **Sill line:** each block publishes the sill's top line in picture pixels (frame y from 392/512 of the frame height) for the 3D scene, so skeletons and spiders stand on the wood.
- **Counts** come from `src/engine/areaBugs.ts` (pure, reads only): `areaBugCounts`, `securityFindingIds`, `findingsInAreas`, and `spiderCount`.
- **Security matching** lives in `src/config/securityMatch.ts`, as in requirement R5.5. `isSecurityFile(path, labels)` splits the path on `/`, `.`, `-`, and `_`, and matches case-insensitively.
- **Click:** a lit block calls `leave(() => shellActions.openDomain(area))`. A dim block shows the hint "Place a skeleton here first" and announces it.

## 8. The 3D spider (R6): one FBX, many copies, flames
### 8.1 Spider kit (`src/three/spiderKit.ts`)
- **Load once per visit:**
  - fetch `AggressiveAnimal_Spider.fbx`, then `new FBXLoader(manager).parse(bytes, ASSET4)`;
  - the `LoadingManager` has a URL modifier that maps any texture the FBX names to `asset/screen4/spider_fur.png`, so no unknown file is requested (no 404). **Inspect first** in W7: the texture name stored in the FBX;
  - the fur texture gets `colorSpace = SRGBColorSpace` and anisotropy 2.
- **Source object:** the parsed group, scale 1.5, 0.64 x 0.16 x 0.68 units. The helper groups that carry no mesh (`DamageTextPosition`, `PerimeterDetection`, `StunEffect`, `CFXM2_*`) are removed.
- **Copies:** `SkeletonUtils.clone(source)` per spider. Every copy shares `geometry`, `material`, and the texture. Each copy that moves gets an `AnimationMixer` that uses the shared `AnimationClip` objects (`idle`, `walk`, `attack1`, `attack2`, `dodge`, `hit`, `die`).
- **Material:** the FBX `MeshPhongMaterial` is kept, with shininess raised for a glossy body, unless W9 screenshots show `MeshStandardMaterial` (roughness 0.45, metalness 0.1) reads better. Either way there is one material per visit.
- **Watcher (R6.5):**
  - it is placed at `SCREEN4_FRAMES.watcher`, about 110 px across;
  - it is rotated so its back tilts toward the viewer and its head points down-left at the screen (about x +1.15 rad, y -0.5 rad);
  - its pose is `idle` at time 0, set with a temporary mixer that is then dropped;
  - after `updateMatrixWorld(true)`, `matrixAutoUpdate = false` on the copy and all its bones, so it is never updated again.
- **Dispose:** stop and uncache each mixer; dispose the shared geometry, material, and texture once; remove every copy.

### 8.2 Crawling on the sills (`src/three/spiderMotion.ts`, pure)
- `sillCrawl(state, dt, sill)`: the position moves along the sill line between `sill.x0 + margin` and `sill.x1 - margin` at 18 to 30 px/s (seeded per spider, scaled by the map).
  - At an end the spider plays `idle` for 0.4 to 0.9 s, turns 180 degrees over 0.35 s, then plays `walk` again.
  - The `walk` time scale matches the speed, so the feet do not slide.
- Several spiders on one sill start spread out, with seeded starting points and directions.
- The spider lies on the sill top, tilted about +0.45 rad toward the viewer, so its back and legs read from the front.
- Tiny spider size is about 26 px across at map scale 1.
- The state is plain numbers, with no allocation per step. Tests step it with fixed `dt`.

### 8.3 Fire (`src/three/flameField.ts`)
- **One `InstancedMesh`** of a 1 x 1.6 plane with one `ShaderMaterial`:
  - additive blending, `depthWrite: false`, `transparent: true`;
  - the vertex shader billboards each quad toward the camera;
  - per-instance attributes: `aPhase`, `aSpeed` (flicker 6 to 14 Hz), `aTilt` (-0.35 to 0.35 rad), `aScale` (0.7 to 1.3);
  - the fragment shader shapes a teardrop flame from a 64 x 128 `CanvasTexture` made in code (white-yellow core to orange to red edge). It flickers with `sin` of time, phase, and speed, and wobbles the tip.
- **Two to three flames per crawling spider**, at seeded offsets on its back and legs. With 32 spiders that is at most 96 instances.
- **Each frame**, the spider's world position plus its offset is written into the instance matrices, and `instanceMatrix.needsUpdate` is set once.
- **Limits:** 1 draw call and 2 triangles per flame.
- **Reduced motion:** the time is frozen at 0, so the flames are still.
- **Victory:** a dying spider's flames shrink to 0 over 0.3 s.

### 8.4 Count rule (R6.3)
`spiderCount(bugs) = bugs <= 0 ? 0 : Math.min(8, 1 + Math.floor(Math.log2(bugs)))`, in `areaBugs.ts`. The sum over the blocks is capped at `tinyTotal` (32): when the sum is over the cap, each block keeps `floor(cap x share)`, at least 1 when it has bugs.

## 9. Portal, bloom, and skeletons on Screen 4 (R7, R8)
### 9.1 Portal kit (`src/three/portalKit.ts`)
- `GLTFLoader` parses `portal.glb`.
- **Merge by material (R7.3):**
  1. `updateMatrixWorld(true)`, then walk the meshes;
  2. group them by the glTF material index, read from `parser.associations.get(mesh.material)`. A clone made for `COLOR_0` maps back to its source index. **Inspect first:** that the association survives the vertex-colour clone;
  3. for each part: clone the geometry, apply `matrixWorld`, delete `color`, add a zero `uv` attribute when it is missing, and convert to non-indexed when the group mixes indexed and non-indexed parts;
  4. `mergeGeometries(parts, false)` gives one `Mesh` per material, 5 in total;
  5. dispose the source geometries.
- **Material settings (R7.2):**
  - materials 0, 2, and 3: `emissive = #ff9a3c`, `emissiveIntensity = 0.65`;
  - material 1 (basalt rock): `vertexColors = false`;
  - material 4 (vortex): `color = #7c3aed`, `emissive = #a855f7`, `emissiveIntensity = 0.56`, `transparent: true`, `depthWrite: false`, `side: DoubleSide`. Its `emissiveMap` is replaced by a 256 x 256 `CanvasTexture` with three spiral arms (made once). `map.center = (0.5, 0.5)` and `map.rotation` advances at `1.45 x 1.2 = 1.74 rad/s`. The map's `repeat` and `offset` are set from the vortex geometry's UV range (**Inspect first:** the ShapeGeometry UVs are the shape's x and y, about -0.70 to 0.70 and 0.02 to 1.84), so the spiral fills the arch. The old baked map is disposed.
- **Placement (R7.1):**
  - the portal's foot sits on the ground band under the preview box, centred at picture (240, 745), about 380 picture px wide;
  - it is turned with yaw +0.55 rad, so the stairs face the bottom centre, and pitch +0.30 rad, so the steps read from above;
  - W9 tunes the numbers on screenshots.
- **The vortex point and the stair path** (top step, bottom step, ground point) are kept in world space for the emergence.

### 9.2 Bloom controller (`src/three/bloomControl.ts`)
- **Pure timeline:** `bloomWanted({ msSinceShown, landed, emergeVisit, reduced })` returns `emergeVisit && !reduced && msSinceShown >= 1000 && landed < 4`.
- **`createBloom(renderer, scene, camera)`:**
  - it builds `EffectComposer(renderer, new WebGLRenderTarget(64, 64, { type: UnsignedByteType }))`, `RenderPass`, `UnrealBloomPass(new Vector2(32, 32), 0.85, 0.4, 0.62)`, and `OutputPass`;
  - during Loading A ("3D shaders" part) it renders once with `renderToScreen = false` to compile every bloom program, then keeps the composer at 64 x 64. Its memory is tiny.
- **`on(w, h)`:** sets the pixel ratio to 1, `composer.setSize(w, h)`, and the bloom resolution to `w/2 x h/2`.
- **`off()`:** sets `composer.setSize(1, 1)` and restores the pixel ratio. Once the fourth skeleton has landed, `dispose()` frees every render target and pass. On a 1920 x 1080 screen: 2 x 8.3 MB composer targets + about 4 MB of bloom mips, about 21 MB, for about 3.4 s.
- **Frame:** `bloomOn ? composer.render(dt) : renderer.render(scene, camera)`. The canvas stays transparent over the CSS background, because RenderPass clears to alpha 0 and the bloom composite writes alpha from brightness. W9 checks this on a screenshot.

### 9.3 Skeleton kit (`src/three/crewKit.ts`)
- The source is the parsed warrior. Four copies are made with `SkeletonUtils.clone` and share geometry, materials, and texture.
- **Clips:**
  - from `Rig_Medium_General.glb`: `Idle_A`, `Idle_B`, `Interact`, `Throw`, `Hit_A`, `Hit_B`;
  - from `Rig_Medium_MovementBasic.glb` (Screen 4 only): `Walking_A`, `Jump_Start`, `Jump_Idle`, `Jump_Land`;
  - the rigs' meshes are disposed as soon as the clips are read.
- The head and chest bones are found by name, as in `studioSkeleton.ts`.
- The height is `clamp(80, 132 x mapScale, 170)` px.

### 9.4 Screen space (`src/three/crewSceneLayout.ts`, pure)
- One `PerspectiveCamera` with fov 30 sits at `d = (H / 2) / tan(15°)`, so the plane z = 0 shows W x H CSS pixels.
- `toWorld(px, py) = (px - W/2, H/2 - py, 0)`, used together with the background map.
- Depths:
  - the portal at z = -40, so it is behind the skeletons;
  - the skeletons at z = +40;
  - the sill spiders at z = +46, in front of the skeletons' feet on the same sill;
  - the watcher at z = +20.

### 9.5 Skeleton states (`src/three/skeletonDirector.ts`, pure)
```
waiting(hidden) -> inPortal -> stepOut -> jumpDown -> walking -> standing(look-around) <-> picked/dragging -> walking -> jumpUp -> onSill
onSill -> (send back) jumpDown -> walking -> standing
onSill -> (victory) jumpDown -> walking -> standing
```
- **Emergence timeline (R7.5):** skeleton `i` (0 to 3) starts at `1000 + 800 i` ms.
  - **inPortal (0.45 s):** it stands at the vortex point at 0.75 scale, behind the vortex, playing `Walking_A`.
  - **stepOut (0.35 s):** it walks forward through the vortex plane to the top step while its scale goes to 1.
  - **jumpDown (about 0.9 s):** `Jump_Start` 0.25 s, then `Jump_Idle` along a parabola from the top step to the ground point, then `Jump_Land` 0.3 s.
  - **walking:** `Walking_A` to its bottom-centre slot (four slots, 0.9 skeleton-heights apart, on the ground band).
  - `landed` counts the skeletons past `Jump_Land`. It drives the bloom (9.2).
- **Look-around (R7.6):**
  - in `standing`, the skeleton plays `Idle_A`, and `lookSchedule(seed)` gives the targets left (yaw -0.6), right (yaw +0.6), up (pitch +0.45 toward the windows), and centre;
  - each look eases over 0.6 s, with seeded gaps of 2.5 to 4 s;
  - the chest takes 35% of the turn, and the head takes the rest;
  - the turn is added after the mixer update;
  - picking or dragging stops it.
- **Placement (R8.4):** the skeleton walks under the block, then jumps (`Jump_Start`, a parabola, `Jump_Land`) onto the sill. Sill slots for one to four skeletons sit at `[-0.27, -0.09, 0.09, 0.27] x frame width`. On the sill it plays `Idle_B`.
- **Returning from Screen 5 (R7.7):** the assigned skeletons start in `onSill` and the others in `standing`. There is no emergence and no bloom.
- **Reduced motion (R7.9):** every state ends at once in its final pose.

### 9.6 Input: DOM hit targets (R8, R15.2)
- `.s4-hits` holds four `<button>`s, "Skeleton 1" to "Skeleton 4", with a state description.
- Each frame, the scene projects each skeleton's feet and head and writes `transform`, `width`, and `height` on that skeleton's button directly.
- **Drag:** `pointerdown` with pointer capture; a move over 6 px starts the drag; the drop is tested against the block rects (from the map); `pointercancel` sends the skeleton back.
- **Tap:** a release without a drag toggles the pick, which draws a gold ring under the feet as a flat ring mesh.
- **Keyboard:** Enter or Space picks or places, and Escape cancels.
- **Send back:** a long press (500 ms) or the context-menu key opens `AnchoredMenu` with "Send back".
- All actions go through the assignment store (section 10).

### 9.7 Scene loop (`src/three/crewScene.ts`, `createCrewScene(host, kits, mode)`)
- **Lease:** `acquireRenderer('s4-canvas', onRevoke)`. The pixel ratio is `min(devicePixelRatio, 1.25)`, or 1 on small or coarse-pointer screens and while bloom is on.
- **Lights:** one hemisphere light, a warm key light from the top-left, a cool rim light from behind, and one violet point light at the vortex (intensity follows the vortex glow). There are no shadows.
- **Loop:** at most 30 frames a second. It does not draw while `document.hidden` or `previewOpen` is true, and it restarts with `last = 0`.
- **Each frame:**
  - mixers advance only for skeletons and crawling or fighting spiders;
  - the watcher is skipped;
  - the vortex map rotation and the flames advance;
  - the hit buttons are moved.
- **Context loss:** the loop stops, and the next frame takes a new lease. After a second failure the scene reports `lost`, and the screen shows the skull tray (section 14).
- **Dispose:** cancel the rAF and remove every listener; stop and uncache the mixers; dispose each kit (skeleton, spider, portal, flames, bloom) once; release the lease.
- **Dev check:** the `scene_memory` log line records `renderer.info.memory` before and after.

## 10. Assignments (R8.5 to R8.7)
### 10.1 Pure store (`src/store/crewAssign.ts`)
```ts
type SkeletonId = 1 | 2 | 3 | 4;
interface AssignState {
  place: Record<SkeletonId, AreaId | null>;
  picked: SkeletonId | null;
  pending: readonly AreaId[];            // lit but not in the active run (R9.3)
  autoStart: boolean;                    // false after any stop until the next placement
  completed: Partial<Record<AreaId, { left: number; scanRef: object | null }>>;   // memory only
  consent: boolean;                      // memory only, never saved
}
```
- Functions: `assign`, `sendBack` (refused with "Stop the run first" while the run covers that area), `pick`, `cancelPick`, `markPending`, `clearPending`, `complete`, and `litAreas`.
- A refusal returns `{ state, reason }`, where the state is the same object.

### 10.2 Saving (`src/store/crewAssignStorage.ts`)
- The key is `patchbay.crew4.v1`: `{ version: 1, repoKey, place }`, a strict zod object with a 300 ms debounce.
- A record with a different `repoKey` is ignored.
- The key is added to `clearAllSession` and `SAVED_PARTS` ("Skeleton places on Screen 4").

## 11. Automation only on lit blocks (R9, E1 and E2, approved)
### 11.1 E1: `areas` start option
- `StartOptions.areas?: readonly AreaId[]`. In `drive()`, right after `const findings = mergedFindings(state)`:
  ```ts
  const scoped = opts.areas ? findingsInAreas(findings, opts.areas, filesOf(state)) : findings;
  ```
  `scoped` replaces `findings` in the `allFindings` line, and the known ids stay `findings`.
- The Design upgrade item is kept only when `frontend` is in `areas`.
- `areas: []` is refused with "Place a skeleton on a window first."
- A resumed run needs no `areas`.
- Nothing else in the loop changes.

### 11.2 E2: `stop({ keepBookmark: true })`
- `finalize()` skips `clearBookmark()` when `keepBookmark` is set, and logs "Run {id} stopped and saved."
- `CrewRunActions.stop` and `CrewBridge.stop` get the same optional argument.
- Plain `stop()` is unchanged.

### 11.3 `useAreaCrew` (`src/hooks/useAreaCrew.ts`, mounted once in `App`)
- **`place(id, area)`:**
  - when no run is active and the scan is done, it starts `{ mode: 'review', codeConsent, areas: litAreas }`;
  - while a run is active, the area waits (`pending`);
  - while the scan is running, the area waits until the scan finishes.
- When a run reaches `finished`, the waiting areas start a new run.
- When a run reaches `stopped`, `autoStart` is set to false.
- A manual Start in the Crew pop-up uses a wrapped `CrewRunLive` that adds `areas: litAreas`.

## 12. Stop / Complete menu (R11)
- **`screen4/StopMenu.tsx`:** a translucent round `IconButton` (new `stopMenu` icon) inside the painted stop frame on Screen 4, and in the top-right corner on Screen 5. It opens `AnchoredMenu role="menu"` with three items:
  1. **Stop and Save Automation:** `crew.stop({ keepBookmark: true })`, then `saveNowInBrowser()`;
  2. **Normal Stop:** `harness.stop()`;
  3. **Complete:** stop when a run is active, then `complete(areas, counts, scanRef)`, then the victory.
- Items 1 and 2 are `aria-disabled` with the hint "No run is active" when no run is active.

## 13. Victory (R10.7, R12)
### 13.1 On Screen 5
1. The enemy and the tiny spiders play `die` (1.33 s) and then shrink to 0 over 0.4 s.
2. The skeletons play `Interact`, then `Idle_B`.
3. The app calls `complete([area])`, then `leave(() => shellActions.backToSkeleton([area]))`.

### 13.2 On Screen 4 (arriving with `view.victory`, or after Complete on Screen 4)
For each area in the victory list:
1. its skeletons start in `onSill`;
2. at 0.4 s they `jumpDown` from the sill to the ground, 0.25 s apart;
3. when each one lands, the block's sill spiders play `die`, their flames shrink to 0, and they are removed;
4. the block turns dim with a `check` icon, "Complete", and "N left";
5. `sendBack` runs for its skeletons.

Then `consumeVictory()` clears the flag.

### 13.3 Spiders after Complete (Q6)
A completed block shows no spiders while `completed[area].scanRef === state.scan.result`.

## 14. Failure and fallback (R13)
| Failure | What the user sees |
|---|---|
| No WebGL, the lease lost twice, or the skeleton model skipped | Four `<button>`s with the inline `skull` icon at the bottom centre (`.s4-tray`), with the same pick, drag, and keyboard handling. No portal and no spiders; the background, blocks, counts, and strands stay. |
| Portal skipped | No portal and no bloom. The skeletons appear at the bottom centre (no emergence). |
| Spider model or fur skipped | No spiders. The counts stay. |
| A clip set skipped | The skeletons appear in place, using `Idle_A` if present, or the bind pose. |
| Preview card build failed | The fallback card (6.1). |
| A Screen 4 or 5 chunk failed | The `LazyPart` error boundary with "Return to Studio". |
Every case writes one log line with a plain reason (`screen4_fallback`, `portal_skipped`, `spider_skipped`, ...).

## 15. Screen 5 (R10)
### 15.1 Layout (`src/components/screen5/Screen5.tsx`, W11)
```
.s5-root (fixed, inset 0, 100dvh, overflow hidden, Screen 3 gradient, no lava bar, no toolbar)
 |- top row: [Return to Studio] [Back to Skeleton Crew]   title "{Area}"   [Preview] [StopMenu]
 |- .s5-arena  (left, 62% width; narrow: top 45%) : canvas host for the fight scene
 '- .s5-side   (right, 38%; narrow: below) : scrolls inside itself
```
- The side panel holds the existing `LiveScreen5` content. The `ProposalCard` moves into the shared approval pop-up.
- The scan starts on open (F10.5).
- With no skeleton on this area, the arena shows the spider alone and the text "No skeleton is working here".

### 15.2 Fight scene (W12)
- The enemy is the FBX spider at 2.2 x the skeleton height in length. The skeletons stand on an arc in front of it at `[-40°, -14°, 14°, 40°]`, and up to 8 tiny burning spiders crawl in a ring behind it.
- **Draw budget:** 40 + 1 + 8 + 1 flames + 1 floor, about 51 calls.

### 15.3 Fight director (`src/three/fightDirector.ts`, pure)
- `fightState`:
  - `won`: every item of this area is finished, or the area is completed;
  - `fighting`: the current item is in this area and the status is measuring, auditing, or running;
  - `standoff`: a run is active but waiting, paused, or on another area;
  - `idle`: no run.
- **While fighting:**
  - the skeletons attack every 1.6 to 2.4 s (`Throw` or `Interact`);
  - the spider answers every 2.5 s with `attack1`, `attack2`, or `dodge`, and the target skeleton plays `Hit_A` or `Hit_B`;
  - the same seed gives the same moves.
- **When an item is kept:** the spider plays `hit`, and one tiny spider plays `die` and is removed.

## 16. Memory and speed budget (R14), in `src/config/screen4Limits.ts`
```ts
export const SCREEN4_ASSETS = {
  background: 'asset/screen4/screen4-bg.webp', windowFrame: 'asset/screen4/window-frame.png',
  portal: 'asset/screen4/portal.glb', spider: 'asset/screen4/AggressiveAnimal_Spider.fbx', spiderFur: 'asset/screen4/spider_fur.png',
  loadingBg: null as string | null,   // Q5: no loading picture yet, so nothing is requested
} as const;
export const SCREEN4_LIMITS = {
  maxFps: 30, maxPixelRatio: 1.25, drawCallBudget: 100, triangleBudget: 200_000,
  tinyPerBlock: 8, tinyTotal: 32, tinyOnScreen5: 8, flamesPerSpider: 3,
  emergeStartMs: 1000, emergeGapMs: 800, bloomStrength: 0.85, bloomRadius: 0.4, bloomThreshold: 0.62,
  portalIntensity: 0.56, portalSpeed: 1.2, portalBaseSwirl: 1.45, lavaGlow: 0.65,
  previewCardMaxChars: 300_000, assignSaveDebounceMs: 300,
} as const;
```
- **Screen 4 estimate:** 33 spider draws, 40 skeleton draws, 5 portal draws, 1 flame mesh, and 1 pick ring, 80 in total, under 100. About 66,000 triangles, under 200,000. W14 adds a dev-only check of `renderer.info.render`.
- **Peak memory at a loading screen:** the loading warrior plus one screen's kits. The leaving screen's kits are already freed.
- **No new dependency:** `FBXLoader`, `SkeletonUtils`, `BufferGeometryUtils`, `EffectComposer`, `RenderPass`, `UnrealBloomPass`, and `OutputPass` come from `three/examples/jsm`. They are dynamic imports only, so the main bundle does not grow by more than 15 KB gzip (checked in W15).

## 17. Accessibility (R15)
- Every control is a real `<button>` with a name and the outline `2px solid var(--s3-gold-hi)`.
- The canvases are `aria-hidden` and take no pointer events.
- One polite live region per screen speaks fixed phrases.
- One `matchMedia('(prefers-reduced-motion: reduce)')` listener per screen sets `reduced` on the scene, the bloom, and the flames, and is removed on unmount.
- The window titles and counts use `--s3-text` (`#f7e6b4`) with a dark text shadow on the web picture. W4 checks the contrast against the brightest web strands behind each label.

## 18. Files
**W1 and W2 (this "Go")**
- Changed:
  - `src/store/shellView.ts`, `src/hooks/useShell.ts`;
  - `src/store/sessionRecord.ts` (save `savedScreenOf`);
  - `src/hooks/useSessionRestore.ts` (`screenRestored` dep and `savedScreenOf` in `finish`);
  - `src/components/StudioLayout.tsx` (draw loading, reveal, release pictures);
  - `src/components/screen2/LoadingStreet.tsx` (uses the hook);
  - `src/components/LoadingScene.tsx` (export `PART_TEXT`);
  - `src/three/scenePrep.ts` (Screen 4 parts);
  - `src/main.tsx` (CSS import).
- New:
  - `src/components/screen2/{streetTimeline,useStreetStage}.ts`;
  - `src/components/loading/TransitionLoading.tsx`, `src/components/loading/loadingProgress.ts`;
  - `src/config/screen4Limits.ts`, `src/styles/screen4.css`;
  - tests `tests/shellLoading.test.ts`, `tests/screen2Timeline.test.ts`, `tests/transitionLoading.test.tsx`.

**Later tasks:** as listed in `tasks.md` for each task.

**Untouched:** `api/*`, the AI adapter, `src/types/contracts.ts`, the scan engine, the Skillbook, Screen 1, and Screen 3 (apart from its Skeleton Crew button, which now opens Loading A through `shellActions`).

## 19. Test strategy
- **Node only:** pure modules are tested with fixed `dt`, seeds, and fake clocks. UI is tested with `renderToStaticMarkup` and source-text checks, the existing style. No DOM library is added.
- **W1:** moves through `loading`, the not-allowed moves, `savedScreenOf` in the saved record, and the restore hook called only when given. All existing shell, session, and refresh tests pass unchanged.
- **W2:**
  - Screen 2's finish rule is pinned with its current numbers before the move, and the same tests still pass after it;
  - `progressShare` never decreases, is full only when all parts are finished, and is full for 0 parts;
  - static markup: the bar's ARIA values, the part list, the Back button, the gradient root, and no `<img>` while `loadingBg` is null;
  - source checks: Screen 2 still uses `minStandMs: 5000`, and the loading screens use 0.
- **Browser (Playwright, headless Chromium):** screenshots of Loading A and B, Screen 2, and Screen 3. They check the layout, the bar, the warrior, the fade, and zero console errors.
- **Later tasks** add their own tests as listed in `tasks.md`.

## 20. Risks
| Risk | Mitigation |
|---|---|
| Moving the Screen 2 loop changes Screen 2 | Its finish rule is pinned by tests first. The DOM loop is moved without edits, and a Screen 2 screenshot is compared. |
| Portal merge: mixed attributes (`COLOR_0`, missing `uv`, non-indexed parts) | The steps in 9.1 make the attributes uniform before `mergeGeometries`. W7 tests that the result is 5 meshes, with the triangle total unchanged. |
| Bloom on a transparent canvas loses alpha or darkens the picture | `OutputPass` keeps alpha, and the bloom composite writes alpha from brightness. W9 compares screenshots with bloom on and off. If it fails, bloom is limited to a box around the portal with a scissor test. |
| FBX texture name points to another file | The URL modifier maps any requested image to `spider_fur.png`. |
| 33 skinned spiders cost CPU | Mixers run at 30 fps only for crawling spiders, the watcher never updates, and each spider is 942 triangles. W9 measures the frame time in the browser. |
| The painted frames move if the picture is replaced | All frame positions are in one config table. |

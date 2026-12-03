# Design: 17 skeleton-crew-screen4 (Phase 4, Screen 4, loading screens A and B, Screen 5 link)

Implements `requirements.md` in this folder. Status: **draft for approval** (Spec Step 2 of 3, 2026-12-02). Node family **F17**, plan id `P4-S4`.
Everything below was read from `main` (after PR #16 and PR #17). Items marked **Inspect first** are named in a task and read again before that task edits anything.

## 0. Working answers to the open questions (change any of them and the design follows)
The user asked for design and tasks before answering Q1 to Q6 in `requirements.md`. This design uses the answers below. Each one is marked in the text with its question number.

| Q | Working answer | Where it matters |
|---|---|---|
| Q1 | E1 and E2 are designed in full, but the tasks that change `useCrewRun.ts` (W10) stay **blocked** until the user writes "E1 and E2 approved". | 11.1, 11.2, task W10 |
| Q2 | With Preview closed, the run skips page measuring and recipes with its existing plain reasons. The run does not open a hidden Sandbox. | 6.4 |
| Q3 | The first skeleton placed starts the run at once (Review mode). | 11.3 |
| Q4 | Loading A and B leap as soon as every part is finished **and** the warrior has reached the middle. There is no 5 s minimum. | 4.4 |
| Q5 | One picture for both loading screens: `public/asset/screen4/loading-bg.webp`. The name is one constant, and a dark gradient is shown until the file exists. | 4.5 |
| Q6 | After Complete, the block's spiders stay away until the next scan result. The "N left" text stays. | 13.3 |

## 1. What exists today (read from the repo)
| Need | Existing piece | Fact that shapes the design |
|---|---|---|
| Screen state | `src/store/shellView.ts` (F3.2), `src/hooks/useShell.ts` | `ShellView` is `studio`, `skeleton`, or `domain` + area. A move that is not allowed returns the same object. `toolbarVisible` is true only on `studio`. |
| Screen routing | `StudioLayout.tsx` (F3.5, F16.4) | `StudioRoot` draws the Stop bar (`HarnessBar`) on every screen except Screen 3. `StudioScreens` puts `SandboxPanel` in `.shell-left` on Screens 4 and 5. |
| Session restore | `src/store/sessionRecord.ts` (strict zod schema, `ScreenSchema` = `studio`, `skeleton`, `domain`), `useSessionRestore.ts` lines 87 to 88 | The restore calls `openSkeleton` and then `openDomain`. The record must not get new screen values, or old records stop loading. |
| Saved keys and Reset | `clearAllSession` and `SAVED_PARTS` in `sessionRecord.ts` | A new storage key must be added to both lists so Reset removes it and Settings lists it. |
| Preloader | `src/three/scenePrep.ts` (F1.7) | Parts are only `model` or `image`, run one at a time with `PART_TIMEOUT_MS` (10 s), skipped with a reason on failure, and reported as real counts in `PrepView`. A decoded model is compiled with `peekRenderer()`. `takeDecoded(url)` hands it over, and `releaseScreen(screen)` frees what was not taken. |
| Loading street | `src/components/screen2/LoadingStreet.tsx`, `warriorScene.ts`, `streetLayout.ts`, `styles/screen2.css` | One rAF loop drives the camera, the shadow, the warrior, the leap, and the fade. The loop is tied to ingestion through `finished`, `failed`, and `LoadingScene`. `streetLayout` is tied to the street picture's size (1679 x 937). `createWarrior` returns `leap()`, `frame()`, `still()`, `dispose()`. |
| Shared renderer | `src/three/sharedRenderer.ts` | One lease at a time; a new lease revokes the old one. `resetState` resets tone mapping, shadows, and pixel ratio, but **not** `localClippingEnabled`. |
| Skeleton model | `public/asset/screen3/Skeleton_Warrior.glb` | 5,934 triangles, 10 primitives (10 draw calls), 23 bones, 2 materials, 1 texture, no clips. |
| Clips | `public/assets/screen1/Rig_Medium_General.glb` (828 KB), `public/assets/screen2/Rig_Medium_MovementBasic.glb` (674 KB) | Screen 2 already plays these clips on the warrior (the bone names match). The rigs also hold meshes, which this design throws away after reading the clips. |
| Crew run | `src/hooks/useCrewRun.ts` (F14) | `drive()` builds the queue from `mergedFindings(state)` (lines 1016 to 1039), with `restrictToRemaining` for resume. `finalize()` calls `clearBookmark()` (line 498). `stop()` is line 1173. `CrewBridge` in `useHarness.ts` has `start` and `stop`. |
| Crew items | `CrewItem` in `src/engine/crewQueue.ts` | Each item has `id` (the finding id), `area` (the finding's `primary`), and `status`. |
| Crew panel | `CrewRunPanel.tsx` | Its consent tick lives in the panel's own state, and it starts runs through `crew.run.actions.start(o)`. |
| Measuring | `previewHandle` in `src/edit/previewHandle.ts` | The page-measuring and recipe hooks exist only while a `SandboxPanel` is mounted. |
| Static page | `buildStaticPreview(input)` in `src/preview/previewDocument.ts` | It builds the look-only page with scripts removed. **Inspect first:** the exact input that `SandboxPanel` passes to it. |
| UI parts | `PopupWindow`, `AnchoredMenu`, `IconButton`, `HoverHint`, `LazyPart`, `icons.tsx` (`skull`, `stop`, `play`, `window`, `check`, `close`, `eye`, ...) | Pop-ups already stop Escape from reaching the page. New icons are added to the same `SHAPES` table. |
| Theme | `styles/screen3.css` tokens on `.studio-root` (`--s3-bg #070708`, `--s3-panel`, `--s3-gold`, `--s3-ember`, ...), `LOCK_CLASS = 's3-locked'` | Screens 4 and 5 render inside `.studio-root`, so they get the tokens and the lock class without copying them. |

## 2. Screen flow
### 2.1 New `ShellView` (in `shellView.ts`, still plain data)
```ts
export type LoadTarget = { screen: 'skeleton' } | { screen: 'domain'; area: AreaId };
export type ShellView =
  | { screen: 'studio' }
  | { screen: 'skeleton'; victory?: readonly AreaId[] }      // victory: areas whose skeletons jump down on arrival
  | { screen: 'domain'; area: AreaId }
  | { screen: 'loading'; to: LoadTarget; from: 'studio' | 'skeleton' | 'domain'; fromArea?: AreaId; victory?: readonly AreaId[] };
```
| Move | From | Result |
|---|---|---|
| `openSkeleton` | `studio` | `loading` to `skeleton` (Loading A) |
| `openDomain(area)` | `skeleton`, `domain` (other area) | `loading` to `domain` (Loading B) |
| `backToSkeleton(victory?)` | `domain` | `loading` to `skeleton` (Loading A), with `victory` |
| `loadingDone` | `loading` | the target view (with `victory` for `skeleton`) |
| `loadingBack` | `loading` | the `from` view (`domain` uses `fromArea`) |
| `backToStudio` | any but `studio` | `studio` (no loading screen: Screen 3 loads its own lazy skeleton) |
| `consumeVictory` | `skeleton` with `victory` | `skeleton` without `victory` |
| `restoreTo(screen)` | `studio` | `loading` to the saved screen (used by session restore) |
Every other move returns the same object (the current rule). `toolbarVisible` stays true only on `studio`. `viewWhenStudio` sends `loading` back to `studio` when the experience leaves the Studio.

### 2.2 Session record
- `buildSessionRecord` writes the **target** of a `loading` view (`skeleton`, or `domain` + area). It drops `victory`. The schema does not change, so old records still load.
- `useSessionRestore` lines 87 to 88 call `restoreTo(r.screen)` instead of `openSkeleton` then `openDomain`. So a restore straight to Screen 4 or Screen 5 passes through its loading screen too (R1.4).

### 2.3 What `StudioLayout` draws
- `studio`: Screen 3, unchanged.
- `loading`: `<TransitionLoading view={view} />`, lazy (section 4).
- `skeleton`: `<LazyPart load={() => import('./screen4/Screen4')} />`. The chunk is already in memory because Loading A imported it.
- `domain`: `<LazyPart load={() => import('./screen5/Screen5')} />`.
- `StudioRoot` no longer draws `HarnessBar` on `skeleton`, `domain`, or `loading` (R3.1). Stop lives in the Stop / Complete menu instead (section 12).
- Screens 4 and 5 call the existing `useScreenLock` (exported from `StudioLayout.tsx` and shared).
- Unmount order gives the memory order of R2.6. When the view changes, React runs the old screen's unmount cleanups (its scene disposes and frees its lease) **before** the effects of `TransitionLoading` start preparing the next screen.

## 3. Return to Studio and Escape (R1.2, R1.3)
- `screen4/ReturnButton.tsx`: a translucent round `IconButton` (new `return` icon: an arrow bending back to the left), with `aria-label="Return to Studio"`. It calls `leave(shellActions.backToStudio)`.
- `leave(fn)` runs `saveNowInBrowser()` (the existing Save, F16.12) and then `fn()`. Every way off Screens 4 and 5 uses it.
- `useEscapeToStudio(enabled)` adds one `keydown` listener on `window` and removes it on unmount. It acts only when all of these hold:
  - `e.key === 'Escape'` and `!e.defaultPrevented`;
  - the target is not an `input`, `textarea`, `select`, or `[contenteditable]`;
  - no `dialog[open]` or `[role="menu"]` is in the document;
  - no skeleton is being picked or dragged (Escape cancels the pick first, R8.3).
- `PopupWindow` and `AnchoredMenu` already stop Escape themselves, so they close first.

## 4. Loading screens A and B (R2)
### 4.1 Sharing the Screen 2 stage without changing Screen 2
The loop in `LoadingStreet` (layout, follow camera, shadow, warrior, leap, fade, safety timers) moves into `src/components/screen2/useStreetStage.ts`. The hook takes:
```ts
interface StreetStageOptions {
  background: { url: string; width: number; height: number } | null;   // null = gradient, no picture
  minStandMs: number;            // Screen 2: 5000 (unchanged). Loading A and B: 0 (Q4)
  isDone(): boolean;             // read every frame
  isFailed(): boolean;
  onDark(): void;
}
```
- `LoadingStreet` calls it with its current values, so its behaviour stays the same. The existing Screen 2 tests are the regression check.
- `streetLayout.computeStreet` gets an optional picture size. Without it, the Screen 2 numbers `STREET_W` and `STREET_H` are used as now.

### 4.2 `TransitionLoading.tsx` (new, `src/components/loading/`)
- It uses the same DOM and CSS classes as `LoadingStreet`: `.s2-root`, the stage, the background `<img>`, the shadow, the warrior host, the italic "Loading" word, the `#` button, the `<dialog>` pop-up, and `.s2-dark`.
- Under the word it adds a thin progress bar: `.ld-bar`, with `role="progressbar"`, `aria-valuemin=0`, `aria-valuemax=total`, `aria-valuenow=finished`.
- The fill is `transform: scaleX(finished / total)`. The value only goes up: the component keeps the highest value seen.
- The pop-up lists every part from `PrepView.parts` with its status and reason, and the line "X of Y parts" (reusing `describeScenes`). It has a **Back** button.
- The red number on `#` is the count of skipped parts.

### 4.3 Real progress: task parts in `scenePrep.ts`
- `PrepKind` gains `'task'`, and `PrepPart` gains an optional `run(signal: AbortSignal): Promise<void>`.
- `prepareScreen` handles a task part by awaiting `run(signal)` under the same timeout, and marks it `done` or `skipped` with the reason. It caches nothing for a task; the task stores its own result.
- Model and image parts work as now.
- The screen 4 and 5 part lists are built by `src/three/crewPrep.ts`, which imports nothing heavy at load time. Each part's work is real: the part is finished only when its thing is in memory and ready to draw.

**Screen 4 parts (Loading A), in order:**
| # | Label | Work |
|---|---|---|
| 1 | Screen 4 code | `await import('../components/screen4/Screen4')` |
| 2 | 3D scene code | `await import('./crewScene')` (also imports three.js and the loaders) |
| 3 | Skeleton model | fetch and parse `asset/screen3/Skeleton_Warrior.glb` into the kit |
| 4 | Skeleton moves | parse `Rig_Medium_General.glb`, keep `Spawn_Ground`, `Idle_A`, `Idle_B`, `Interact`; dispose the rig's meshes at once |
| 5 | Walk and jump moves | parse `Rig_Medium_MovementBasic.glb`, keep `Walking_A`, `Jump_Start`, `Jump_Idle`, `Jump_Land`; dispose the rig's meshes |
| 6 | Spider | try `asset/screen4/Spider.glb` (section 8.5), otherwise build the procedural spider (section 8) |
| 7 | 3D shaders | build the real scene off screen and run `renderer.compileAsync(scene, camera)`; skipped with a reason when there is no WebGL |
| 8 | Window data | compute the bug counts and the Security set (section 7) and keep them in the kit |
| 9 | Preview card | build the look-only page text for the card once (section 6.1), or the fallback card data |

**Screen 5 parts (Loading B):** Screen 5 code, 3D scene code, skeleton model, fight moves (General rig: `Idle_A`, `Idle_B`, `Throw`, `Interact`, `Hit_A`, `Hit_B`), spider, 3D shaders, area data (the findings of the area and the run items of the area). The Movement rig is not loaded on Screen 5, which saves its 674 KB file and its decoded copy.

- **Kit hand-off.** `crewPrep.ts` keeps one module-level slot `{ screen, kit }`. `takeCrewKit(screen)` gives the kit to the screen, which then owns it and disposes it. `releaseCrewKit()` disposes a kit nobody took (Back on the loading screen, or a new loading started).
- Only one kit exists at a time (R6.3). Preparing a new kit first releases the old one.
- **Leaving screen frees first (R2.6).** `TransitionLoading` starts with `releaseCrewKit()` and `releaseScreen(previous)`. It then waits one animation frame, so the unmount cleanups from 2.3 have run, and then calls `prepareScreen`.

### 4.4 Ending (R2.7, Q4)
`isDone()` is true when `PrepView.status === 'done'`. The warrior leaps once he has reached the middle (as in Screen 2), with `minStandMs = 0`. After the fade to black, `shellActions.loadingDone()` shows the target screen under the existing `s2-reveal` fade from black. Safety timers: the existing `FINISH_SAFETY_MS` and `STUCK_MS`.

### 4.5 Background (R2.2, Q5)
`SCREEN4_ASSETS.loadingBg = 'asset/screen4/loading-bg.webp'` lives in `src/config/screen4Limits.ts`. Its size is read from the loaded `<img>` (`naturalWidth`, `naturalHeight`). If the picture fails or is missing, `.ld-root` shows a CSS gradient from `--s3-bg` to `--s3-panel` and the street layout uses the Screen 2 numbers.

### 4.6 Back, failure, reduced motion
- **Back:** aborts `prepareScreen`, calls `releaseCrewKit()`, then `loadingBack()`.
- **Every part skipped:** the screen still opens and uses its fallbacks (section 14).
- **Reduced motion or no WebGL:** handled the same way as Screen 2.
- **Hidden tab:** the loop pauses (`document.hidden`) and preparing continues.

## 5. Screen 4 layout (R3)
```
.s4-root  (fixed, inset 0, 100dvh, overflow hidden, background: --s3-bg -> --s3-panel radial gradient)
 |- z1  .s4-strands   <svg> full screen: four web strands, card -> blocks (pointer-events none)
 |- z2  .s4-left      preview card + [Preview] [Crew] buttons
 |- z2  .s4-blocks    2 x 2 grid of WindowBlock buttons (Frontend, Backend / APIs & Data, Security)
 |- z2  .s4-ground    bottom strip (18dvh): ground line + hole (inline SVG ellipse with a radial gradient)
 |- z3  canvas        the shared WebGL canvas, full screen, pointer-events none, aria-hidden
 |- z4  .s4-hits      one transparent <button> per skeleton, moved over it every frame
 |- z5  ReturnButton (top-left), StopMenu button (top-right), the watcher spider's corner is kept clear
 '- z6  .s3-layer     pop-ups (Preview, Crew, approval) and hover help (existing layer)
```
- **Grid:** `grid-template-columns: clamp(160px, 22vw, 300px) 1fr`. Rows: `1fr` for the blocks, then `18dvh` for the ground. The block grid leaves a `min(120px, 14vw)` square free in the top-right corner for the Stop button and the watcher spider.
- **Narrow screens (below 768 px, R3.5):** the card becomes a 96 x 64 px tile in the top-left under the Return button. The blocks take the full width (2 x 2). The ground is 16dvh. There is still no scroll down to 320 px, because every size uses `dvh`, `vw`, and `clamp` and nothing overflows.
- **Geometry for the 3D scene and the strands:** `screen4/useBlockRects.ts` keeps the four block rects, the card rect, the hole centre, and the ground line. It updates them with one `ResizeObserver` (removed on unmount) and publishes them in a tiny store that the scene reads. Nothing measures the page every frame.

## 6. Preview card, Preview pop-up, strands (R4)
### 6.1 Card (`screen4/PreviewCard.tsx`)
- Part 9 of Loading A builds the look-only page once. It calls `buildStaticPreview` with the same input as `SandboxPanel` (**Inspect first**) and keeps the HTML only when the build is `ok` and under `PREVIEW_CARD_MAX_CHARS` (300,000).
- The card draws it in `<iframe sandbox="" srcdoc=… loading="lazy" tabIndex={-1} aria-hidden>`. An empty `sandbox` blocks scripts, forms, and pop-ups. The iframe is drawn at 1280 x 800 and scaled with `transform: scale(cardWidth / 1280)`, with `pointer-events: none`.
- There are no timers, no layout checks, and no `previewHandle` hooks (R4.2).
- **Fallback card:** a small window frame with the repository name, the entry page title (from `<title>`, or the entry path), and the file count.
- The card has the accessible name "Preview of {repository}" and a caption under it.

### 6.2 Preview pop-up (`screen4/PreviewPopup.tsx`, shared with Screen 5)
- The **Preview** button (new `eye`-style icon `preview` and the word Preview) opens `PopupWindow size="wide"` holding `<SandboxPanel preview={preview} variant="stage" />`.
- Closing the pop-up unmounts the Sandbox. Its existing unmount code clears the `previewHandle` hooks and calls `onSandboxGone`.
- `screen4Ui.previewOpen` (a memory store) tells the scene to pause (R4.4).

### 6.3 Strands (`screen4/WebStrands.tsx`)
- One `<svg>` covers the screen. For each block there is one main strand from the card's right edge (four anchor points spread over the card height) to the block's left-centre.
- Each strand is a quadratic curve that sags `0.08 x length` downward, plus three short cross threads at 30, 55, and 80 percent of its length.
- Strokes: dim `rgba(220, 220, 230, 0.18)` at 1 px. Lit: `--s3-gold-hi` at 1.4 px, plus a second 4 px stroke at 0.18 opacity for the glow (no SVG filter, so it stays cheap).
- Paths are rebuilt only when the rects store changes.

### 6.4 Measuring while Preview is closed (R4.6, Q2)
Nothing changes in the run. When the run's measuring or recipe step finds no Sandbox, it uses its existing notes (`measureNoPage`, `measureFailed`). The Crew pop-up shows one line when `previewHandle.canMeasureNow === null`: "Open Preview to let the crew measure the page."

## 7. Window blocks and counts (R5)
- **`screen4/WindowBlock.tsx`** is a `<button>` holding:
  - the title text above the window;
  - an inline SVG window (viewBox `0 0 200 160`): outer frame, four panes, a sill (the skeletons stand on its top edge), and two shutters as open parallelograms;
  - the bug count line;
  - `data-lit`.
- **Dim:** the panes are filled `#0d0d10`, the frame is `rgba(220,184,110,0.25)`, and the button has `opacity: 0.55`.
- **Lit:**
  - the panes use a radial gradient `#ffe9a8 -> #ffc24a -> #d27a18`;
  - the frame is `--s3-gold-hi`;
  - the wrapper has `box-shadow: 0 0 32px 6px rgba(255,190,80,0.45)`, set once with no animation;
  - the frame stroke becomes 3 px, solid instead of dashed (it can be told apart without colour), and the button's name adds ", active" (R5.3).
- **Count line** (R5.4): `"{n} bugs"`, `"No bugs found"`, `"Scanning"`, or `"No scan result"`. After Complete it reads `"Complete"` plus `"N left"` when findings remain (section 13).
- **Counts** come from `src/engine/areaBugs.ts` (new, pure, in the engine folder, reads only):
  - `areaBugCounts(findings, files): Record<AreaId, number>`;
  - Frontend, Backend, and APIs & Data are the unique findings with that `primary`;
  - Security is `securityFindingIds(findings, files)`.
- **Security set** (R5.5): `src/config/securityMatch.ts` holds the path-part list (`auth`, `login`, `logout`, `session`, `token`, `password`, `secret`, `credential`, `jwt`, `oauth`, `permission`), the `.env` rule (`/(^|\/)\.env(\.[^/]+)?$/`), and the `configuration` label. `isSecurityFile(path, labels)` matches path parts split on `/`, `.`, `-`, `_`, case-insensitive. The set is the union of findings with `primary === 'security'` and findings whose path is a security file.
- **Clicks** (R5.6): a lit block calls `leave(() => shellActions.openDomain(area))`. A dim block shows the hover hint "Place a skeleton here first" and says it in the live region.
- **Drop target:** each block button has `data-area`. The drop test uses the rects store.

## 8. The 3D spider (R6)
### 8.1 One spider kit per screen visit
`src/three/spiderKit.ts` builds, once:
- **Two levels of detail:** `hi` for the watcher and the enemy (at most 3,000 triangles), `lo` for the tiny spiders (at most 800).
- **For each level, one `InstancedMesh` per part:**
  - cephalothorax (scaled sphere);
  - abdomen (scaled sphere, slightly pointed at the back);
  - leg segment (tapered unit cylinder, scaled per instance);
  - joint knuckle (`hi` only, small sphere);
  - fangs (`hi` only, small cones);
  - eyes (spheres, 2 large and 6 small per spider).
- **Instance counts:** `lo` is sized for 32 spiders (24 leg segments each, 768 instances). `hi` is sized for 2 spiders (watcher plus enemy).
- **Materials, shared by every copy:**
  - body: `MeshStandardMaterial` color `#141012`, roughness 0.28, metalness 0.15, so it looks dark and glossy under the key and rim lights;
  - a 64 x 64 `CanvasTexture` for a faint reddish hourglass on the abdomen (`hi` only);
  - legs: the same material, roughness 0.4;
  - eyes: `MeshStandardMaterial` color `#2a0000`, emissive `#ff2a1a`, intensity 2.4.
- **Eye glow:** one `Points` object for all eyes, with additive blending and a 32 x 32 radial texture. One draw call covers every spider's glow, so no point light per spider is needed.
- **Draw calls:** `lo` = 4, `hi` = 6, glow = 1. All 33 spiders on Screen 4 use **11 draw calls**.
- **Rough triangle counts:**
  - `hi`: abdomen 768, head 384, 24 segments x 16 = 384, 16 knuckles x 48 = 768, eyes 256, fangs 40, about 2,600 in total;
  - `lo`: abdomen 192, head 120, 24 segments x 10 = 240, eyes 64, about 620 in total;
  - a unit test checks both caps.

### 8.2 Legs and gait (pure math in `src/three/spiderMotion.ts`)
- Each leg has three segments: coxa (fixed), femur, and tibia with tarsus. That gives three joints per leg (R6.1).
- **Two-bone IK, solved analytically:**
  - the femur and the tibia reach the foot target;
  - the knee bends upward, away from the body;
  - the coxa angle is fixed per leg.
- **Gait:**
  - legs L1, R2, L3, R4 form group A, and R1, L2, R3, L4 form group B;
  - a foot steps when its rest point moves more than `stride` (0.55 x body length) from where it stands, and only when its group is allowed to step;
  - the two groups take turns;
  - a step lifts the foot along a small arc over 0.12 s.
- **Per frame:** about 8 IK solves per spider, 280 for 35 spiders. That is plain number work with no allocation; scratch vectors are reused.
- **Output:** the instance matrices of each spider's parts, written into the shared `InstancedMesh` arrays with `instanceMatrix.needsUpdate` set once per frame.

### 8.3 Behaviours (also in `spiderMotion.ts`, pure state plus `step(dt)`)
- **Crawl** (tiny spiders): the spider wanders inside its block's rect inset by 6 percent. It picks a new target point when it is close to the old one or every 2 to 5 s, turns at no more than 3 rad/s, and moves at 18 to 30 px/s, scaled to the screen. Its body lies on the wall plane (z = 0) with its back toward the camera.
- **Watch** (watcher): it perches at the top-right corner rect. The cephalothorax turns toward the cursor or the last touch point (within ±1.1 rad) and the abdomen follows by 40 percent. Every 3 to 6 s two legs shift slightly. One `pointermove` listener on the root, `passive`, is removed on unmount.
- **Fight** (enemy, Screen 5): it stands on the floor plane. It has three moves: lunge (forward 0.4 body length and back), rear up (the front two leg pairs lift, the abdomen drops), and strike (the front legs swing down). It recoils when hit.
- **Play dead:** over 0.6 s the body rolls onto its back and the feet are pulled to the body centre (legs curl). Then it shrinks to scale 0 over 0.5 s and its instance is removed.
- Each move is a small time-based state. Tests step the state with fixed `dt` and check positions, caps, and end states.

### 8.4 Count rule (R6.4)
`spiderCount(bugs) = bugs <= 0 ? 0 : Math.min(8, 1 + Math.floor(Math.log2(bugs)))`. It lives in `src/engine/areaBugs.ts` with the caps from `screen4Limits.ts`.

### 8.5 Optional `Spider.glb` (R6.2, R14.5)
- `HEAD` with `cache: 'force-cache'` first. A 404 means the procedural spider is used, with no error.
- If the file exists, its size from `content-length` must be at most 2 MB, and once parsed its triangles must be at most 15,000.
- Because a skinned glTF cannot be instanced, each copy is a `SkeletonUtils.clone` that shares geometry and materials. The per-block tiny cap then becomes `floor((DRAW_BUDGET - otherDraws) / (meshesPerSpider x 4))`, between 1 and 8. The count text still shows the exact number.
- If the file fails any check, the procedural spider is used and the reason goes to the app log (`spider_model_skipped`).

## 9. The skeletons on Screen 4 (R7, R8)
### 9.1 Skeleton kit (`src/three/crewKit.ts`)
- The source is the parsed warrior scene. Four copies are made with `SkeletonUtils.clone` (from `three/examples/jsm/utils/SkeletonUtils.js`, already in the `three` package). The copies share geometry, materials, and texture.
- Each copy gets its own `AnimationMixer`. The clips are shared `AnimationClip` objects.
- The head and chest bones are found by name, as in `studioSkeleton.ts`. The "looking up" turn is added after the mixer update each frame (pitch +0.45 rad, with yaw toward the block the skeleton is facing).
- **Draw budget:** 4 x 10 = 40 calls and about 24,000 triangles. With the spiders (11 calls, about 25,000 triangles) Screen 4 is about 51 calls and 50,000 triangles, under R14.4 (80 and 200,000).

### 9.2 Screen-space mapping (`src/three/crewSceneLayout.ts`, pure)
- One `PerspectiveCamera` with fov 30 sits on the z axis at distance `d = (H / 2) / tan(15°)`. The plane z = 0 then shows exactly W x H CSS pixels.
- `toWorld(px, py) = (px - W/2, H/2 - py, 0)` and `toScreen` is its inverse. Block rects, the hole, and the ground line from the rects store map directly onto it.
- Skeleton height is `clamp(90, 0.2 x H, 190)` px, and the scale is computed from the model's `Box3` once.
- Skeletons stand at z = +40, so they are in front of the window glass. Spiders on the blocks are at z = +2.

### 9.3 Skeleton states (`src/three/skeletonDirector.ts`, pure state machine plus clip names)
```
hidden -> emerging -> walking -> standing(looking up) <-> picked/dragging -> walking|jumping -> onSill
onSill -> (send back) walking -> standing
onSill -> (victory) jumpDown -> standing
```
- **Emerging** (R7.2): the four skeletons start 0.8 s apart. Each starts at the hole centre with `Spawn_Ground`.
  - To hide the part below the ground, every skeleton material is given one clipping plane at the ground line **from the start**, so the shader never recompiles. The plane moves 10,000 px down once all four have emerged.
  - The lease sets `renderer.localClippingEnabled = true`. `sharedRenderer.resetState` is changed to set it back to `false` for the next owner (a one-line change to F1.7).
- **Walking:** `Walking_A` at a ground speed matched to the clip's stride, to slots at the bottom centre (four slots 0.9 skeleton-heights apart).
- **Standing:** `Idle_A` with the look-up turn.
- **Placement** (R8.4): the skeleton walks under the block, then jumps (`Jump_Start` 0.25 s, `Jump_Idle` along a parabola, `Jump_Land`) to the sill.
  - Sill slots for one to four skeletons sit at `[-0.3, -0.1, 0.1, 0.3] x block width` from the sill centre.
  - On the sill it plays `Idle_B` and looks into the window.
- **Send back:** it jumps down, then walks to its free bottom slot.
- **Returning from Screen 5** (R7.3): assigned skeletons start in `onSill`, the others in `standing`, with no emerge.
- **Victory** (section 13): `jumpDown` from the sill to the ground in front of the block, then it walks to its slot.
- **Reduced motion** (R7.5, R12.5): every move ends at once and the skeleton is placed in its final pose (`still` frame).

### 9.4 Input: DOM hit targets (R8, R15.2)
- `.s4-hits` holds four `<button>`s named "Skeleton 1" to "Skeleton 4". Each has `aria-describedby` for its state ("At the bottom", "On Frontend", "Picked").
- Every frame the scene projects each skeleton's feet and head bones to the screen. It writes `transform: translate3d()`, `width`, and `height` on that skeleton's button directly, not through React.
- **Drag (R8.1):**
  - `pointerdown` calls `setPointerCapture`. Movement over 6 px starts a drag.
  - The scene moves the skeleton to the pointer (`dragging` state, `Idle_A`, feet under the pointer).
  - On `pointerup`, the drop is tested against the block rects: a block means `assign`, nothing means it goes back.
  - `pointercancel` also sends it back.
  - Every listener belongs to the button and goes away with it.
- **Tap (R8.2):** `pointerup` without a drag toggles "picked". The skeleton gets a gold ring drawn on the canvas as a flat ring mesh. The next block click places it.
- **Keyboard (R8.3):** Enter or Space on a skeleton button picks it. Enter or Space on a block places it. Escape cancels the pick.
- **Small menu:** a long press (500 ms), or the context-menu key, on a skeleton that is on a sill opens `AnchoredMenu` with "Send back".
- Every action goes through the assignment actions (section 10). The scene only reads the resulting store.

### 9.5 The scene loop (`src/three/crewScene.ts`, `createCrewScene(host, kit, mode)`)
- It borrows the shared renderer through `acquireRenderer('s4-canvas', onRevoke)`. Pixel ratio is `min(devicePixelRatio, 1.25)`, or 1 on small or coarse-pointer screens (under R14.1's 1.5).
- Lights: one hemisphere light, one warm key light from the top-left, and one cool rim light from behind. No shadows.
- One rAF loop draws at most 30 frames a second. It does not draw while `document.hidden` is true or the Preview pop-up is open (R14.2), and it starts again with `last = 0` so the time step does not jump.
- **Context loss** (R13.3):
  - `webglcontextlost` stops the loop.
  - On the next frame the scene asks for a new lease. The kit's geometry and textures are uploaded again on their own.
  - If the lease fails twice, the scene reports `lost`, and the screen switches to the fallback (section 14).
- **Dispose:**
  - cancels the rAF and removes every listener;
  - stops and uncaches the mixers;
  - disposes each geometry, material, and texture of the kit once;
  - disposes the `InstancedMesh` and `Points` objects;
  - releases the lease.
- **Dev check for R14.7:** in the dev build the scene writes `renderer.info.memory` before and after into the app log (`scene_memory`).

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
  consent: boolean;                      // code-lines consent for auto-started runs, memory only (never saved)
}
```
Functions:
- `assign(s, id, area, runAreas)`;
- `sendBack(s, id, runAreas)`, which refuses with `"Stop the run first"` when the run covers that area;
- `pick`, `cancelPick`, `markPending`, `clearPending`, `complete(s, areas, counts, scanRef)`;
- `litAreas(s)` (areas with at least one skeleton).

Each refusal returns `{ state, reason }` and the state is the same object.

### 10.2 Saving (`src/store/crewAssignStorage.ts`)
- The key is `patchbay.crew4.v1`, a strict zod object `{ version: 1, repoKey, place: { "1".."4": AreaId | null } }`, using the run bookmark's `repoKey`.
- It is written when `place` changes, with a 300 ms debounce.
- It is read when the Studio opens for the same `repoKey`. A record for another repository is ignored.
- It is added to `clearAllSession` and `SAVED_PARTS` ("Skeleton places on Screen 4"). It never holds file text.
- `pending`, `completed`, `consent`, and `picked` are memory only.
- The live region text comes from a fixed phrase table (R8.7).

## 11. Automation only on lit blocks (R9, exceptions E1 and E2)
### 11.1 E1: `areas` start option (blocked until approved, Q1)
- `StartOptions` gets `areas?: readonly AreaId[]`.
- In `drive()`, right after `const findings = mergedFindings(state)`, one line is added:
  ```ts
  const scoped = opts.areas ? findingsInAreas(findings, opts.areas, filesOf(state)) : findings;
  ```
  `scoped` then replaces `findings` in the `allFindings` line. `setQueue(..., findings.map(f => f.id))` keeps all ids, so the "known ids" logic is unchanged.
- `findingsInAreas` lives in `areaBugs.ts`. It uses `primary`, and for Security the R5.5 set.
- The Design upgrade item is kept only when `frontend` is in `areas`.
- `start` refuses `areas: []` with "Place a skeleton on a window first."
- A resumed run (Resume run) needs no area: its saved `remainingIds` were already area-limited.
- Nothing else in `useCrewRun.ts` changes: steps, gates, approval, quota pause, the per-error try cap, Undo run, and the AI adapter.

### 11.2 E2: `stop({ keepBookmark: true })` (blocked until approved, Q1)
- `stop(opts?: { keepBookmark?: boolean })`. `finalize()` skips `clearBookmark()` when `keepBookmark` is set and logs "Run {id} stopped and saved."
- The bookmark already exists, because `saveBookmark()` runs after each item and each wait. The item in progress is marked skipped in memory but stays in the bookmark's remaining ids, so "Resume run" offers it again.
- `CrewRunActions.stop` and `CrewBridge.stop` get the same optional argument. Plain `stop()` and the harness Stop behave exactly as now.

### 11.3 `useAreaCrew` (new hook, mounted once in `App`, `src/hooks/useAreaCrew.ts`)
It reads `crewAssign`, the studio store's `crewRun`, and `scan.status`. It owns no run.
- **`runAreas(state)`:** the areas of the items in the current `crewRun` (each item's `area`, plus `security` when its finding is in the Security set). It is empty when there is no active run.
- **`place(id, area)`:** assigns the skeleton and sets `autoStart = true`, then:
  - if a run is active and its areas do not include `area`, it calls `markPending(area)` and the block shows "Waiting for the current run";
  - if no run is active and the scan is done, it calls `crew.start({ mode: 'review', codeConsent: s.consent, areas: litAreas })`. A refusal reason (for example the existing "self-editing" refusal from `crewStartState`) is announced and shown on the block (Q3);
  - if the scan is not done, the area becomes pending and the hook starts the run when the scan finishes, if `autoStart` is still true.
- **Run finishes by itself** (status `finished`): if `pending` is not empty and `autoStart` is true, the hook starts a new run for `pending` and clears it (R9.3).
- **Any stop** (status `stopped`): sets `autoStart = false`. Nothing starts by itself until the next placement.
- **Manual Start:** the Crew pop-up's `CrewRunPanel` gets a wrapped `CrewRunLive` whose `actions.start(o)` calls `start({ ...o, areas: litAreas })`. So a manual Start is area-limited too, and `CrewRunPanel` itself does not change.

## 12. Stop / Complete menu (R11)
- **`screen4/StopMenu.tsx`** (shared with Screen 5): a translucent round `IconButton` (new `stopMenu` icon: a square inside a ring) in the top-right corner. It opens `AnchoredMenu` with `role="menu"` and three `menuitem`s:
  1. **Stop and Save Automation:** `crew.stop({ keepBookmark: true })`, then `saveNowInBrowser()`.
  2. **Normal Stop:** `harness.stop()`, the same as the old Stop bar.
  3. **Complete:** `harness.stop()` when a run is active, then `complete(areas, counts, state.scan.result)`, then the victory. On Screen 5, `areas = [area]`. On Screen 4, `areas = litAreas`.
- Items 1 and 2 are `aria-disabled` with the hint "No run is active" when no run is active. Complete is disabled only when there is no lit block (on Screen 4) or no skeleton on this area (on Screen 5).
- `AnchoredMenu` already closes on Escape and on an outside click and gives focus back to the button (R11.7).

## 13. Victory (R10.7, R12)
### 13.1 On Screen 5
- `victory` starts when the user picks Complete, or when `fightState` (section 15.3) becomes `won`.
- Order of events:
  1. all Screen 5 spiders play dead (0.6 s), then shrink away (0.5 s);
  2. the skeletons play `Interact` once and then `Idle_B` (1.2 s);
  3. the app calls `complete([area], …)`, then `leave(() => shellActions.backToSkeleton([area]))`.

### 13.2 On Screen 4 (arriving with `view.victory`, or after Complete on Screen 4)
For each area in the victory list:
1. its skeletons start in `onSill`;
2. at 0.4 s they `jumpDown`, 0.25 s apart;
3. when each one lands, the block's tiny spiders play dead and are removed;
4. the block turns dim with a `check` icon and the text "Complete" (plus "N left");
5. `sendBack` runs for its skeletons, which is allowed because the run has stopped.

Then `consumeVictory()` clears the flag, so a refresh or a later visit does not replay it.

### 13.3 Spiders after Complete (R12.4, Q6)
A block with `completed[area]` shows no tiny spiders while `completed[area].scanRef === state.scan.result`. A new scan result, or a new placement on that block (which deletes `completed[area]`), brings them back to the R6.4 count.

## 14. Failure and fallback (R13)
| Failure | What the user sees |
|---|---|
| No WebGL, the lease is lost twice, or the skeleton model is skipped | `Screen4` renders `.s4-tray`: four `<button>`s with the inline `skull` icon at the bottom centre, using the same pick, drag (HTML pointer events on the buttons themselves), and keyboard handling. Assigned skeletons show as small skull badges on their block. There are no spiders; the counts stay. |
| Spider (GLB and procedural) failed | No spiders; counts stay; the reason is logged. |
| A clip set is skipped | Skeletons appear in place (no rise, walk, or jump), using `Idle_A` if present, or the bind pose. |
| Preview card build failed | Fallback card (6.1). |
| A Screen 4 or 5 chunk failed to load | The existing `LazyPart` error boundary with "Return to Studio". |
- Every case writes one log line with a plain reason (`screen4_fallback`, `spider_model_skipped`, ...). No `catch` is left empty: each `catch` logs or returns the reason (R13.4).

## 15. Screen 5 (R10)
### 15.1 Layout (`src/components/screen5/Screen5.tsx`)
```
.s5-root (fixed, inset 0, 100dvh, overflow hidden, Screen 3 gradient, no lava bar, no toolbar)
 |- top row: [Return to Studio] [Back to Skeleton Crew]   title "{Area}"   [Preview] [StopMenu]
 |- .s5-arena  (left, 62% width; narrow screens: top 45%) : canvas host for the fight scene
 '- .s5-side   (right, 38%; narrow: below) : scrolls inside itself (overflow: auto)
```
- `.s5-side` holds the existing `LiveScreen5` content, moved as is from `DomainScreen.tsx`: counts, `FindingsTable`, `FindingDetail` with Learn more, `CrewNarration`, `ChangesMade`, and `RequestTrace` for APIs & Data. The `ProposalCard` moves into the auto-opening approval pop-up shared with Screen 4.
- "Back to Skeleton Crew" calls `leave(() => shellActions.backToSkeleton())`.
- Screen 5 starts the scan with `scan.ensure()`, as `DomainScreen` does now (F10.5).
- **Opened with no skeleton on this area** (for example a restore after the assignments were cleared): the arena shows the spider alone and the text "No skeleton is working here". The side panel works as before.

### 15.2 Fight scene (`createCrewScene(host, kit, 'fight')`)
- The arena canvas is sized to `.s5-arena` with a `ResizeObserver`. The camera looks slightly down at a floor plane, and a dark radial floor disc is drawn as one mesh.
- The enemy spider (`hi` level, 2.2 x the skeleton's height in length) stands at the centre. The skeletons stand on an arc in front of it at `[-40°, -14°, 14°, 40°]`, using only as many slots as there are skeletons. Up to 8 tiny spiders (`lo`) crawl in a ring behind it.
- **Draw budget:** 4 x 10 skeletons, 6 enemy, 4 tiny, 1 glow, 1 floor, about 52 calls (under 80).

### 15.3 Fight director (`src/three/fightDirector.ts`, pure)
`fightState(state, area)` reads the crew run:
- `won`: there is a run, it has at least one item of this area, and every item of this area has a finished status;
- `fighting`: the current item's area is this area, and the status is `measuring`, `auditing`, or `running`;
- `standoff`: a run is active but waiting, paused for quota, or working on another area;
- `idle`: there is no run;
- `completed[area]` set: `won`.

`directorStep(dt, fightState, seed)` returns the move to play:
- **Fighting:**
  - each skeleton attacks every 1.6 to 2.4 s, offset per skeleton, with `Throw` or `Interact`;
  - the spider answers every 2.5 s with a lunge, rear-up, or strike at one skeleton, and that skeleton plays `Hit_A` or `Hit_B`;
  - the same seed always gives the same moves, so tests are repeatable.
- **Standoff and idle:** both sides idle and face each other.
- **A newly kept item of this area** (the count of `kept` items goes up): the spider recoils, and one tiny spider plays dead and is removed (R10.6).

## 16. Memory and speed budget (R14), all in `src/config/screen4Limits.ts`
```ts
export const SCREEN4_LIMITS = {
  maxFps: 30, maxPixelRatio: 1.25, drawCallBudget: 80, triangleBudget: 200_000,
  spiderHiMaxTris: 3_000, spiderLoMaxTris: 800, tinyPerBlock: 8, tinyTotal: 32, tinyOnScreen5: 8,
  spiderGlbMaxBytes: 2 * 1024 * 1024, spiderGlbMaxTris: 15_000,
  emergeGapMs: 800, previewCardMaxChars: 300_000, assignSaveDebounceMs: 300,
} as const;
```
- **No new runtime dependency.** `SkeletonUtils` and the loaders are part of `three`.
- **Lazy loading:** `crewScene.ts`, `crewKit.ts`, `spiderKit.ts`, and `spiderMotion.ts` are imported only through dynamic `import()` from `crewPrep.ts`, so three.js stays out of the main bundle. A build check in W15 confirms the main chunk does not grow by more than 15 KB gzip.
- **Peak memory at a loading screen:** the loading warrior (Screen 2 assets) plus one screen's kit. The leaving screen's kit is already freed (4.3).

## 17. Accessibility (R15)
- Every control is a real `<button>` with a name. Focus outlines use `outline: 2px solid var(--s3-gold-hi)`.
- Both canvases have `aria-hidden="true"` and `pointer-events: none`.
- One polite live region per screen (`screen4/Announcer.tsx`) speaks fixed phrases. The fixed phrases cover: placement, refusal, "Run started for Frontend and Security", run stopped, "Frontend complete, 3 left", and victory.
- One `matchMedia('(prefers-reduced-motion: reduce)')` listener per screen sets `reduced` on the scene and on the strands (no CSS animation). It is removed on unmount.
- Contrast: gold `#ffd27a` on `#070708` is above 12:1. The dim block's title uses `--s3-dim` `#dcb96e` on `#070708` (about 10:1). Both meet 4.5:1 for text and 3:1 for icons.

## 18. Files
**New**
- `src/components/loading/TransitionLoading.tsx`, `src/components/screen2/useStreetStage.ts`
- `src/components/screen4/{Screen4,PreviewCard,PreviewPopup,WebStrands,WindowBlock,StopMenu,ReturnButton,CrewPopup,ApprovalPopup,SkeletonHits,SkullTray,Announcer}.tsx`, `src/components/screen4/{useBlockRects,useEscapeToStudio,leave,screen4Ui}.ts`
- `src/components/screen5/Screen5.tsx`
- `src/three/{crewPrep,crewKit,crewScene,crewSceneLayout,spiderKit,spiderMotion,skeletonDirector,fightDirector}.ts`
- `src/engine/areaBugs.ts`, `src/config/{securityMatch,screen4Limits}.ts`
- `src/store/{crewAssign,crewAssignStorage}.ts`, `src/hooks/useAreaCrew.ts`
- `src/styles/screen4.css` (imported in `main.tsx` like `screen3.css`)
- Tests listed per task in `tasks.md`

**Changed**
- `src/store/shellView.ts`, `src/hooks/useShell.ts` (F3.2)
- `src/components/StudioLayout.tsx` (F3.5, F16.4): routing, no Stop bar on 4, 5, and loading, export `useScreenLock`
- `src/components/screen2/LoadingStreet.tsx`, `streetLayout.ts` (F1.7): use the shared stage hook; optional picture size
- `src/three/scenePrep.ts` (F1.7): `task` parts. `src/three/sharedRenderer.ts` (F1.7): reset `localClippingEnabled`
- `src/store/sessionRecord.ts` (F10): save the loading target; new key in `clearAllSession` and `SAVED_PARTS`. `src/hooks/useSessionRestore.ts` (F10): `restoreTo`
- `src/hooks/useCrewRun.ts`, `src/hooks/useHarness.ts` (F14, exceptions E1 and E2 only)
- `src/App.tsx`: mount `useAreaCrew` once
- `src/components/screen3/icons.tsx` (F16.1): new icons `return`, `preview`, `stopMenu`, `web`, `crew`
- `src/components/SkeletonCrewScreen.tsx`, `DomainScreen.tsx`: their content moves into `CrewPopup` and `Screen5`. The old files are kept as thin re-exports while existing tests import them, then removed in W15 **only with the user's permission**.

**Untouched:** `api/*`, the AI adapter, `src/types/contracts.ts`, the scan engine, the Skillbook, Screens 1 to 3 (apart from the Skeleton Crew button now opening Loading A).

## 19. Test strategy
- **Pure modules** run in Node with fixed `dt` and seeds: `shellView`, `areaBugs` (counts, Security set, `spiderCount`), `securityMatch`, `crewAssign`, `crewAssignStorage`, `spiderMotion`, `skeletonDirector`, `fightDirector`, and `crewSceneLayout`.
- **`spiderKit`:** builds in Node (three.js geometry needs no WebGL). Tests check the triangle caps, the shared materials, the instance counts, and that `dispose` calls `dispose()` on every geometry, material, and texture it made (spied on the prototypes).
- **`scenePrep`:** task parts complete, time out, and are skipped with a reason. Progress never goes backward.
- **`TransitionLoading`:** the progress bar values, Back, and the order release, then wait one frame, then prepare (the 3D scene is mocked).
- **Screen tests (jsdom):**
  - the 3D scene is mocked;
  - no Stop bar or toolbar on 4 and 5;
  - the lock class;
  - Escape rules;
  - Preview mounts only on click and unmounts on close;
  - block dim, lit, and click;
  - the fallback tray with pick, place, and keyboard;
  - the Stop / Complete menu states;
  - the approval pop-up.
- **Crew (E1 and E2), with the existing fake deps of `crewRunController.test.ts`:**
  - `areas: ['frontend']` queues only frontend items;
  - Security includes `.env` and `auth` files;
  - `areas: []` is refused;
  - `stop({ keepBookmark: true })` keeps `patchbay.run.v1`;
  - plain `stop()` clears it;
  - every existing `crew*` test still passes.
- **`useAreaCrew`:** start on the first placement, pending while a run is active, start the pending areas after `finished`, no automatic start after `stopped`.
- **Manual (Unverified until the user runs it):**
  - the look of the spiders, windows, skeletons, and strands;
  - 30 fps on the 4 GB laptop;
  - the Chrome task manager memory stays flat across five loops of Screen 3 -> 4 -> 5 -> 4 -> 3;
  - the `scene_memory` log lines match before and after;
  - zero console errors.

## 20. Risks
| Risk | Mitigation |
|---|---|
| `Spawn_Ground` may not start below the ground in this rig | W9 checks the clip's root track first (**Inspect first**). If it does not rise from below, the skeleton's root is moved up from 1.2 heights below the ground over 1.1 s while the clip plays, with the same clipping plane. |
| Clipping on skinned materials costs a little more GPU time | Only one plane, and it is moved out of view after the emerge. |
| Extracting `useStreetStage` could change Screen 2 | It is a move, not a rewrite. The existing Screen 2 tests and a manual check of Screen 2 are part of W2's verify step. |
| E1 and E2 touch the crew loop in Phase 4 | Both are one-option additions, blocked until the user approves, and every existing crew test must pass. |
| A static page with heavy CSS in the card iframe | It is limited to 300,000 characters, has no scripts, and is one document only. Otherwise the fallback card is used. |

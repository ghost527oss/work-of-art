# Requirements: 17 skeleton-crew-screen4 (Phase 4, Screen 4, its loading screens, and the Screen 5 link)

Active phase: **Phase 4** (Visual UI and UX). Node family: **F17** (new; F1 to F16 exist in `traceability/PLAN.md`). Plan id: `P4-S4`.
Status: **approved for W1 and W2** (Spec Step 1 of 3, revised 2026-12-03 for the final Screen 4 assets). The user approved exceptions E1 and E2 and said "Go W1 to W2". Every other task waits for its own "Go".

Base: `main` after PR #18 (spec 17) and commit `512cb51` (the Screen 4 assets). Code branch for W1 and W2: `feat/phase4-screen4-loading`.

## 1. Purpose
Replace the wireframe Screen 4 (Skeleton Crew) with a full-screen dark scene, drawn over the user's spider-web picture.
- Four 3D skeletons jump out of a 3D volcanic portal, and the user places them on four broken wooden window frames: Frontend, Backend, APIs & Data, and Security.
- Only the windows that have a skeleton run the crew automation.
- Burning 3D spiders crawl on each window's sill, and their number shows how many bugs that area has.
- A lit window opens Screen 5, where the skeletons fight a 3D spider while the automation works on that area.
- Two loading screens (Screen 3 to 4, and Screen 4 to 5) load each heavy scene in steps, so a 4 GB RAM laptop never freezes or holds two heavy screens at once.

## 2. What exists today (inspected on `main`)
- **Screens 4 and 5:** `src/components/SkeletonCrewScreen.tsx` (Screen 4) and `src/components/DomainScreen.tsx` (Screen 5) are wireframe pages. `StudioLayout.tsx` shows them with the Stop bar on top and the live `SandboxPanel` on the left.
- **Screen state:** `src/store/shellView.ts` holds the screen state (`studio`, `skeleton`, `domain` + area) and the four areas `frontend`, `backend`, `security`, `api_data`.
- **Findings:** each scan finding has one `primary` area, a `path`, and a `firstLine` (`src/engine/scanFindingTypes.ts`).
- **Crew run:** `src/hooks/useCrewRun.ts` is mounted once in `App`. It can already build its queue from a given list of finding ids (`resumeFrom.remainingIds`). Today `stop()` clears the run bookmark (`patchbay.run.v1`).
- **Page measuring:** the crew run measures the page through hooks that the `SandboxPanel` publishes only while it is mounted (`src/edit/previewHandle.ts`).
- **3D:**
  - one shared WebGL renderer (`src/three/sharedRenderer.ts`);
  - the staged preloader (`src/three/scenePrep.ts`, typed for screens 3, 4, and 5; its parts are `model` or `image`);
  - the Screen 2 loading street (`src/components/screen2/LoadingStreet.tsx`, `warriorScene.ts`), with its leap-at-the-camera ending.
- **Skeleton models:** `public/asset/screen3/Skeleton_Warrior.glb` has 5,934 triangles, 10 mesh parts, 23 bones, and no clips. Clips come from two rig files:
  - `public/assets/screen1/Rig_Medium_General.glb`: `Idle_A`, `Idle_B`, `Hit_A`, `Hit_B`, `Throw`, `Interact`, ...
  - `public/assets/screen2/Rig_Medium_MovementBasic.glb`: `Walking_A`, `Jump_Start`, `Jump_Idle`, `Jump_Land`, ...
- **Tests:** they run in Node (`environment: 'node'`) with `renderToStaticMarkup` and pure-logic tests. There is no DOM library, and none is added.

### 2.1 The user's Screen 4 assets (in `public/asset/screen4/`, inspected)
| File | Facts |
|---|---|
| `screen4-bg.webp` | 1376 x 768, 167 KB. Deep charcoal with a dense golden spider web. The painted frames, in picture pixels (approximate; W3 tunes them on screenshots): a round return frame at (65, 61) with radius 24 (top-left); a round stop frame at (866, 66) with radius 24 (top, at 63% of the width, **not in the corner**); a gold-bordered preview box from (140, 296) to (342, 472); a hollow web circle at (1075, 370) with radius 80; a slightly lighter ground band from y = 700. |
| `window-frame.png` | 512 x 512 RGBA. A broken brown wooden window frame with a sill, no glass and no shutters, transparent inside and around. Opening about (150, 95) to (362, 385); sill top about y = 392. |
| `portal.glb` | 1.0 MB. Root `VolcanicPortalAltar` with groups `EmphasizedBasaltStaircase`, `CobblestonePlatform`, `BasaltPerimeterRocks`, `VolcanicArchwayAndMonoliths`, and `DimensionalPortalEffect` (holds mesh `ArchPortalVortex`). Five materials: 0 lava (emissive texture), 1 basalt rock (10,440 triangles, bump map), 2 riser lava (emissive texture), 3 white-hot crack (double-sided), 4 portal vortex (`BLEND`, emissive texture, double-sided). **153 mesh parts** (153 draw calls as exported), about 10,900 triangles, six textures of 384 px or smaller, no animation. Some parts carry `COLOR_0` (the old lava mask) and some have no UVs. |
| `AggressiveAnimal_Spider.fbx` | 1.96 MB binary FBX. One skinned mesh `spider_fat_01` (942 triangles, 2,826 vertices), 29 bones (`SpiderLLeg11` ... `SpiderRLeg43`, `SpiderMouthL/R`), one `MeshPhongMaterial` `spider_fur`. Clips: `idle` 2.0 s, `attack1` 1.0 s, `attack2` 1.33 s, `dodge` 0.67 s, `hit` 0.67 s, `walk` 1.0 s, `run` 0.57 s, `die` 1.33 s. |
| `spider_fur.png` | 512 x 512 RGBA fur texture with the red eyes painted in. |

## 3. Decisions already made with the user
- Icons and the four web strands are custom inline SVG. No emoji, no icon font, no image sprites.
- All spiders are the 3D `AggressiveAnimal_Spider.fbx` model with `spider_fur.png`. It is loaded once with three.js `FBXLoader` and reused as copies. No flat 2D spiders. (This replaces the earlier procedural spider and the optional `Spider.glb`.)
- The full live Sandbox is never started by Screen 4 or Screen 5 on their own. It opens only from a Preview button.
- Screen 5 uses the Screen 3 dark blackish-grey background, without the lava oval bar. The Screen 5 toolbar is decided later (not in this spec).
- **E1 and E2 are approved** (2026-12-03): the area-limited run and Stop and Save.
- Working answers to Q2, Q3, Q4, and Q6 (design section 0) stand unless the user changes them. Q5 (loading picture) is still open (R2.2).

## 4. Phase 4 exceptions (approved by the user on 2026-12-03)
- **E1 Area-limited run (R9).** The crew run gets one new start option: the list of areas to work on. The queue is built only from findings in those areas, using the existing id-list path. The loop steps, the Review / Autopilot gates, the approval card, the quota pause, the per-error retry cap, and the AI adapter stay exactly as they are.
- **E2 Stop and save (R11).** The crew run gets one new stop option that keeps the run bookmark, so "Resume run" can continue the remaining items later. Plain `stop()` keeps its current behaviour (clears the bookmark).

## 5. Requirements

### R1 Screens and transitions
- R1.1 The flow is: Screen 3 -> **Loading A** -> Screen 4 -> (click a lit window) -> **Loading B** -> Screen 5. Going from Screen 5 back to Screen 4 (Back, or after Complete) also passes through Loading A, because Screen 4's 3D parts were freed when Screen 5 opened.
- R1.2 Screen 4 and Screen 5 each have a "Return to Studio" icon button. On Screen 4 it sits inside the painted round return frame. The Escape key does the same, except when a pop-up or menu is open (Escape closes that first) or when focus is in a text field.
- R1.3 Leaving Screen 4 or Screen 5 for any screen first saves the session in the browser (the existing Save). These are all kept: applied changes, History, scan results, the crew run, the run bookmark, and the skeleton assignments (R8.6).
- R1.4 A screen is shown only after its loading screen has finished. The user never sees a half-loaded Screen 4 or Screen 5. This also holds after a page refresh that restores Screen 4 or Screen 5.
- R1.5 The screen state stays plain data in `shellView.ts`, with the loading screen added as one more state. A move that is not allowed returns the same object (current rule). The saved session record keeps its current format: a loading state is saved as its target screen.

### R2 Loading screens A and B
- R2.1 Both use the exact Screen 2 layout and behaviour: the stage, the skeleton's ground shadow, the 3D Skeleton Warrior on the shared canvas, the italic "Loading" word, the "#" button with its pop-up, the leap at the camera when loading is done, and the fade to black before the next screen.
- R2.2 **Background (Q5, open).** No loading picture has been supplied. Until the user names one, both loading screens show a dark gradient in the Screen 3 colours, and **no picture is requested**, so no 404 appears in the console. The picture's file name is one constant (`SCREEN4_ASSETS.loadingBg`, `null` for now). The user may choose `screen4-bg.webp` for it.
- R2.3 The progress tracks how much of the **target screen** is loaded into memory and ready to draw. It does not track repository loading. Each part is listed once its task builds it; a part that does not exist yet is not listed, and no part is faked.
  - **Screen 4 parts:**
    - from W2: the Screen 4 background picture and the window frame picture, both decoded;
    - from W3: the Screen 4 code;
    - from W4: the window data (bug counts and Security file matches);
    - from W5: the preview card;
    - from W7: the portal (parsed, merged by material, materials set), the skeleton model, the skeleton clips, the spider model and its fur texture, and the 3D shaders prepared ahead (`renderer.compileAsync`), including the bloom pass.
  - **Screen 5 parts:**
    - from W11: the Screen 5 code and its area data;
    - from W12: the skeleton model and fight clips, the spider model and its fur texture, and the shaders.
- R2.4 A progress bar under the "Loading" word fills by the share of finished parts (done or skipped) out of the total. It never moves backward, and it is full only when every part is finished. When a screen has no parts yet, the bar is full and the pop-up says so. The "#" pop-up lists every part with its plain status (pending, in progress, ready, skipped with reason) and the count "X of Y parts". No invented percentage appears anywhere (current Screen 2 rule).
- R2.5 Each part has the existing 10 s limit (`PART_TIMEOUT_MS`). A part that fails or times out is marked skipped with a plain reason, and loading goes on. The target screen then uses that part's fallback (R13).
- R2.6 Memory order: the screen being left frees its 3D objects and decoded pictures **before** the target screen's parts are decoded. Only one heavy screen's parts are in memory at a time. Decoded pictures are closed once the screen that shows them has opened (the page shows them from the browser cache).
- R2.7 The leap at the camera plays once every part is finished and the warrior has reached the middle. There is no extra minimum stand time on Loading A and Loading B (Q4 working answer). Screen 2 keeps its own 5 s rule.
- R2.8 Reduced motion: the warrior stands still and the screen fades when loading is done. No WebGL, or no warrior: the screen fades when loading is done. The animation loop pauses while the tab is hidden, and loading continues.
- R2.9 The "#" pop-up has a Back button that cancels loading, frees what was loaded, and returns to the screen the user came from. After a refresh-restore, Back returns to Screen 3.

### R3 Screen 4 layout and background
- R3.1 Screen 4 fills the window and never scrolls (`100dvh`, `overflow: hidden` on `html`, `body`, and the root). No lava bar, no Studio toolbar, no Stop bar.
- R3.2 The background is `screen4-bg.webp`, cover-fitted and centred. One mapping function turns picture pixels into screen pixels, recomputed on resize. Every control that sits on a painted shape uses it, so each control stays on its frame at every window size. The 3D scene uses the same mapping.
- R3.3 Placement, all through the R3.2 mapping:
  - the Return to Studio button inside the round return frame (top-left);
  - the Stop / Complete button inside the round stop frame (top, at 63% of the width);
  - the preview card inside the gold-bordered preview box (left);
  - the 3D portal under the preview box (bottom-left, R7.1);
  - the four window blocks staggered across the middle-right and right of the web (R5.1);
  - the skeletons' waiting spot on the ground band at the bottom centre;
  - the large watcher spider in the top-right corner (R6.5), never covering a control.
- R3.4 One small icon button opens a "Crew" pop-up that keeps every existing Screen 4 function reachable (R17).
- R3.5 Narrow screens (below 768 px wide): the same mapping applies with the picture anchored at the left. W14 checks every control stays on its frame and nothing scrolls down to 320 px wide.

### R4 Preview card, Preview button, and web strands
- R4.1 The preview card shows a small, non-interactive picture of the loaded app's start page, fitted inside the painted gold-bordered box. The picture is built once from the existing look-only static page with scripts off. When no static page can be built (for example a React/Vite repo without a built page), the card shows the repository name, the entry page title, and the file count instead.
- R4.2 The card is not the live Sandbox. It has no running scripts, no timers, and no layout checks.
- R4.3 Screen 4 and Screen 5 each have a "Preview" button (inline SVG icon and the word Preview). It opens the full live `SandboxPanel` in a pop-up window. Closing the pop-up unmounts the Sandbox and frees it. It never opens by itself.
- R4.4 While the Preview pop-up is open, the 3D loop of Screen 4 or Screen 5 pauses.
- R4.5 Four thin inline SVG silk strands run from the preview box's right edge to the four window blocks, over the painted web. They follow the blocks when the window is resized. A lit block's strand glows gold; a dim block's strand stays faint.
- R4.6 While the Preview pop-up is closed, the crew run's page-measuring and recipe steps cannot use the Sandbox. They are skipped with the crew run's existing plain reasons, and the Crew pop-up shows one line saying that opening Preview lets those steps run (Q2 working answer).

### R5 Window blocks
- R5.1 Each block is the `window-frame.png` picture (one decoded copy shared by all four). The blocks are staggered across the middle-right and right of the web, not in a flat grid, in this reading order: Frontend, Backend, APIs & Data, Security. Starting positions in picture pixels (centre, frame width): Frontend (590, 235, 170), Backend (1110, 180, 160), APIs & Data (830, 470, 170), and Security (1200, 520, 160). W4 tunes these on screenshots. No block covers a painted control frame or the watcher's corner.
- R5.2 A block with no skeleton is dim: the frame is darkened (`brightness` about 0.45) and the opening stays dark charcoal.
- R5.3 A block with at least one skeleton is lit: a warm golden-amber outer halo around the frame and a golden inner light filling the window opening (a radial gradient behind the frame picture). The skeleton(s) stand on the wooden sill. Lit and dim must be told apart without colour too: the title gains an "Active" mark, and the button's accessible name says "active".
- R5.4 Each block shows its title above the frame and its bug count below the sill, both readable on the dark web (text contrast at least 4.5:1). The count is the number of unique findings for that area from the merged scan and measured findings. Before the scan is done it shows "Scanning". When the scan failed it shows "No scan result".
- R5.5 The Security block's findings are the union of (a) findings whose `primary` area is `security`, and (b) findings in files matched as security-sensitive by name. The name match covers:
  - path parts `auth`, `login`, `logout`, `session`, `token`, `password`, `secret`, `credential`, `jwt`, `oauth`, `permission`;
  - `.env` files (`.env`, `.env.*`);
  - files labelled Configuration.

  A finding can count in Security and in its own area, but each block counts it once. The match list lives in one config file.
- R5.6 Clicking or pressing Enter on a lit block opens Loading B and then Screen 5 for that area. A dim block shows the hint "Place a skeleton here first" and does not navigate.

### R6 3D spiders (one FBX model, many copies, on fire)
- R6.1 The spider is `AggressiveAnimal_Spider.fbx` with `spider_fur.png`. Both are loaded **once** per screen visit through `FBXLoader`. Every spider on the screen is a copy (`SkeletonUtils.clone`) that shares the one geometry, the one material, and the one texture. Each crawling or fighting copy has its own animation mixer, and all copies share the clips. At most one spider set exists in memory at any time.
- R6.2 The spider's material is lit by the scene lights, keeps the fur texture, and shows the painted red eyes. It may be converted once from `MeshPhongMaterial` to `MeshStandardMaterial` if that reads better on screenshots (W9 decides).
- R6.3 **Tiny burning spiders on the sills.** Each block has a number of tiny spiders that grows with its bug count:
  - the count is `min(8, 1 + floor(log2(count)))`, and 0 bugs means no spiders (1 bug = 1 spider, 2 = 2, 4 = 3, 8 = 4, 16 = 5, 32 = 6, 64 = 7, 128 or more = 8);
  - the caps are `tinyPerBlock: 8` and `tinyTotal: 32` on Screen 4;
  - they crawl back and forth along their window's wooden sill with the `walk` clip, turning at the sill ends (`idle` briefly while turning), and they never take pointer events;
  - the exact bug count stays visible as the number (R5.4).
- R6.4 **Fire on the tiny spiders.** Each crawling spider carries two or three small flickering flame billboards. Each flame gets its own random scale, tilt, flicker speed, and phase. All flames on a screen are drawn by **one** instanced mesh with one small flame texture made in code, so there is no particle system and no extra draw call per spider. The watcher and the Screen 5 enemy are not on fire.
- R6.5 **Watcher spider.** One larger copy perches in the top-right corner. It faces forward toward the viewer with its legs splayed toward the screen edges. Its pose is set once (from `idle` at time 0), and then it stays **still**: no mixer and no per-frame matrix update.
- R6.6 **Enemy spider on Screen 5** (R10): it uses `idle`, `attack1`, `attack2`, `dodge`, `hit`, and `die`.
- R6.7 Reduced motion: spiders stand still in place (no crawling), and flames are shown without flicker. The counts still show.

### R7 The 3D portal and the skeletons coming out of it
- R7.1 `portal.glb` (`VolcanicPortalAltar`) stands in the bottom-left of Screen 4, under the preview box. It replaces the earlier plain hole. It is turned so its staircase faces the bottom centre, about 3/4 view, so the skeletons come down the stairs toward the ground.
- R7.2 Portal materials, set once after loading:
  - **Vortex** (`ArchPortalVortex` and `DimensionalPortalEffect` stay `visible = true`): material 4 keeps `BLEND` and is set to Arcane Violet. Its `color` is `#7c3aed`, its `emissive` is `#a855f7`, and its `emissiveIntensity` is `0.56`. The vortex swirls: its emissive map is replaced by a small spiral texture made in code, rotated around the arch centre at **1.2x** the base portal speed. The base speed is the source viewer's 1.45 rad/s, so the vortex turns at 1.74 rad/s.
  - **Stairs, lava, and rock glow:** materials 0, 2, and 3 (lava channels, stair riser glow, and white-hot cracks) use a warm orange-gold emissive with `emissiveIntensity = 0.65` **at all times**, also after the skeletons have come out.
  - **Rock** material 1 keeps its bump map. The unused `COLOR_0` lava mask is not used as a vertex colour, because it would darken the rock.
- R7.3 **Draw calls:** the portal's 153 mesh parts are merged once at load into one mesh per material (5 draw calls). The merge applies each part's world transform and keeps the materials. The separate parts are then freed.
- R7.4 **Timed Unreal Bloom (4 GB safe):**
  - From the first frame, Screen 4 renders directly with **no bloom pass**.
  - At exactly **1000 ms** after Screen 4 first shows, bloom turns **on**: three.js `UnrealBloomPass` with a luminance threshold, so the violet vortex and the 0.65 stair and lava glow bloom while the skeletons come out.
  - Once the fourth skeleton has landed on the ground, bloom turns **off**, rendering goes back to direct, and every bloom render target is disposed.
  - Bloom runs only on the visit that plays the emergence (coming from Screen 3), never when returning from Screen 5.
  - While bloom is on: pixel ratio 1.0, 8-bit render targets, bloom at half resolution. The bloom shaders are prepared during Loading A, so turning bloom on does not stall.
  - Reduced motion: bloom never turns on.
- R7.5 **Emergence:** starting at 1000 ms, the four skeletons come out of the vortex one after another, 800 ms apart (1.0 s, 1.8 s, 2.6 s, 3.4 s). Each one:
  1. appears in the arch behind the semi-transparent vortex;
  2. steps forward out of it onto the top step;
  3. jumps down the stairs to the ground (`Jump_Start`, `Jump_Idle`, `Jump_Land`);
  4. walks to its place at the bottom centre (`Walking_A`).
- R7.6 **Look-around idle:** a skeleton waiting at the bottom centre plays `Idle_A` and looks around now and then. Its head and upper chest turn left, then right, then up toward the windows, then back to the centre. Each look lasts 0.6 s, and the gap between looks is 2.5 to 4 s, different per skeleton (seeded). It keeps doing this until the user picks, drags, or assigns it.
- R7.7 When Screen 4 opens from Screen 5, skeletons that are still assigned appear standing on their sills, unassigned skeletons appear at the bottom centre, and nothing comes out of the portal (no bloom).
- R7.8 The four skeletons are copies of one decoded `Skeleton_Warrior.glb`. They share geometry, materials, texture, and clips; each has its own pose and mixer. They are named Skeleton 1 to Skeleton 4 for screen readers and keyboard use.
- R7.9 Reduced motion: no emergence. The skeletons appear directly at their places with no jump, no walk, and no look-around.

### R8 Assigning skeletons to blocks
- R8.1 **Drag:** the user grabs a skeleton (mouse or touch, pointer events with pointer capture) and drops it on a block. The skeleton follows the pointer while dragged. Dropping outside a block sends it back to the bottom centre.
- R8.2 **Tap or click:** the user taps a skeleton (it is marked as picked), then taps a block.
- R8.3 **Keyboard:** every skeleton and every block is a focusable control. Enter or Space on a skeleton picks it, Enter or Space on a block places it, and Escape cancels the pick.
- R8.4 After placement the skeleton walks to the block and jumps onto its wooden sill. A block can hold one to four skeletons, and a skeleton is on one block at a time.
- R8.5 A skeleton can be sent back to the bottom centre by dragging it off the block or with "Send back" in its small menu. While a crew run is active, sending back a skeleton from an area the run covers is refused with the plain reason "Stop the run first".
- R8.6 Assignments are saved with the session, and restored after a refresh and when returning from Screen 3 or Screen 5.
- R8.7 Each assignment, refusal, and send-back is announced in a polite live region.

### R9 Automation only on assigned blocks (exception E1, approved)
- R9.1 Placing the first skeleton when no run is active starts the crew run for the areas that have skeletons, in Review mode, using the user's current consent tick. AI items without consent are skipped with the existing plain reason (Q3 working answer).
- R9.2 The run's queue contains only findings of the assigned areas (for Security, the R5.5 set). A block without a skeleton never has items in the run.
- R9.3 Placing a skeleton on another block while a run is active does not change the running queue. That block lights up, shows "Waiting for the current run", and its area is included in the next run. When the current run **finishes** by itself, a new run starts for the waiting areas. After a stop of any kind, no new run starts by itself.
- R9.4 Everything else about the run is unchanged: Review and Autopilot, the Autopilot confirmation, approve / reject, the quota pause and Continue, the per-error retry cap, Undo run, the narration, and the AI adapter in mock or live mode.

### R10 Screen 5 and the skeleton-versus-spider fight
- R10.1 Screen 5 fills the window and never scrolls. Its background is the Screen 3 dark blackish-grey gradient, with no lava bar and no Studio toolbar. It has the area title, Return to Studio (R1.2), Back to Skeleton Crew (through Loading A), the Preview button (R4.3), and the Stop / Complete button (R11).
- R10.2 The existing Screen 5 content stays reachable in one side panel that scrolls inside itself:
  - the counts, the findings table, and finding details with Learn more;
  - the narration and the approve / reject card;
  - Changes made, and Request trace (APIs & Data).
- R10.3 One 3D view shows the skeleton(s) assigned to this area facing one enemy spider (the same FBX model, larger), with up to 8 tiny burning spiders around it (R6.3 count for this area).
- R10.4 While the run is working on an item of this area, the skeleton(s) fight the spider:
  - the skeletons attack (`Throw`, `Interact`) and take hits (`Hit_A`, `Hit_B`);
  - the spider strikes (`attack1`, `attack2`), dodges (`dodge`), and recoils (`hit`);
  - two to four skeletons stand around the spider and fight it together.
- R10.5 While the run waits for approval, is paused, or works on another area, the fighters face each other in idle poses (`idle` for the spider). When no run is active, they idle.
- R10.6 When an item of this area is kept (fixed), the spider plays `hit`, and one tiny spider (if any) plays `die` and disappears.
- R10.7 Victory starts when the user picks Complete (R11.4) or when the run has no items left for this area. Then:
  1. all spiders on Screen 5 play `die` (they play dead) and disappear;
  2. the skeletons pause in a short win pose;
  3. the app goes through Loading A to Screen 4, which plays R12.

### R11 Stop / Complete button and menu
- R11.1 A translucent round icon button sits inside the painted stop frame on Screen 4 (top, at 63% of the width) and in the top-right corner of Screen 5. Clicking it opens a small menu with three choices, in this order: "Stop and Save Automation", "Normal Stop", "Complete".
- R11.2 **Stop and Save Automation** (E2, approved): stops the run now, keeps every applied change, and keeps the run bookmark, so "Resume run" later offers the remaining items of the assigned areas.
- R11.3 **Normal Stop**: the existing Stop. It stops now, keeps every applied change, and clears the bookmark.
- R11.4 **Complete**: stops the run like Normal Stop, keeps every applied change, marks the area as complete (on Screen 5, that area; on Screen 4, every lit block), and starts the victory (R10.7 on Screen 5, R12 on Screen 4).
- R11.5 Complete never claims fixes that did not happen. When findings remain in a completed area, its block shows "N left" as text after the victory.
- R11.6 When no run is active, the two stop choices are disabled with the hint "No run is active". Complete is still allowed for lit blocks.
- R11.7 The menu closes on Escape and on a click outside it. It is keyboard reachable and returns focus to the button when closed.

### R12 Victory on Screen 4
- R12.1 For each completed block, its skeleton(s) stand on the wooden sill, then jump down to the ground at the bottom of the screen (`Jump_Start`, `Jump_Idle`, `Jump_Land`).
- R12.2 The burning spiders on that sill play `die` (they play dead), their flames go out, and they are removed from the scene.
- R12.3 The block returns to dim with a small check mark, the word "Complete", and "N left" when findings remain (R11.5). Its skeletons are unassigned and stand at the bottom centre.
- R12.4 The completed block's spiders stay away until the next scan result, or until a skeleton is placed on that block again (Q6 working answer).
- R12.5 Reduced motion: the skeletons appear on the ground and the spiders are removed without animation.

### R13 Failure and fallback behaviour
- R13.1 No WebGL, a lost GPU context that cannot be recovered, or a skeleton model that fails: Screen 4 still works.
  - The background, the blocks, the counts, the strands, and the Stop / Complete menu all work.
  - The skeletons become four focusable buttons with an inline SVG skull icon, which can be assigned by click, tap, or keyboard.
  - No portal and no spiders are drawn, and the counts stay visible.
- R13.2 The portal fails: no portal is drawn, no bloom runs, and the skeletons appear at the bottom centre. The spider or its texture fails: no spiders are drawn and the counts stay visible.
- R13.3 A lost GPU context is replaced on the next frame through the shared renderer, and the scene rebuilds from the data already in memory.
- R13.4 Every failure writes a plain reason to the app log. No error is swallowed silently, and no unhandled error or console error appears in a normal run (this includes no 404 for an asset that does not exist).

### R14 Memory and speed budget (4 GB RAM laptop)
- R14.1 One WebGL canvas per screen, borrowed from the shared renderer. The pixel ratio is at most 1.25 (1.0 while bloom is on and on small screens), and the frame rate is at most 30 a second.
- R14.2 The 3D loop stops while the tab is hidden and while the Preview pop-up is open (R4.4).
- R14.3 Object caps:
  - Screen 4: at most 32 tiny spiders, 1 watcher spider, 4 skeletons, 1 portal, and 1 flame mesh;
  - Screen 5: at most 4 skeletons, 1 enemy spider, 8 tiny spiders, and 1 flame mesh.
- R14.4 **Draw calls:** at most 100 per frame. That is 33 spiders (1 each) + 40 skeleton parts (4 x 10) + 5 portal materials + 1 flame mesh + up to 4 small extras, about 83 on Screen 4. This replaces the earlier 80, which assumed an instanced home-made spider. **Triangles:** at most 200,000. That is 33 x 942 + 4 x 5,934 + about 10,900 + flames, about 66,000 on Screen 4.
- R14.5 Bloom memory is allocated only while it is on (R7.4), at about 24 MB of GPU memory or less on a 1920 x 1080 screen, and it is disposed right after.
- R14.6 No new runtime dependency. `FBXLoader` (with the `fflate` copy inside `three`), `SkeletonUtils`, `BufferGeometryUtils`, `EffectComposer`, `RenderPass`, `UnrealBloomPass`, and `OutputPass` all come from the existing `three` package. Every 3D module is a lazy chunk, so three.js stays out of the main bundle.
- R14.7 Leaving Screen 4 or Screen 5 disposes every geometry, material, texture, mixer, render target, timer, listener, and animation frame it created, and releases the renderer lease. After leaving, `renderer.info.memory.geometries` and `renderer.info.memory.textures` are back to the values they had before the screen opened.
- R14.8 All limits and asset paths live in one config file (`src/config/screen4Limits.ts`).

### R15 Accessibility
- R15.1 Every button, block, and skeleton control has an accessible name and a visible focus outline. Icon contrast is at least 3:1 and text contrast at least 4.5:1 on the dark background.
- R15.2 The 3D canvases are decorative (`aria-hidden`) and never take pointer events. Pointer and keyboard input go to DOM controls placed over the skeletons and blocks.
- R15.3 Run status changes, victory, and refusals are announced in a polite live region.
- R15.4 `prefers-reduced-motion` is honoured everywhere (R2.8, R6.7, R7.4, R7.9, R12.5).

### R16 What must not change
- No change to `api/*`, the AI adapter, `src/types/contracts.ts`, the scan engine and its findings, the Skillbook, or the session record format.
- No change to the crew run loop beyond exceptions E1 and E2.
- Screen 1, Screen 2, and Screen 3 look and behave as they do now, apart from Screen 3's Skeleton Crew button opening Loading A.
- No new network call. No emoji.

### R17 Every existing Screen 4 function stays reachable
| Function today | Where it lives after spec 17 |
|---|---|
| Scan status line, Cancel, Scan again | Crew pop-up (top line) |
| Review / Autopilot choice and its confirmation | Crew pop-up, inside the unchanged `CrewRunPanel` |
| Code-lines consent tick and Deep Audit tick | Crew pop-up, inside `CrewRunPanel`. Placements read the same consent value. |
| Start crew run, Stop, Undo this run | Crew pop-up (`CrewRunPanel`). Stop and Complete are also in the Stop / Complete menu (R11). |
| Resume run offer | Crew pop-up, at the top of `CrewRunPanel` |
| Crew narration | Crew pop-up. On Screen 5 it is in the side panel. |
| Approve / reject card and recipe Apply / Not now | Approval pop-up that opens by itself on Screens 4 and 5 |
| What was checked | Crew pop-up (folded section) |
| First live AI request notice | Crew pop-up, above the Run panel (A14 rule) |
| Command bar | Crew pop-up |
| Live Preview (Sandbox) | Preview button pop-up (R4.3) |
| Open an area (Screen 5) | Lit window block (R5.6) |
| Back to Studio | Return button and Escape (R1.2) |

Each row is checked by a static-markup test in the task that moves it (W3, W5, W11).

## 6. Out of scope
- The Screen 5 toolbar (decided later).
- Running more than one crew run at the same time.
- New scan checks, new findings, or changes to how bugs are found.
- Sound.

## 7. Verification plan (detail in design and tasks)
- **Automated** (`npx vitest run ...`, `npm run typecheck`, `npm run build`), in Node with static markup and pure logic only:
  - screen state through the loading state, moves that are not allowed, and the session saved as the target;
  - loading progress: it never moves backward, it is full only when all parts are finished, and a timed-out part is skipped with a reason;
  - the Screen 2 finish decision (leap, 5 s stand, safety timers) is pinned before its code moves;
  - the spider count mapping and caps, and Security file matching;
  - the bloom timeline (off at 0 ms, on at 1000 ms, off after the fourth landing, never on the return visit or with reduced motion);
  - the portal merge (5 meshes, material settings 0.56 and 0.65, Arcane Violet colours);
  - the assignment store, the area-limited queue (E1), and stop-and-save (E2), with every existing crew test still passing;
  - disposal counts using fake objects.
- **In the browser** (Playwright screenshots in W2, W3 to W5, and W9): the look of each screen, compared with the assets and tuned until clean.
- **Manual**, marked **Unverified** until the user runs it on the 4 GB laptop: 30 fps; the tab's memory in the Chrome task manager staying flat across several Screen 3 -> 4 -> 5 -> 4 -> 3 loops; and zero console errors.

## 8. Open questions for the user
- **Q5** Which picture should the two loading screens use: `screen4-bg.webp`, a new file, or keep the dark gradient (R2.2)?
- **Q7** The painted stop frame is at the top, at 63% of the width, not in the corner. Should the Stop / Complete button sit in that frame (current requirement), or in the top-right corner over the web?
- Q2, Q3, Q4, and Q6 keep their working answers in design section 0 unless the user changes them.

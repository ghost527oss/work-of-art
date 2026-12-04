# Requirements: 17 skeleton-crew-screen4 (Phase 4, Screen 4, its loading screens, and the Screen 5 link)

Active phase: **Phase 4** (Visual UI and UX). Node family: **F17** (new; F1 to F16 exist in `traceability/PLAN.md`). Plan id: `P4-S4`.
Status: **W1 and W2 built (PR #19); W3 to W5 approved** (Spec Step 1 of 3, revised again 2026-12-03: Screen 4 is kept minimal and faithful to `screen4-bg.webp`; run controls live on Screen 5; each lit window has its own Stop and Complete). Every other task waits for its own "Go".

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
| `screen4-bg.webp` | 1376 x 768, 167 KB. Deep charcoal with a dense golden spider web. The painted frames, in picture pixels (approximate; W3 tunes them on screenshots): a round return frame at (65, 61) with radius 24 (top-left); a round frame at (866, 66) with radius 24 (top, at 63% of the width; it stays a painting, R3.4); a gold-bordered preview box from (140, 296) to (342, 472); a hollow web circle at (1075, 370) with radius 80; a slightly lighter ground band from y = 700. |
| `window-frame.png` | 512 x 512 RGBA. A broken brown wooden window frame with a sill, no glass and no shutters, transparent inside and around. Opening about (150, 95) to (362, 385); sill top about y = 392. |
| `portal.glb` | 1.0 MB. Root `VolcanicPortalAltar` with groups `EmphasizedBasaltStaircase`, `CobblestonePlatform`, `BasaltPerimeterRocks`, `VolcanicArchwayAndMonoliths`, and `DimensionalPortalEffect` (holds mesh `ArchPortalVortex`). Five materials: 0 lava (emissive texture), 1 basalt rock (10,440 triangles, bump map), 2 riser lava (emissive texture), 3 white-hot crack (double-sided), 4 portal vortex (`BLEND`, emissive texture, double-sided). **153 mesh parts** (153 draw calls as exported), about 10,900 triangles, six textures of 384 px or smaller, no animation. Some parts carry `COLOR_0` (the old lava mask) and some have no UVs. |
| `AggressiveAnimal_Spider.fbx` | 1.96 MB binary FBX. One skinned mesh `spider_fat_01` (942 triangles, 2,826 vertices), 29 bones (`SpiderLLeg11` ... `SpiderRLeg43`, `SpiderMouthL/R`), one `MeshPhongMaterial` `spider_fur`. Clips: `idle` 2.0 s, `attack1` 1.0 s, `attack2` 1.33 s, `dodge` 0.67 s, `hit` 0.67 s, `walk` 1.0 s, `run` 0.57 s, `die` 1.33 s. |
| `spider_fur.png` | 512 x 512 RGBA fur texture with the red eyes painted in. |

## 3. Decisions already made with the user
- Icons and the four web strands are custom inline SVG. No emoji, no icon font, no image sprites.
- All spiders are the 3D `AggressiveAnimal_Spider.fbx` model with `spider_fur.png`. It is loaded once with three.js `FBXLoader` and reused as copies. No flat 2D spiders. (This replaces the earlier procedural spider and the optional `Spider.glb`.)
- The full live Sandbox is never started by Screen 4 or Screen 5 on their own. It opens only from the Preview button on Screen 5.
- Screen 5 uses the Screen 3 dark blackish-grey background, without the lava oval bar. The Screen 5 toolbar is decided later (not in this spec).
- **E1 and E2 are approved** (2026-12-03): the area-limited run and Stop and Save.
- **Screen 4 is minimal** (2026-12-03): only the Return ring, the static preview card, the portal and its skeletons, the four windows with their spiders, and the watcher spider. No Crew pop-up, no approval pop-up, no Preview pop-up, no Resume run, no narration, no What was checked, and no global Stop / Complete button on Screen 4. Those live on Screen 5 (R10, R17).
- **Per-window Stop and Complete** (2026-12-03): hovering a lit window lifts it slightly and shows its own Stop and Complete controls (R5.7).
- **Loading screens** (2026-12-03): the dark charcoal gradient stays (Q5 closed). On Loading A the warrior walks in from the **left** edge (R2.1).
- Working answers to Q2, Q3, Q4, and Q6 (design section 0) stand unless the user changes them.

## 4. Phase 4 exceptions (approved by the user on 2026-12-03)
- **E1 Area-limited run (R9).** The crew run gets one new start option: the list of areas to work on. The queue is built only from findings in those areas, using the existing id-list path. The loop steps, the Review / Autopilot gates, the approval card, the quota pause, the per-error retry cap, and the AI adapter stay exactly as they are.
- **E2 Stop and save (R11).** The crew run gets one new stop option that keeps the run bookmark, so "Resume run" can continue the remaining items later. Plain `stop()` keeps its current behaviour (clears the bookmark).

## 5. Requirements

### R1 Screens and transitions
- R1.1 The flow is: Screen 3 -> **Loading A** -> Screen 4 -> (click a lit window) -> **Loading B** -> Screen 5. Going from Screen 5 back to Screen 4 (Back, or after Complete) also passes through Loading A, because Screen 4's 3D parts were freed when Screen 5 opened.
- R1.2 Screen 4 has exactly one fixed control: a hollow round "Return to Studio" button inside the painted top-left ring. Screen 5 has its own Return to Studio button. The Escape key does the same, except when a pop-up or menu is open (Escape closes that first), when focus is in a text field, or when a skeleton is picked (Escape cancels the pick).
- R1.3 Leaving Screen 4 or Screen 5 for any screen first saves the session in the browser (the existing Save). These are all kept: applied changes, History, scan results, the crew run, the run bookmark, and the skeleton assignments (R8.6).
- R1.4 A screen is shown only after its loading screen has finished. The user never sees a half-loaded Screen 4 or Screen 5. This also holds after a page refresh that restores Screen 4 or Screen 5.
- R1.5 The screen state stays plain data in `shellView.ts`, with the loading screen added as one more state. A move that is not allowed returns the same object (current rule). The saved session record keeps its current format: a loading state is saved as its target screen.

### R2 Loading screens A and B
- R2.1 Both use the exact Screen 2 layout and behaviour: the stage, the skeleton's ground shadow, the 3D Skeleton Warrior on the shared canvas, the italic "Loading" word, the "#" button with its pop-up, the leap at the camera when loading is done, and the fade to black before the next screen. On **Loading A** (to Screen 4) the warrior walks in from the **left** edge toward the centre. On Loading B and on Screen 2 he walks in from the right, as now.
- R2.2 **Background (Q5, closed 2026-12-03).** Both loading screens keep the dark charcoal gradient in the Screen 3 colours, and **no picture is requested**, so no 404 appears in the console. `SCREEN4_ASSETS.loadingBg` stays `null`.
- R2.3 The progress tracks how much of the **target screen** is loaded into memory and ready to draw. It does not track repository loading. Each part is listed once its task builds it; a part that does not exist yet is not listed, and no part is faked.
  - **Screen 4 parts:**
    - from W2: the Screen 4 background picture and the window frame picture, both decoded;
    - from W3: the Screen 4 code;
    - from W4: the window data (bug counts and Security file matches);
    - from W5: the preview card (its look-only page, built once);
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

### R3 Screen 4 layout and background (minimal, faithful to `screen4-bg.webp`)
- R3.1 Screen 4 fills the window and never scrolls (`100dvh`, `overflow: hidden` on `html`, `body`, and the root). No lava bar, no Studio toolbar, no Stop bar, no pop-up buttons, and no global Stop / Complete button.
- R3.2 The background is `screen4-bg.webp`, cover-fitted and centred. One mapping function turns picture pixels into screen pixels, recomputed on resize. Every element that sits on a painted shape uses it, so each stays on its frame at every window size. The 3D scene uses the same mapping.
- R3.3 What Screen 4 shows, and nothing else:
  - **top-left:** the hollow round Return to Studio button inside the painted ring (R1.2);
  - **left:** the static miniature preview card inside the gold-bordered box (R4);
  - **bottom-left:** the 3D portal under the preview box, with the skeletons coming out of it (R7);
  - **middle-right and right:** the four staggered broken wooden windows with their burning sill spiders (R5, R6);
  - **top-right corner:** the large still watcher spider (R6.5);
  - **bottom centre:** the ground band where the skeletons wait.
- R3.4 The painted round frame at the top (picture (866, 66)) stays a painting: no control is placed in it (Q7 closed 2026-12-03).
- R3.5 The only overlay that may appear on Screen 4 is the existing first-live-request notice, and only while a crew AI request is held for it (A14 rule, F14.8). Without it, a run started from Screen 4 would wait for a button nobody can see.
- R3.6 Narrow screens (below 768 px wide): the same mapping applies with the picture anchored at the left. W14 checks every element stays on its frame and nothing scrolls down to 320 px wide. (As built in W14: the map keeps the safe box `SCREEN4_SAFE` on screen at every shape instead of anchoring left, see design 5.1.)

### R4 Preview card and web strands
- R4.1 The preview card shows a small, non-interactive picture of the loaded app's start page, fitted inside the painted gold-bordered box. The picture is built once (during Loading A) from the existing look-only static page with scripts off. When no static page can be built (for example a React/Vite repo without a built page), or the page is larger than 300,000 characters, the card shows the repository name, the entry page title, and the file count instead.
- R4.2 The card is not the live Sandbox. It has no running scripts, no timers, no layout checks, and **no network requests**: it runs in an `iframe` with an empty `sandbox` attribute and a stricter content policy that allows only inline styles and `data:` pictures and fonts.
- R4.3 Screen 4 has **no** Preview button and never mounts the live `SandboxPanel`. The live Sandbox opens only from the Preview button on Screen 5 (R10.1).
- R4.4 Four thin inline SVG silk strands run from the preview box's right edge to the four windows, over the painted web. They follow the windows when the window size changes. A lit window's strand glows gold; a dim window's strand stays faint.
- R4.5 While the live Sandbox is closed, the crew run's page-measuring and recipe steps cannot use it. They are skipped with the crew run's existing plain reasons (Q2 working answer). Screen 5 shows one line saying that opening Preview lets those steps run.

### R5 Window blocks
- R5.1 Each window is the `window-frame.png` picture (one decoded copy shared by all four). The windows are staggered across the middle-right and right of the web, not in a flat grid, in this reading order: Frontend, Backend, APIs & Data, Security. Starting positions in picture pixels (centre, frame width): Frontend (590, 235, 170), Backend (1110, 180, 160), APIs & Data (830, 470, 170), and Security (1200, 520, 160). W4 tunes these on screenshots. No window covers the Return ring, the preview box, the portal, or the watcher's corner.
- R5.2 A window with no skeleton is dim: the frame is darkened (`brightness` about 0.45) and the opening stays dark charcoal.
- R5.3 A window with at least one skeleton is lit: a warm golden-amber outer halo around the frame and a golden inner light filling the opening (a radial gradient behind the frame picture). The skeleton(s) stand on the wooden sill. Lit and dim must be told apart without colour too: the title gains a small flame mark, and the window's accessible name says "active".
- R5.4 Each window shows its title above the frame and its bug count below the sill, both readable on the dark web (text contrast at least 4.5:1). The count is the number of unique findings for that area from the merged scan and measured findings. A finding counts in every area it belongs to (its `areas`), the same way Screen 5 lists it. Before the scan is done it shows "Scanning". When the scan failed it shows "No scan result". While the run waits for the user's approval of a change in this area, the count line says "Waiting for you: open this window".
- R5.5 The Security window's findings are the union of (a) findings whose areas include `security`, and (b) findings in files matched as security-sensitive by name. The name match covers:
  - path parts `auth`, `login`, `logout`, `session`, `token`, `password`, `secret`, `credential`, `jwt`, `oauth`, `permission`;
  - `.env` files (`.env`, `.env.*`);
  - files labelled Configuration.

  A finding can count in Security and in its own area, but each window counts it once. The match list lives in one config file.
- R5.6 Clicking or pressing Enter on a lit window's frame opens Loading B and then Screen 5 for that area. A dim window shows the hint "Place a skeleton here first" and does not navigate.
- R5.7 **Hover lift and per-window controls.** When the pointer is over a lit window, or keyboard focus is inside it:
  - the window lifts slightly with a smooth, short transition (about 6 px up over 180 ms, with the halo growing a little); with reduced motion it does not move, and only the halo changes;
  - two small controls appear on the window: **Stop** (a square icon and the word Stop) and **Complete** (a check icon and the word Complete);
  - on touch screens (no hover), a lit window shows both controls all the time;
  - dim windows never show them.
- R5.8 **Stop** on a window stops the automation for that window's area (R11.2). **Complete** on a window plays the victory for that window (R12).

### R6 3D spiders (one FBX model, many copies, on fire)
- R6.1 The spider is `AggressiveAnimal_Spider.fbx` with `spider_fur.png`. Both are loaded **once** per screen visit through `FBXLoader`. Every spider on the screen is a copy (`SkeletonUtils.clone`) that shares the one geometry, the one material, and the one texture. Each crawling or fighting copy has its own animation mixer, and all copies share the clips. At most one spider set exists in memory at any time.
- R6.2 The spider's material is lit by the scene lights, keeps the fur texture, and shows the painted red eyes. It may be converted once from `MeshPhongMaterial` to `MeshStandardMaterial` if that reads better on screenshots (W9 decides).
- R6.3 **Tiny burning spiders on the sills.** Each window has a number of tiny spiders that grows with its bug count:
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

### R8 Assigning skeletons to windows
- R8.1 **Drag:** the user grabs a skeleton (mouse or touch, pointer events with pointer capture) and drops it on a window. The skeleton follows the pointer while dragged. Dropping outside a window sends it back to the bottom centre.
- R8.2 **Tap or click:** the user taps a skeleton (it is marked as picked), then taps a window.
- R8.3 **Keyboard:** every skeleton and every window is a focusable control. Enter or Space on a skeleton picks it, Enter or Space on a window places it, and Escape cancels the pick.
- R8.4 After placement the skeleton walks to the window and jumps onto its wooden sill. A window can hold one to four skeletons, and a skeleton is on one window at a time.
- R8.5 A skeleton can be sent back to the bottom centre by dragging it off the window, by picking it and then clicking the bare picture, or with Delete or Backspace on its button (no extra menu, to keep Screen 4 clear). While a crew run is active, sending back the **last** skeleton from a window the run covers is refused with the plain reason "Stop the run first"; one of several may leave, because the window stays lit.
- R8.6 Assignments are saved with the session, and restored after a refresh and when returning from Screen 3 or Screen 5.
- R8.7 Each assignment, refusal, and send-back is announced in a polite live region.

### R9 Automation only on assigned windows (exception E1, approved)
- R9.1 Placing the first skeleton when no run is active starts the crew run for the areas that have skeletons, in Review mode, using the user's current consent tick. AI items without consent are skipped with the existing plain reason (Q3 working answer). Until W10 is built, placing a skeleton only lights its window.
- R9.2 The run's queue contains only findings of the assigned areas (for Security, the R5.5 set). A window without a skeleton never has items in the run.
- R9.3 Placing a skeleton on another window while a run is active does not change the running queue. That window lights up, shows "Waiting for the current run", and its area is included in the next run. When the current run **finishes** by itself, a new run starts for the waiting areas. After a stop of any kind, no new run starts by itself.
- R9.4 Everything else about the run is unchanged: Review and Autopilot, the Autopilot confirmation, approve / reject, the quota pause and Continue, the per-error retry cap, Undo run, the narration, and the AI adapter in mock or live mode.

### R10 Screen 5: the run controls and the skeleton-versus-spider fight
- R10.1 Screen 5 fills the window and never scrolls. Its background is the Screen 3 dark blackish-grey gradient, with no lava bar and no Studio toolbar. It has the area title, Return to Studio (R1.2), Back to Skeleton Crew (through Loading A), the **Preview** button, and the Stop / Complete menu (R11.4). The Preview button opens the live `SandboxPanel` in a pop-up; closing it unmounts and frees the Sandbox, and the 3D loop pauses while it is open.
- R10.2 **Every run control lives on Screen 5**, in one side panel that scrolls inside itself:
  - the scan status line with Cancel and Scan again;
  - the Run panel: Resume run, Review / Autopilot with its confirmation, the code-lines consent tick, Deep Audit, Start crew run, Stop, Undo this run;
  - the first-live-request notice, the command bar, and the crew narration;
  - the approve / reject card (an approval pop-up that opens by itself) and recipe Apply / Not now;
  - What was checked, the area map with the links between areas, and the worker slots;
  - the counts, the findings table, finding details with Learn more, Changes made, and Request trace (APIs & Data).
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
  3. the app goes through Loading A to Screen 4, which plays R12 for that window.
- R10.8 Until W11 builds the new Screen 5, the existing Screen 5 page carries these controls. W3 moves the run controls that leave Screen 4 onto it, so nothing is unreachable at any point.

### R11 Stop and Complete
- R11.1 **On Screen 4** there is no global Stop / Complete button. Each lit window has its own Stop and Complete (R5.7).
- R11.2 **Stop on a window** stops the automation for that window's area:
  - when the active run covers only that area, the run stops (the existing Normal Stop: applied changes stay, and the bookmark is cleared);
  - **Q8 answered by the user (2026-12-03): Stop on one window stops only that window; every other window with a skeleton keeps working.** When the active run also covers other lit windows, their work goes on without them being stopped. How the crew loop does this (it runs one queue at a time) is settled in W10: **the user chose option (a)** (2026-12-03), within E1. The loop skips the stopped window's remaining items as it reaches them, and no exception E3 is needed;
  - the stopped window stays lit with its skeleton(s) on the sill, and its count line says "Stopped". It is left out of automatic runs until a skeleton is placed on it again, or a run is started for it on Screen 5.
- R11.3 **Complete on a window** does what Stop does for that area, then marks the area complete and plays the Screen 4 victory for that window (R12). It never claims fixes that did not happen: when findings remain, the window shows "N left" as text after the victory.
- R11.4 **On Screen 5**, a translucent round button in the top-right corner opens a small menu with three choices, in this order:
  - "Stop and Save Automation" (E2): stops now and keeps the bookmark, so "Resume run" offers the rest later;
  - "Normal Stop": the existing Stop;
  - "Complete": stops like Normal Stop, marks this area complete, and plays R10.7.
- R11.5 When no run is active, the stop choices are disabled with the hint "No run is active". Complete is still allowed for an area that has a skeleton.
- R11.6 Menus close on Escape and on a click outside them, are keyboard reachable, and return focus to their button when closed.

### R12 Victory on Screen 4 (one window at a time)
- R12.1 After Complete on a window (or on arriving from Screen 5's victory for that area), each of its skeletons:
  1. steps out onto the wooden sill;
  2. stands upright on the window with natural poses (spine straight, arms down, a short `Idle_B`, and a look down at the ground);
  3. jumps down to the ground at the bottom of the screen (`Jump_Start`, `Jump_Idle`, `Jump_Land`).

  The skeletons on one window go 0.25 s apart.
- R12.2 As the skeletons land, the burning spiders on that sill play `die` (they play dead), their flames go out, and they are removed from the scene.
- R12.3 The window returns to dim with a small check mark, the word "Complete", and "N left" when findings remain (R11.3). Its skeletons are unassigned and walk to the bottom centre.
- R12.4 The completed window's spiders stay away until the next scan result, or until a skeleton is placed on that window again (Q6 working answer).
- R12.5 Reduced motion: the skeletons appear on the ground and the spiders are removed without animation.

### R13 Failure and fallback behaviour
- R13.1 No WebGL, a lost GPU context that cannot be recovered, or a skeleton model that fails: Screen 4 still works.
  - The background, the windows, the counts, the strands, and and each lit window's Stop and Complete all work.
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
- R15.1 Every button, window, and skeleton control has an accessible name and a visible focus outline. Icon contrast is at least 3:1 and text contrast at least 4.5:1 on the dark background.
- R15.2 The 3D canvases are decorative (`aria-hidden`) and never take pointer events. Pointer and keyboard input go to DOM controls placed over the skeletons and blocks.
- R15.3 Run status changes, victory, and refusals are announced in a polite live region.
- R15.4 `prefers-reduced-motion` is honoured everywhere (R2.8, R6.7, R7.4, R7.9, R12.5).

### R16 What must not change
- No change to `api/*`, the AI adapter, `src/types/contracts.ts`, the scan engine and its findings, the Skillbook, or the session record format.
- No change to the crew run loop beyond exceptions E1 and E2.
- Screen 1, Screen 2, and Screen 3 look and behave as they do now, apart from Screen 3's Skeleton Crew button opening Loading A.
- No new network call. No emoji.

### R17 Every existing Screen 4 function stays reachable (on Screen 5)
| Function on today's Screen 4 | Where it lives after spec 17 |
|---|---|
| Scan status line, Cancel, Scan again | Screen 5 side panel |
| Review / Autopilot choice and its confirmation | Screen 5, inside the unchanged `CrewRunPanel` |
| Code-lines consent tick and Deep Audit tick | Screen 5, inside `CrewRunPanel`. Placements on Screen 4 read the same consent value. |
| Start crew run, Stop, Undo this run | Screen 5 (`CrewRunPanel`) and the Screen 5 Stop / Complete menu. On Screen 4, placing a skeleton starts a run, and each lit window has Stop and Complete. |
| Resume run offer | Screen 5, at the top of `CrewRunPanel` |
| Crew narration | Screen 5 side panel |
| Approve / reject card and recipe Apply / Not now | Screen 5 (an approval pop-up that opens by itself). Screen 4 shows "Waiting for you: open this window" on that window. |
| What was checked | Screen 5 side panel |
| First live AI request notice | Screen 5, above the Run panel; on Screen 4 only while a request is held (R3.5) |
| Command bar | Screen 5 side panel |
| Area map, links between areas, worker slots, Start Crew | Screen 5 side panel |
| Live Preview (Sandbox) | Screen 5 Preview button pop-up (R10.1) |
| Open an area (Screen 5) | A lit window on Screen 4 (R5.6) |
| Back to Studio | The Return ring and Escape (R1.2) |

W3 moves the run controls onto the existing Screen 5 page in the same commit that takes them off Screen 4, and tests each row there.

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
- Q5 and Q7 are closed (2026-12-03): gradient loading screens, and no control in the painted top frame.
- Q2, Q3, Q4, and Q6 keep their working answers in design section 0 unless the user changes them.
- **Q8 (answered 2026-12-03):** Stop on one window stops only that window; the other windows with skeletons keep working (R11.2).

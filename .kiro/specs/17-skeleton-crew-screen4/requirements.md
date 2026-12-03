# Requirements: 17 skeleton-crew-screen4 (Phase 4, Screen 4, its loading screens, and the Screen 5 link)

Active phase: **Phase 4** (Visual UI and UX). Node family: **F17** (new; F1 to F16 exist in `traceability/PLAN.md`). Plan id: `P4-S4`.
Status: **draft for approval** (Spec Step 1 of 3, 2026-12-02). No code is written until the user says "Go". Design (Step 2) and tasks (Step 3) follow after this file is approved.

Base: `main` after PR #16 and PR #17 (Screen 3) were merged. Branch for this spec: `spec/17-skeleton-crew-screen4`.

## 1. Purpose
Replace the wireframe Screen 4 (Skeleton Crew) with a full-screen dark 3D scene. The user places skeleton workers on four window blocks (Frontend, Backend, APIs & Data, Security). Only the blocks that have a skeleton run the crew automation. Small realistic 3D spiders on each block show how many bugs that area has. A lit block opens Screen 5, where the skeletons fight a 3D spider while the automation works on that area. Two loading screens (Screen 3 to 4, Screen 4 to 5) load each heavy scene in steps, so a 4 GB RAM laptop never freezes or holds two heavy screens at once.

## 2. What exists today (inspected on `main`)
- `src/components/SkeletonCrewScreen.tsx` (Screen 4) and `src/components/DomainScreen.tsx` (Screen 5) are wireframe pages. `StudioLayout.tsx` shows them with the Stop bar on top and the live `SandboxPanel` on the left.
- `src/store/shellView.ts` holds the screen state (`studio`, `skeleton`, `domain` + area) and the four areas `frontend`, `backend`, `security`, `api_data`.
- Scan findings each have one `primary` area, a `path`, and a `firstLine` (`src/engine/scanFindingTypes.ts`). `areaCounts` in `src/engine/scanView.ts` counts them by area and severity.
- The crew run (`src/hooks/useCrewRun.ts`) is mounted once in `App` and survives screen changes. It can already build its queue from a given list of finding ids (`resumeFrom.remainingIds`). Today `stop()` clears the run bookmark (`patchbay.run.v1`), so a stopped run cannot be resumed.
- The crew run measures the page through hooks that the `SandboxPanel` publishes only while it is mounted (`src/edit/previewHandle.ts`).
- 3D: one shared WebGL renderer (`src/three/sharedRenderer.ts`), the staged preloader (`src/three/scenePrep.ts`, already typed for screens 3, 4, 5), and the Screen 2 loading street (`src/components/screen2/LoadingStreet.tsx`, `warriorScene.ts`) with its leap-at-the-camera ending.
- Models: `public/asset/screen3/Skeleton_Warrior.glb` (367 KB, no clips, same file as the Screen 2 one). Clips come from `public/assets/screen1/Rig_Medium_General.glb` (828 KB: `Spawn_Ground`, `Idle_A`, `Idle_B`, `Hit_A`, `Hit_B`, `Throw`, `Interact`, `Death_A`, ...) and `public/assets/screen2/Rig_Medium_MovementBasic.glb` (674 KB: `Walking_A`, `Running_A`, `Jump_Start`, `Jump_Idle`, `Jump_Land`, `Jump_Full_Short`, ...). Screen 2 already merges both clip sets onto the warrior.
- No spider model exists in the repo.

## 3. Decisions already made with the user
- Icons and the web strands are custom inline SVG. No emoji, no icon font, no image sprites.
- **All spiders are realistic 3D models** in the same single 3D viewer as the skeletons, never flat 2D drawings.
- The user supplies the loading screen background in `public/asset/screen4/` (`asset`, no s). An optional spider model may be placed at `public/asset/screen4/Spider.glb`.
- The full live Sandbox is never started by Screen 4 or Screen 5 on their own. It opens only from a Preview button.
- Screen 5 uses the Screen 3 dark blackish-grey background, without the lava oval bar. The Screen 5 toolbar is decided later (not in this spec).

## 4. Phase 4 exceptions that need the user's explicit approval
`build-phases.md` forbids altering the automation / auto-fix loop logic in Phase 4. Two requirements below touch the crew run's inputs. They are kept as small as possible, and they need an explicit "yes" from the user before the design step:
- **E1 Area-limited run (R9).** The crew run gets one new start option: the list of areas to work on. The queue is built only from findings in those areas, using the existing id-list path. The loop steps, the Review / Autopilot gates, the approval card, the quota pause, the per-error retry cap, and the AI adapter stay exactly as they are.
- **E2 Stop and save (R11).** The crew run gets one new stop option that keeps the run bookmark, so "Resume run" can continue the remaining items later. Plain `stop()` keeps its current behaviour (clears the bookmark).

## 5. Requirements

### R1 Screens and transitions
- R1.1 The flow is: Screen 3 -> **Loading A** -> Screen 4 -> (click a lit block) -> **Loading B** -> Screen 5. Going from Screen 5 back to Screen 4 (Back, or after Complete) also passes through Loading A, because Screen 4's 3D parts were freed when Screen 5 opened.
- R1.2 Screen 4 and Screen 5 each have a small translucent "Return to Studio" icon button in the top-left corner. The Escape key does the same, except when a pop-up or menu is open (Escape closes that first) or when focus is in a text field.
- R1.3 Leaving Screen 4 or Screen 5 for any screen first saves the session in the browser (the existing Save). Applied changes, History, scan results, the crew run, the run bookmark, and the skeleton assignments (R8.6) are kept.
- R1.4 A screen is shown only after its loading screen has finished. The user never sees a half-loaded Screen 4 or Screen 5.
- R1.5 The screen state stays plain data in `shellView.ts`, with the loading screens added as states. A move that is not allowed returns the same object (current rule).

### R2 Loading screens A and B
- R2.1 Both use the exact Screen 2 layout and behaviour: the background layer, the skeleton's ground shadow, the 3D Skeleton Warrior on the shared canvas, the italic "Loading" word, the "#" button with its pop-up, the leap at the camera when loading is done, and the fade to black before the next screen.
- R2.2 The background is the user's image from `public/asset/screen4/`. Until that file exists, a plain dark gradient in the Screen 3 colours is shown. Loading A and Loading B use the same image unless the user supplies two.
- R2.3 The progress tracks how much of the **target screen** is loaded into memory and ready to draw. It does not track repository loading. The parts are:
  - Screen 4: the Screen 4 code chunk; the skeleton model decoded; the skeleton clips decoded; the spider (model decoded, or procedural geometry built); shaders compiled ahead (`renderer.compileAsync`); the window-block data (bug counts and Security file matches) computed; the preview card prepared.
  - Screen 5: the Screen 5 code chunk; the skeleton model and fight clips decoded; the spider; shaders compiled; the domain's findings and its share of the crew run ready.
- R2.4 A progress bar under the "Loading" word fills by the share of parts that are finished (done or skipped) out of the total. It never moves backward, and it is full only when every part is finished. The "#" pop-up lists every part with its plain status (pending, in progress, ready, skipped with reason) and the count "X of Y parts". No invented percentage appears anywhere (current Screen 2 rule).
- R2.5 Each part has the existing 10 s limit (`PART_TIMEOUT_MS`). A part that fails or times out is marked skipped with a plain reason and loading goes on. The target screen then uses that part's fallback (R13).
- R2.6 Memory order: the screen being left frees its 3D objects and decoded pictures **before** the target screen's parts are decoded. Only one heavy screen's parts are in memory at a time.
- R2.7 The leap at the camera plays once every part is finished. There is no extra minimum stand time on Loading A and Loading B (Screen 2 keeps its own 5 s rule). See open question Q4.
- R2.8 Reduced motion: the warrior stands still and the screen fades when loading is done. No WebGL or no warrior: the screen fades when loading is done. The animation loop pauses while the tab is hidden, and loading continues.
- R2.9 The "#" pop-up has a Back button that cancels loading, frees what was loaded, and returns to the screen the user came from.

### R3 Screen 4 layout
- R3.1 Screen 4 fills the window and never scrolls (`100dvh`, `overflow: hidden` on `html`, `body`, and the root). No lava bar, no Studio toolbar, no Stop bar.
- R3.2 Background: the Screen 3 dark blackish-grey gradient, reused from the Screen 3 CSS variables.
- R3.3 Left: the small preview card (R4). Right: the four window blocks in a 2 by 2 grid in this order: Frontend, Backend, APIs & Data, Security. Bottom centre: the ground with the hole and the skeletons (R7). Top-right corner: the translucent Stop / Complete button (R11) and, beside it, the large watcher spider (R6.5), which never covers the button.
- R3.4 One small icon button opens a "Crew" pop-up that keeps the existing Screen 4 functions reachable: scan status and Scan again, the Review / Autopilot choice with its confirmation, the code-lines consent tick, Resume run, the run panel, the narration, and What was checked. The approve / reject card opens by itself in a pop-up whenever a change waits for approval, on Screen 4 and on Screen 5.
- R3.5 Narrow screens (below 768 px wide): the preview card shrinks to a corner, the blocks stay 2 by 2 above the ground, and the page still does not scroll down to 320 px wide.

### R4 Preview card, Preview button, and web strands
- R4.1 The left side shows a small, non-interactive preview card of the loaded app's start page. The card is a still miniature built once from the existing look-only static page with scripts off. When no static page can be built (for example a React/Vite repo without a built page), the card shows the repository name, the entry page title, and the file count instead.
- R4.2 The card is not the live Sandbox. It has no running scripts, no timers, and no layout checks.
- R4.3 Screen 4 and Screen 5 each have a "Preview" button (inline SVG icon and the word Preview). It opens the full live `SandboxPanel` in a pop-up window. Closing the pop-up unmounts the Sandbox and frees it. It never opens by itself.
- R4.4 While the Preview pop-up is open, the 3D loop of Screen 4 or Screen 5 pauses.
- R4.5 Four spider-web strands (inline SVG, thin silk lines with a slight sag and a few cross threads) run from the preview card to the four window blocks. They follow the blocks when the window is resized. A lit block's strand glows; a dim block's strand stays faint.
- R4.6 While the Preview pop-up is closed, the crew run's page-measuring and recipe steps cannot use the Sandbox. They are skipped with the crew run's existing plain reasons, and the Crew pop-up shows one line saying that opening Preview lets those steps run. See open question Q2.

### R5 Window blocks
- R5.1 Each block is an inline SVG open window: a frame, a sill, and two open shutters. Its title is written on top: Frontend, Backend, APIs & Data, Security.
- R5.2 A block with no skeleton is dim (dark glass, faint frame).
- R5.3 A block with at least one skeleton is lit: a glowing outer light around the frame and a warm yellow interior. Lit and dim must be told apart without colour too (a frame outline change and the word "Active" for screen readers).
- R5.4 Each block shows its exact bug count as a number (unique findings for that area from the merged scan and measured findings). Before the scan is done it shows "Scanning". When the scan failed it shows "No scan result".
- R5.5 The Security block's findings are the union of (a) findings whose `primary` area is `security` and (b) findings in files matched as security-sensitive by name: path parts `auth`, `login`, `logout`, `session`, `token`, `password`, `secret`, `credential`, `jwt`, `oauth`, `permission`, `.env` files (`.env`, `.env.*`), and files labelled Configuration. A finding can count in Security and in its own area; each block counts it once. The match list lives in one config file.
- R5.6 Clicking or pressing Enter on a lit block opens Loading B and then Screen 5 for that area. A dim block shows the hint "Place a skeleton here first" and does not navigate.

### R6 3D spiders (one model, many copies)
- R6.1 The spider is realistic and shaded: a two-part body (head-chest and a larger abdomen), a dark glossy material with soft highlights, eight legs with at least three joints each that move in a walking gait (alternating leg groups), and glowing red eyes (at least two large and four small) that light up slightly with an emissive material.
- R6.2 When `public/asset/screen4/Spider.glb` exists, loads in time, and is within the limits of R14 (file size and triangles), it is used instead of the built-in spider, with its own clips if it has them. Otherwise the built-in procedural spider is used and the reason is written to the app log.
- R6.3 The spider's geometry and materials are created **once per screen visit** and shared by every spider copy on that screen (instancing or shared references, no copy of geometry or material per spider). At most one spider set exists in memory at any time.
- R6.4 **Tiny spiders on the blocks.** Each block shows a number of tiny spiders that grows with its bug count: 0 bugs = no spiders; otherwise `min(8, 1 + floor(log2(count)))` (1 bug = 1, 2 = 2, 4 = 3, 8 = 4, 16 = 5, 32 = 6, 64 = 7, 128 or more = 8). At most 8 per block and 32 on Screen 4. They crawl over their own block inside its outline, turning at the edges, and never take pointer events. The exact count stays visible as the number (R5.4).
- R6.5 **Watcher spider.** One larger spider perches in the top-right corner. Its body and head turn toward the cursor (or the last touch point) and its legs shift slightly when idle.
- R6.6 **Enemy spider on Screen 5** (R10).
- R6.7 Reduced motion: spiders stand still in place (no crawling, no turning). Counts still show.

### R7 Skeletons emerging from the hole
- R7.1 Screen 4 has a dark hole in the ground at the bottom of the screen.
- R7.2 When Screen 4 opens from Screen 3, four skeletons rise out of the hole one after another (`Spawn_Ground`), walk to their places at the bottom centre (`Walking_A`), and stand looking up toward the window blocks (head and chest bones turned up).
- R7.3 When Screen 4 opens from Screen 5, skeletons that are still assigned appear standing on their blocks, and unassigned skeletons appear at the bottom centre without the emerge animation.
- R7.4 The four skeletons are copies of one decoded `Skeleton_Warrior.glb`. They share geometry, materials, texture, and clips. Each has its own pose and animation mixer. They are named Skeleton 1 to Skeleton 4 for screen readers and keyboard use.
- R7.5 Reduced motion: the skeletons appear directly at their places with no rise and no walk.

### R8 Assigning skeletons to blocks
- R8.1 Drag: the user grabs a skeleton (mouse or touch, pointer events with pointer capture) and drops it on a block. The skeleton follows the pointer while dragged. Dropping outside a block sends it back to the bottom centre.
- R8.2 Tap or click: the user taps a skeleton (it is marked as picked), then taps a block.
- R8.3 Keyboard: every skeleton and every block is a focusable control. Enter or Space on a skeleton picks it; Enter or Space on a block places it; Escape cancels the pick.
- R8.4 After placement the skeleton walks or jumps to the block and stands on its sill. A block can hold one to four skeletons. A skeleton is on one block at a time.
- R8.5 A skeleton can be sent back to the bottom centre by dragging it off the block or with "Send back" in its small menu. While a crew run is active, sending back a skeleton from an area the run covers is refused with the plain reason "Stop the run first".
- R8.6 Assignments are saved with the session and restored after a refresh and when returning from Screen 3 or Screen 5.
- R8.7 Each assignment, refusal, and send-back is announced in a polite live region.

### R9 Automation only on assigned blocks (needs exception E1)
- R9.1 Placing the first skeleton when no run is active starts the crew run for the areas that have skeletons, in Review mode, using the user's current consent tick (AI items without consent are skipped with the existing plain reason).
- R9.2 The run's queue contains only findings of the assigned areas (for Security, the R5.5 set). A block without a skeleton never has items in the run.
- R9.3 Placing a skeleton on another block while a run is active does not change the running queue. That block lights up, shows "Waiting for the current run", and its area is included in the next run. When the current run **finishes** by itself, a new run starts for the waiting areas. After a stop of any kind, no new run starts by itself.
- R9.4 Everything else about the run is unchanged: Review and Autopilot, the Autopilot confirmation, approve / reject, the quota pause and Continue, the per-error retry cap, Undo run, the narration, and the AI adapter in mock or live mode.

### R10 Screen 5 and the skeleton-versus-spider fight
- R10.1 Screen 5 fills the window and never scrolls. Its background is the Screen 3 dark blackish-grey gradient. It has no lava bar and no Studio toolbar. It has the area title, Return to Studio (R1.2), Back to Skeleton Crew (through Loading A), the Preview button (R4.3), and the Stop / Complete button (R11).
- R10.2 The existing Screen 5 content stays reachable in one side panel that scrolls inside itself: counts, the findings table, finding details with Learn more, the narration, the approve / reject card, Changes made, and Request trace (APIs & Data).
- R10.3 One 3D view shows the skeleton(s) assigned to this area facing one enemy spider, with up to 8 tiny spiders around it (R6.4 count for this area).
- R10.4 While the run is working on an item of this area, the skeleton(s) fight the spider: attacks (`Throw`, `Interact`), hits taken (`Hit_A`, `Hit_B`), and the spider lunging, rearing up, and striking with its front legs. Two to four skeletons stand around the spider and fight it together.
- R10.5 While the run waits for approval, is paused, or works on another area, the fighters face each other in idle poses. When no run is active, they idle.
- R10.6 When an item of this area is kept (fixed), the spider recoils, and one tiny spider (if any) plays dead and disappears.
- R10.7 Victory starts when the user picks Complete (R11.4) or when the run has no items left for this area. All spiders on Screen 5 play dead (turn on their backs, legs curl) and then disappear. The skeletons pause in a short win pose. Then the app goes through Loading A to Screen 4, which plays R12.

### R11 Stop / Complete button and menu
- R11.1 A translucent round icon button sits in the top-right corner of Screen 4 and Screen 5. Clicking it opens a small menu with three choices, in this order: "Stop and Save Automation", "Normal Stop", "Complete".
- R11.2 **Stop and Save Automation** (needs exception E2): stops the run now, keeps every applied change, and keeps the run bookmark, so "Resume run" later offers the remaining items of the assigned areas.
- R11.3 **Normal Stop**: the existing Stop. Stops now, keeps every applied change, clears the bookmark.
- R11.4 **Complete**: stops the run like Normal Stop, keeps every applied change, marks the area as complete (on Screen 5 that area; on Screen 4 every lit block), and starts the victory (R10.7 on Screen 5, R12 on Screen 4).
- R11.5 Complete never claims fixes that did not happen. When findings remain in a completed area, its block shows "N left" as text after the victory.
- R11.6 When no run is active, the two stop choices are disabled with the hint "No run is active", and Complete is still allowed for lit blocks.
- R11.7 The menu closes on Escape and on a click outside it. It is keyboard reachable and returns focus to the button when closed.

### R12 Victory on Screen 4
- R12.1 For each completed block, its skeleton(s) stand on top of the window block, then jump down to the ground at the bottom of the screen (`Jump_Start`, `Jump_Idle`, `Jump_Land`).
- R12.2 The tiny spiders on that block play dead and are removed from the scene.
- R12.3 The block returns to dim with a small check mark, the word "Complete", and "N left" when findings remain (R11.5). Its skeletons are unassigned and stand at the bottom centre.
- R12.4 The completed block's tiny spiders stay away until the next scan result or until a skeleton is placed on that block again.
- R12.5 Reduced motion: the skeletons appear on the ground and the spiders are removed without animation.

### R13 Failure and fallback behaviour
- R13.1 No WebGL, a lost GPU context that cannot be recovered, or a skeleton model that fails: Screen 4 still works. The blocks, counts, strands, and the Stop / Complete menu work, and the skeletons become four focusable buttons with an inline SVG skull icon that can be assigned by click, tap, or keyboard. No spiders are shown; the counts stay visible.
- R13.2 The spider model fails: the built-in procedural spider is used (R6.2). If that also fails, no spiders are shown and the counts stay visible.
- R13.3 A lost GPU context is replaced on the next frame through the shared renderer. The scene rebuilds from the data already in memory.
- R13.4 Every failure writes a plain reason to the app log. No error is swallowed silently, and no unhandled error or console error appears in a normal run.

### R14 Memory and speed budget (4 GB RAM laptop)
- R14.1 One WebGL canvas per screen, borrowed from the shared renderer. Pixel ratio at most 1.5. At most 30 frames a second.
- R14.2 The 3D loop stops while the tab is hidden and while the Preview pop-up is open (R4.4).
- R14.3 Screen 4: at most 32 tiny spiders plus 1 watcher spider plus 4 skeletons. Screen 5: at most 4 skeletons plus 1 enemy spider plus 8 tiny spiders.
- R14.4 Per frame: at most 80 draw calls and 200,000 triangles on Screen 4 or Screen 5. A built-in spider has at most 3,000 triangles (the tiny version at most 800).
- R14.5 `Spider.glb` is used only when it is at most 2 MB and at most 15,000 triangles.
- R14.6 No new runtime dependency. Every 3D module is a lazy chunk, so three.js stays out of the main bundle.
- R14.7 Leaving Screen 4 or Screen 5 disposes every geometry, material, texture, mixer, timer, listener, and animation frame it created and releases the renderer lease. After leaving, `renderer.info.memory.geometries` and `renderer.info.memory.textures` are back to the values they had before the screen opened.
- R14.8 All limits live in one config file (`src/config/screen4Limits.ts`).

### R15 Accessibility
- R15.1 Every button, block, and skeleton control has an accessible name and a visible focus outline. Icon contrast is at least 3:1 and text contrast at least 4.5:1 on the dark background.
- R15.2 The 3D canvases are decorative (`aria-hidden`) and never take pointer events. Pointer and keyboard input go to DOM controls placed over the skeletons and blocks.
- R15.3 Run status changes, victory, and refusals are announced in a polite live region.
- R15.4 `prefers-reduced-motion` is honoured everywhere (R2.8, R6.7, R7.5, R12.5).

### R16 What must not change
- No change to `api/*`, the AI adapter, `src/types/contracts.ts`, the scan engine and its findings, the Skillbook, or the session record format beyond adding the skeleton assignments.
- No change to the crew run loop beyond exceptions E1 and E2.
- Screen 1, Screen 2, and Screen 3 look and behave as they do now, apart from Screen 3's Skeleton Crew button opening Loading A.
- No new network call. No emoji.

## 6. Out of scope
- The Screen 5 toolbar (decided later).
- Running more than one crew run at the same time.
- New scan checks, new findings, or changes to how bugs are found.
- Sound.

## 7. Verification plan (detail in design and tasks)
- Automated (`npx vitest run ...`, `npm run typecheck`, `npm run build`):
  - screen state moves through Loading A and Loading B, and moves that are not allowed return the same object;
  - loading progress: never moves backward, full only when all parts are finished, a timed-out part is skipped with a reason;
  - spider count mapping (R6.4) and the caps;
  - Security file matching (R5.5);
  - assignment store: drag, tap, keyboard, send-back refusal while running, saved and restored with the session;
  - area-limited queue (E1) and stop-and-save keeps the bookmark (E2), with the existing crew run tests still passing;
  - the Stop / Complete menu actions and their disabled states;
  - disposal: a fake renderer's geometry and texture counts return to the start values after leaving the screen;
  - Preview opens only on click and unmounts on close;
  - no page scroll, no Studio bars on Screens 4 and 5, Escape behaviour.
- Manual, marked **Unverified** until the user runs them in a browser: the look of the spiders, skeletons, windows, and strands; 30 fps on the user's 4 GB laptop; the tab's memory in the Chrome task manager staying flat across several Screen 3 -> 4 -> 5 -> 4 -> 3 loops; zero console errors.

## 8. Open questions for the user
- **Q1** Do you approve exceptions E1 (area-limited run) and E2 (stop and save keeps the bookmark) to the Phase 4 "no loop changes" rule?
- **Q2** With Preview closed, the crew run cannot measure the page or use recipes (R4.6). Is skipping those steps with a note acceptable, or should the run open the Sandbox hidden only while it measures (more memory during those seconds)?
- **Q3** Placing the first skeleton starts the run at once (R9.1). Do you prefer that, or a separate Start action after placing skeletons?
- **Q4** Should Loading A and Loading B keep Screen 2's 5 s minimum stand before the leap, or leap as soon as loading is done (R2.7)?
- **Q5** One background image for both loading screens, or two? And its file name in `public/asset/screen4/`.
- **Q6** After Complete, the block shows "N left" when findings remain (R11.5), but its spiders are cleared (R12.4). Is that the behaviour you want, or should the spiders come back for the remaining bugs?

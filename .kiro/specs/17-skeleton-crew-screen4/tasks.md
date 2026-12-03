# Tasks: 17 skeleton-crew-screen4 (Phase 4)

These tasks build `design.md` to meet `requirements.md`; both files are in this folder. Every task uses `plan_id: P4-S4` and the F17 nodes in `traceability/PLAN.md`. Active product phase: **Phase 4**.
Status: **draft for approval** (Spec Step 3 of 3, 2026-12-02). Task ids are **W1 to W15**, so they cannot be confused with earlier specs (V1 to V14 belong to spec 16).

## How each task runs
1. **Wait for your explicit "Go" naming the task**, or a group, for example "Go W1 to W3". A "Go" covers only the tasks it names. No code is written before the first "Go".
2. Edit only the files in the task's scope. Tag every new or changed source file with `// @node: F17.x`.
3. Run the task's verify command after the last edit. Report the real exit code and the test counts.
4. Re-read each edited file and check the diff against the scope. Report the evidence and anything **Unverified**. Return to `[MODE: DISCUSSION]` and wait.

Rules for every task:
- After two verify failures in a row on the same error, stop editing. Hand a read-only diagnosis to `bug-auditor` and wait for your approval.
- Add no new runtime dependency and no new network call. Put no key in the browser. Use no emoji and no icon font; every icon and drawing is inline SVG, and every spider is 3D.
- Do not touch `api/*`, the AI adapter, `src/types/contracts.ts`, the scan engine's checks, or the Skillbook.
- `src/hooks/useCrewRun.ts` and `src/hooks/useHarness.ts` may change **only in W10**, and only after you write "E1 and E2 approved".
- A test that checks behaviour this spec removes (the Stop bar on Screens 4 and 5, the old wireframe Screen 4 text) is edited only in the task that removes that behaviour. The report lists each edited test and the reason.
- Every new lazy part has a loading state and an error boundary (`LazyPart`).
- Every timer, listener, `ResizeObserver`, rAF, mixer, geometry, material, texture, and renderer lease that a task creates is freed in that same task.
- The traceability scripts (`scripts/traceability/*`) do not exist in this repository. Approval and evidence are recorded in this chat and in each task report, as was done for spec 16.

## Branch and commits
- The spec goes on `spec/17-skeleton-crew-screen4`: one commit per Spec Step, then one pull request.
- Code goes on `feat/phase4-screen4-*` branches made from `main`. Each task gets one commit and each sub-phase gets one pull request. Nothing is committed directly to `main`.

## Assets
- These already exist: `public/asset/screen3/Skeleton_Warrior.glb`, `public/assets/screen1/Rig_Medium_General.glb`, and `public/assets/screen2/Rig_Medium_MovementBasic.glb`.
- You will supply `public/asset/screen4/loading-bg.webp` (Q5 working name). It is optional until W2's manual check; a dark gradient shows until then.
- `public/asset/screen4/Spider.glb` is optional. Without it, the built-in 3D spider is used.

## Working answers used here
The tasks use the working answers to Q1 to Q6 in `design.md` section 0. If you change an answer, the affected tasks are updated before they start.

## Task index
| # | Node | Sub-phase | Goal | Depends on |
|---|---|---|---|---|
| W1 | F17.1 | 4-W1 | Screen flow with loading states, session save and restore through loading, no Stop bar on Screens 4 and 5 | none |
| W2 | F17.2 | 4-W1 | Shared street stage, task parts in the preloader, Loading A and B with real progress and the leap | W1 |
| W3 | F17.3 | 4-W2 | Screen 4 shell: full screen, Return and Escape, ground and hole, Crew pop-up, approval pop-up, Stop / Complete menu (UI only) | W1 |
| W4 | F17.4 | 4-W2 | Window blocks, bug counts, Security file matching | W3 |
| W5 | F17.5 | 4-W2 | Preview card, Preview pop-up (Screen 4), web strands | W3, W4 |
| W6 | F17.6 | 4-W2 | Assignment store, saving, Reset, the 2D fallback tray (drag, tap, keyboard) | W4 |
| W7 | F17.7 | 4-W3 | Crew kit: skeleton copies, clips, procedural 3D spider (two levels of detail, instanced), optional `Spider.glb`, dispose | W2 |
| W8 | F17.8 | 4-W3 | Spider motion: leg IK and gait, crawl, watch, play dead (pure) | W7 |
| W9 | F17.9 | 4-W3 | Screen 4 3D scene: emerge from the hole, walk, look up, drag in 3D, sill placement, tiny spiders, watcher, pauses, context loss | W6, W7, W8 |
| W10 | F17.10 | 4-W4 | **(Blocked until "E1 and E2 approved")** `areas` start option, stop and save, `useAreaCrew`, Stop / Complete actions | W6, W3 |
| W11 | F17.11 | 4-W4 | Screen 5 shell: layout, side panel with the existing content, Preview, Stop menu, Back through Loading A | W1, W3, W5 |
| W12 | F17.12 | 4-W5 | Screen 5 fight scene, fight director, victory on Screen 5 | W9, W10, W11 |
| W13 | F17.13 | 4-W5 | Victory on Screen 4: stand on the window, jump down, clear the spiders, Complete and "N left" | W9, W10, W12 |
| W14 | F17.14 | 4-W5 | Narrow screens, reduced motion, accessibility pass, budget config checks | W13 |
| W15 | F17 gate | 4-W5 | Full verify, bundle check, manual checklist, as-built notes; old Screen 4 and 5 files removed only with your permission | W1 to W14 |

---

## W1 (F17.1) Screen flow with loading states
- **Scope:** `src/store/shellView.ts`, `src/hooks/useShell.ts`, `src/store/sessionRecord.ts` (`buildSessionRecord` writes the loading target), `src/hooks/useSessionRestore.ts` (lines 87 to 88 use `restoreTo`), `src/components/StudioLayout.tsx` (routing for `loading`; no `HarnessBar` on `skeleton`, `domain`, or `loading`; `useScreenLock` exported). For now `loading` shows a plain placeholder that calls `loadingDone` on the next frame; W2 replaces it.
- **Steps:**
  1. Add the `ShellView` union and the moves from design 2.1, with `loadingDone`, `loadingBack`, `consumeVictory`, and `restoreTo`. Every move that is not allowed returns the same object.
  2. Session: save the target of a `loading` view and restore through `restoreTo`. The schema does not change.
  3. `StudioRoot`: stop drawing the Stop bar on Screens 4 and 5 and on the loading screens (the Stop menu in W3 replaces it). Edit `harnessUi`, `crewRunUi`, `phase2Rapid`, `screens`, and `sessionPersistence` tests only where they expect the Stop bar or a direct jump to Screen 4 or 5, and list each one.
- **Tests:** `tests/shellView.test.ts` (extended), `tests/sessionBuild.test.ts`, `tests/sessionRestore.test.ts`, `tests/screens.test.tsx`, and the edited tests above.
- **Verify:** `npx vitest run tests/shellView.test.ts tests/sessionBuild.test.ts tests/sessionRestore.test.ts tests/sessionPersistence.test.ts tests/screens.test.tsx tests/harnessUi.test.tsx tests/crewRunUi.test.tsx tests/phase2Rapid.test.ts && npm run typecheck`

## W2 (F17.2) Loading A and B
- **Scope:** `src/components/screen2/useStreetStage.ts` (new), `src/components/screen2/LoadingStreet.tsx` (uses the hook), `src/components/screen2/streetLayout.ts` (optional picture size), `src/three/scenePrep.ts` (`task` parts), `src/three/crewPrep.ts` (new: the part lists, the kit slot, `takeCrewKit`, `releaseCrewKit`; parts 3 to 9 are stubs that W4, W5, and W7 fill in), `src/components/loading/TransitionLoading.tsx` (new), `src/config/screen4Limits.ts` (new, with `SCREEN4_ASSETS.loadingBg`), `src/styles/screen4.css` (new, `.ld-*` only), `src/main.tsx` (CSS import), `src/components/StudioLayout.tsx` (draws `TransitionLoading`).
- **Steps:**
  1. **First, before moving any code,** add `tests/screen2Stage.test.tsx`. It pins Screen 2's current behaviour with a mocked warrior: the 5 s minimum stand, the fade timings, the leap only after the work is done, and the reduced-motion fade. Run it on the unchanged code and report that it passes.
  2. Move the loop into `useStreetStage` without changing its behaviour. The pinning test must still pass.
  3. Add `task` parts to `prepareScreen`.
  4. Build `TransitionLoading`: the progress bar that never goes back, the `#` pop-up with the part list and Back, the order release, then wait one frame, then prepare, the leap with `minStandMs: 0`, the gradient fallback, and `loadingDone` after the fade.
- **Tests:** `tests/screen2Stage.test.tsx`, `tests/scenePrepTasks.test.ts`, `tests/transitionLoading.test.tsx`, `tests/groundSkeleton.test.tsx` (existing, still passes).
- **Verify:** `npx vitest run tests/screen2Stage.test.tsx tests/scenePrepTasks.test.ts tests/transitionLoading.test.tsx tests/groundSkeleton.test.tsx && npm run typecheck && npm run build`
- **Unverified until you check in a browser:** Screen 2 looks and moves as before; Loading A shows the street layout with your picture and ends with the leap.

## W3 (F17.3) Screen 4 shell
- **Scope:** `src/components/screen4/{Screen4,ReturnButton,StopMenu,CrewPopup,ApprovalPopup,Announcer}.tsx`, `src/components/screen4/{useEscapeToStudio,leave,screen4Ui}.ts`, `src/components/screen3/icons.tsx` (add `return`, `stopMenu`, `crew`), `src/styles/screen4.css`, `src/components/StudioLayout.tsx` (draws `Screen4` lazily), `src/components/SkeletonCrewScreen.tsx` (its live content moves into `CrewPopup`; the file stays as a thin wrapper for its existing tests).
- **Steps:**
  1. Build the full-screen root with the lock class and the layer order from design 5: the ground strip and the hole SVG, and empty slots for the card, the blocks, and the canvas.
  2. Add Return to Studio, which saves first, and the Escape rules from design 3.
  3. Build the Crew pop-up with the existing scan line, `CrewRunPanel`, narration, What was checked, the AI notice, and the consent tick (memory only).
  4. Add the approval pop-up, which opens by itself when `work.proposal` is set or `recipeWaiting` is set.
  5. Build the Stop / Complete menu UI with its disabled states. In this task, Normal Stop calls `harness.stop()`; Stop and Save and Complete are wired in W10.
- **Tests:** `tests/screen4Shell.test.tsx` (lock class, no toolbar or lava bar or Stop bar, Return saves and leaves, Escape rules including an open pop-up and a focused input, Crew pop-up content, approval pop-up opens by itself, menu order and disabled states), `tests/crewNoticeOnSkeleton.test.tsx` and `tests/crewUi.test.tsx` (edited only where they look for the old page layout, each edit listed).
- **Verify:** `npx vitest run tests/screen4Shell.test.tsx tests/crewNoticeOnSkeleton.test.tsx tests/crewUi.test.tsx tests/screen3Foundations.test.tsx && npm run typecheck`

## W4 (F17.4) Window blocks, counts, Security
- **Scope:** `src/engine/areaBugs.ts` (new, pure: `areaBugCounts`, `securityFindingIds`, `findingsInAreas`, `spiderCount`), `src/config/securityMatch.ts` (new), `src/components/screen4/WindowBlock.tsx`, `src/components/screen4/useBlockRects.ts`, `src/three/crewPrep.ts` (part 8 "Window data"), `src/components/screen4/Screen4.tsx`, `src/styles/screen4.css`.
- **Steps:**
  1. Write the pure counting functions and the Security match rules (design 7).
  2. Build the SVG window block in its dim and lit states, with the count line text.
  3. Add the rects store with one `ResizeObserver`.
  4. A dim block shows the hint; a lit block calls `openDomain` through `leave`.
- **Tests:** `tests/areaBugs.test.ts` (unique counts, the Security union with `.env`, `auth`, `login`, and the Configuration label, no double count in one block, `spiderCount` table 0, 1, 2, 4, 8, 16, 32, 64, 128, 1000), `tests/windowBlock.test.tsx` (titles, order, dim and lit, the name includes "active", count texts, a dim click does not navigate).
- **Verify:** `npx vitest run tests/areaBugs.test.ts tests/windowBlock.test.tsx && npm run typecheck`

## W5 (F17.5) Preview card, Preview pop-up, strands
- **Scope:** `src/components/screen4/{PreviewCard,PreviewPopup,WebStrands}.tsx`, `src/three/crewPrep.ts` (part 9 "Preview card"), `src/components/screen3/icons.tsx` (add `preview`, `web`), `src/components/screen4/Screen4.tsx`, `src/styles/screen4.css`.
- **Inspect first:** the exact `buildStaticPreview` input that `SandboxPanel` uses.
- **Steps:**
  1. Build the card page once during loading, using the 300,000-character limit, an `iframe sandbox=""` with `srcdoc`, scaled down, and the fallback card.
  2. The Preview button mounts `SandboxPanel` in a wide pop-up and unmounts it on close; it also sets `screen4Ui.previewOpen`.
  3. Draw the strands from the card to each block (sag, cross threads, dim and lit strokes), rebuilt from the rects store.
  4. Add the Crew pop-up line "Open Preview to let the crew measure the page" when no Sandbox is mounted.
- **Tests:** `tests/previewCard.test.tsx` (the iframe has an empty `sandbox` attribute and no scripts run; the fallback card is used when the page is too large or fails; Preview is not mounted at start; it mounts on click and unmounts on close, with the `previewHandle` hooks cleared; four strands, and a lit strand has the lit class).
- **Verify:** `npx vitest run tests/previewCard.test.tsx tests/sandboxStage.test.tsx && npm run typecheck`

## W6 (F17.6) Assignments, saving, fallback tray
- **Scope:** `src/store/crewAssign.ts`, `src/store/crewAssignStorage.ts`, `src/store/sessionRecord.ts` (new key in `clearAllSession` and `SAVED_PARTS`), `src/components/screen4/SkullTray.tsx`, `src/components/screen4/Screen4.tsx` (uses the tray while the 3D scene does not exist yet, then as its fallback), `src/components/screen4/Announcer.tsx` (phrase table).
- **Steps:**
  1. Write the pure store from design 10.1, with refusals that return the same state.
  2. Save and load `patchbay.crew4.v1` with a strict schema, a `repoKey` check, and the debounce.
  3. Build the tray: drag with pointer capture onto block rects, tap to pick and tap a block, keyboard pick, place, and Escape, and "Send back" in a small menu.
  4. Add the fixed live-region phrases.
- **Tests:** `tests/crewAssign.test.ts`, `tests/crewAssignStorage.test.ts` (bad data is ignored, another repository is ignored, Reset removes the key, Settings lists it), `tests/skullTray.test.tsx` (drag, tap, and keyboard paths; Escape cancels a pick; announcements), `tests/sessionRecord.test.ts`, `tests/sessionReset.test.ts`.
- **Verify:** `npx vitest run tests/crewAssign.test.ts tests/crewAssignStorage.test.ts tests/skullTray.test.tsx tests/sessionRecord.test.ts tests/sessionReset.test.ts && npm run typecheck`
- **Note:** a refusal that depends on the run's areas uses an injected `runAreas` here; W10 connects the real one.

## W7 (F17.7) Crew kit and the 3D spider
- **Scope:** `src/three/crewKit.ts`, `src/three/spiderKit.ts`, `src/three/crewPrep.ts` (parts 2 to 7, and the Screen 5 list), `src/config/screen4Limits.ts`.
- **Steps:**
  1. Load the skeleton source, then make four `SkeletonUtils.clone` copies that share geometry, materials, and texture.
  2. Read the clips from the two rigs and dispose the rigs' meshes at once. Screen 5 needs only the General rig.
  3. Build the procedural spider (design 8.1): `hi` and `lo` levels, instanced parts, shared glossy body and emissive eye materials, the hourglass `CanvasTexture`, and one `Points` object for the eye glow.
  4. Check for the optional `Spider.glb`, with the size and triangle limits and the draw-budget cap per block.
  5. Prepare the shaders with `compileAsync` on an off-screen scene.
  6. `dispose()` frees everything exactly once.
- **Tests:** `tests/spiderKit.test.ts` (triangles: `hi` at most 3,000 and `lo` at most 800; one material set shared by all instances; instance capacity 32 `lo` and 2 `hi`; at most 11 draw objects; `dispose` reaches every geometry, material, and texture, checked with prototype spies; GLB rules: 404 falls back quietly, too large falls back with a log line), `tests/crewKit.test.ts` (clones share geometry and material, the needed clip names are present or a reason is given, rig meshes are disposed, `releaseCrewKit` frees a kit nobody took, only one kit at a time).
- **Verify:** `npx vitest run tests/spiderKit.test.ts tests/crewKit.test.ts tests/scenePrepTasks.test.ts && npm run typecheck && npm run build`

## W8 (F17.8) Spider motion (pure)
- **Scope:** `src/three/spiderMotion.ts`.
- **Steps:**
  1. Write the analytic two-bone IK with the knee bending upward.
  2. Write the alternating two-group gait with step arcs.
  3. Write the crawl inside an inset rect, with turn-rate and speed limits.
  4. Write the watch turn with limits, the fight moves (lunge, rear up, strike, recoil), and play dead (roll, curl, shrink, removed).
  5. Allocate nothing per frame.
- **Tests:** `tests/spiderMotion.test.ts`:
  - IK reaches reachable targets within 0.5 px, and clamps unreachable ones;
  - the two groups never step at the same time;
  - a crawling spider stays inside its rect for 10,000 steps;
  - the watch angles stay within ±1.1 rad;
  - play dead ends with scale 0 and the `removed` flag;
  - the same seed gives the same path.
- **Verify:** `npx vitest run tests/spiderMotion.test.ts && npm run typecheck`

## W9 (F17.9) Screen 4 3D scene
- **Scope:** `src/three/crewScene.ts`, `src/three/crewSceneLayout.ts`, `src/three/skeletonDirector.ts`, `src/three/sharedRenderer.ts` (reset `localClippingEnabled`), `src/components/screen4/SkeletonHits.tsx`, `src/components/screen4/Screen4.tsx`.
- **Inspect first:** whether `Spawn_Ground` starts below the ground (its root track). If it does not, use the fallback in design 20.
- **Steps:**
  1. Map the screen to the z = 0 plane in pixels.
  2. Build the skeleton state machine from design 9.3: emerging one after another with the clipping plane, walking to the bottom slots, looking up, picked and dragging, the jump to the sill, sill slots for one to four skeletons, and send back.
  3. Move the DOM hit targets every frame. Drag, tap, and keyboard all go through the W6 actions.
  4. Place tiny spiders on each block (count and caps) and the watcher in the corner.
  5. Draw at most 30 frames a second; pause while the tab is hidden or Preview is open; handle context loss and a second failure by switching to the tray fallback.
  6. Dispose, and write the dev `scene_memory` log line.
- **Tests:** `tests/crewSceneLayout.test.ts` (pixel and world mapping both ways, sill slots, bottom slots), `tests/skeletonDirector.test.ts` (emerge order and gaps, returning from Screen 5 starts on the sills, reduced motion ends each move at once, send back is refused while the run covers the area), `tests/screen4Scene.test.tsx` (three.js mocked: one lease taken and released, hit buttons have names, dragging onto a block assigns it, the loop stops when the tab is hidden and when Preview is open, a lost context twice shows the tray, unmount frees every listener and the lease), `tests/groundSkeleton.test.tsx` (still passes after the renderer reset change).
- **Verify:** `npx vitest run tests/crewSceneLayout.test.ts tests/skeletonDirector.test.ts tests/screen4Scene.test.tsx tests/groundSkeleton.test.tsx && npm run typecheck && npm run build`
- **Unverified until you check in a browser:** the rise from the hole, the walk, the look-up, the realistic spiders crawling, the watcher turning, and 30 fps on your laptop.

## W10 (F17.10) Automation only on lit blocks (blocked until "E1 and E2 approved")
- **Scope:** `src/hooks/useCrewRun.ts` (E1: the `areas` option and one filter line in `drive()`, plus the empty-list refusal; E2: `stop({ keepBookmark })` and `finalize(keep)`), `src/hooks/useHarness.ts` (the `CrewBridge.stop` argument), `src/hooks/useAreaCrew.ts` (new), `src/App.tsx` (mounts it once), `src/components/screen4/{StopMenu,CrewPopup}.tsx` (wired actions; wrapped `CrewRunLive` start), `src/store/crewAssign.ts` (real `runAreas`).
- **Steps:**
  1. Make the E1 and E2 changes exactly as in design 11.1 and 11.2. No other line of the loop changes.
  2. Write `useAreaCrew`: start on the first placement, pending areas while a run is active, start the pending areas after `finished`, no automatic start after `stopped`, and announce the refusal reasons.
  3. Wire the menu: Stop and Save (then save), Normal Stop, and Complete.
- **Tests:**
  - `tests/crewAreas.test.ts`: only the named areas are queued; Security includes `.env` and `auth` files; `areas: []` is refused; a resumed run without `areas` keeps its saved ids; the Design item only comes with `frontend`.
  - `tests/crewStopSave.test.ts`: `keepBookmark` keeps `patchbay.run.v1` and Resume run offers the rest; a plain stop clears it.
  - `tests/areaCrew.test.ts`
  - `tests/stopMenu.test.tsx`
  - **every existing crew test:** `npx vitest run tests/crew` (all `crew*` files), plus `tests/runResume.test.ts` and `tests/harnessUi.test.tsx`.
- **Verify:** `npx vitest run tests/crewAreas.test.ts tests/crewStopSave.test.ts tests/areaCrew.test.ts tests/stopMenu.test.tsx tests/crew tests/runResume.test.ts tests/harnessUi.test.tsx && npm run typecheck`

## W11 (F17.11) Screen 5 shell
- **Scope:** `src/components/screen5/Screen5.tsx` (new), `src/components/DomainScreen.tsx` (its live content moves into the side panel; the file stays as a thin wrapper for its existing tests), `src/components/StudioLayout.tsx` (draws `Screen5` lazily), `src/styles/screen4.css` (`.s5-*`).
- **Steps:**
  1. Build the full-screen root with the Screen 3 gradient, no lava bar, and no toolbar.
  2. Add the top row: Return to Studio, Back to Skeleton Crew (through Loading A), the title, Preview, and the Stop menu.
  3. Add the arena host and a side panel that scrolls inside itself, holding the existing content.
  4. Show the approval pop-up, and the text "No skeleton is working here" when this area has no skeleton.
  5. Start the scan when Screen 5 opens.
- **Tests:** `tests/screen5Shell.test.tsx`, `tests/screen5Scan.test.ts` (existing, still passes), `tests/screens.test.tsx`.
- **Verify:** `npx vitest run tests/screen5Shell.test.tsx tests/screen5Scan.test.ts tests/screens.test.tsx && npm run typecheck`

## W12 (F17.12) Screen 5 fight and victory
- **Scope:** `src/three/fightDirector.ts` (new, pure), `src/three/crewScene.ts` (`fight` mode), `src/components/screen5/Screen5.tsx`.
- **Steps:**
  1. Write `fightState` from the crew run: `won`, `fighting`, `standoff`, `idle`.
  2. Build the director: attacks from one to four skeletons with offsets, the spider's answers, hit reactions, and a recoil plus one tiny spider dying when an item of this area is kept.
  3. Build the arena scene: floor disc, the enemy (`hi`), the arc of skeletons, and the ring of tiny spiders.
  4. Play the victory: every spider plays dead and goes away, the skeletons strike their win pose, then `complete` and `backToSkeleton([area])`.
- **Tests:** `tests/fightDirector.test.ts` (each state from fixture crew runs; one, two, and four fighters; a kept item causes one tiny death; the same seed gives the same moves), `tests/screen5Fight.test.tsx` (three.js mocked: the victory order, Complete on Screen 5 leads to Loading A with `victory: [area]`, the lease is released on unmount).
- **Verify:** `npx vitest run tests/fightDirector.test.ts tests/screen5Fight.test.tsx && npm run typecheck && npm run build`
- **Unverified until you check in a browser:** the fight looks right, with several skeletons fighting together and the spider playing dead.

## W13 (F17.13) Victory on Screen 4
- **Scope:** `src/three/skeletonDirector.ts` (`jumpDown`), `src/three/crewScene.ts`, `src/components/screen4/{Screen4,WindowBlock}.tsx`, `src/store/crewAssign.ts` (`completed`, `scanRef`).
- **Steps:**
  1. On arrival with `victory`, or after Complete on Screen 4, run the steps of design 13.2.
  2. Keep the spiders away until the next scan result or a new placement.
  3. Call `consumeVictory()` so the victory never plays twice.
  4. With reduced motion, the skeletons and spiders end in their final state at once.
- **Tests:** `tests/victory4.test.tsx` (the order of events, the block turns dim with "Complete" and "N left", the spiders stay away while `scanRef` matches and come back after a new scan result, no replay after a refresh, the reduced-motion path).
- **Verify:** `npx vitest run tests/victory4.test.tsx tests/skeletonDirector.test.ts && npm run typecheck`

## W14 (F17.14) Narrow screens, reduced motion, accessibility, budgets
- **Scope:** `src/styles/screen4.css`, `src/components/screen4/*`, `src/components/screen5/Screen5.tsx`, `src/config/screen4Limits.ts`.
- **Steps:**
  1. Lay out the screens below 768 px and check down to 320 px with no scroll.
  2. Check that every reduced-motion path is covered (design 17).
  3. Check focus outlines, names, and contrast values.
  4. Add a dev-only budget check that logs `scene_budget` when the draw calls or triangles from `renderer.info.render` go over the limits.
- **Tests:** `tests/screen4A11y.test.tsx` (names, focus order, live-region phrases, reduced-motion classes, no element wider than the screen at 320 px in a jsdom layout stub), `tests/screen4Limits.test.ts` (the limits are consistent: the caps sum to 32 or fewer and the draw estimate stays at 80 or fewer for both screens).
- **Verify:** `npx vitest run tests/screen4A11y.test.tsx tests/screen4Limits.test.ts && npm run typecheck`

## W15 (F17 gate)
- **Steps:**
  1. Run the full verify below.
  2. Compare the main chunk size before and after (it must grow by no more than 15 KB gzip; three.js stays in lazy chunks).
  3. Write the "F17 as built" notes in `traceability/PLAN.md`: evidence, any deviations, and known limits.
  4. Ask you before removing the thin `SkeletonCrewScreen.tsx` and `DomainScreen.tsx` wrappers.
- **Verify:** `npm test && npm run typecheck && npm run build`
- **Manual checklist (Unverified until you run it and report back):**
  - [ ] Screen 3 -> Loading A -> Screen 4: the bar fills with real parts, and the warrior leaps at the camera.
  - [ ] Four skeletons rise from the hole one after another, walk to the bottom centre, and look up.
  - [ ] Realistic 3D spiders crawl on each block, more spiders where there are more bugs; the watcher turns toward the cursor.
  - [ ] Drag, tap, and keyboard all assign a skeleton. The block lights up with an outer glow and a warm yellow inside, and only that area's run starts.
  - [ ] A lit block -> Loading B -> Screen 5: the skeletons fight the spider while the run works on that area.
  - [ ] Complete: the spiders play dead, then Loading A -> Screen 4, where the skeletons stand on the window, jump down, and the tiny spiders are cleared.
  - [ ] Stop and Save, then a refresh: Resume run offers the remaining items.
  - [ ] Preview opens only on click. The 3D animation pauses while Preview is open.
  - [ ] Chrome task manager: the tab's memory stays flat over five loops of Screen 3 -> 4 -> 5 -> 4 -> 3. The `scene_memory` lines match.
  - [ ] Zero console errors. 30 fps on your 4 GB laptop.
  - [ ] Screens 1, 2, and 3 look and behave as before.

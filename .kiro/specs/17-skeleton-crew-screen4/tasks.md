# Tasks: 17 skeleton-crew-screen4 (Phase 4)

These tasks build `design.md` to meet `requirements.md`; both are in this folder. Every task uses `plan_id: P4-S4` and the F17 nodes in `traceability/PLAN.md`. Active product phase: **Phase 4**.
Status: **W1 to W5 built (PR #19). W6 to W9 approved ("Go W6 to W9", 2026-12-03).** E1 and E2 are approved. Every other task waits for its own "Go". Task ids are **W1 to W15**.

## How each task runs
1. **Wait for your explicit "Go" naming the task**, or a group such as "Go W3 to W5". A "Go" covers only the tasks it names.
2. Edit only the files in the task's scope. Tag every new or changed source file with `// @node: F17.x`.
3. Run the task's verify command after the last edit, and report the real exit code and test counts.
4. Re-read each edited file and check the diff against the scope. Report the evidence and anything **Unverified**. Return to `[MODE: DISCUSSION]` and wait.

Rules for every task:
- After two verify failures in a row on the same error, stop editing. Hand a read-only diagnosis to `bug-auditor` and wait for your approval.
- No new runtime dependency and no new dev dependency. No new network call. No key in the browser. No emoji and no icon font: every icon and web strand is inline SVG, and every spider is the 3D FBX model.
- Do not touch `api/*`, the AI adapter, `src/types/contracts.ts`, the scan engine's checks, or the Skillbook.
- `src/hooks/useCrewRun.ts` and `src/hooks/useHarness.ts` change **only in W10** (E1 and E2, approved).
- Tests run in Node with `renderToStaticMarkup`, pure functions, and fake clocks (the repository has no DOM test library, and none is added).
- A test that checks behaviour this spec removes is edited only in the task that removes it. The report lists each edited test and the reason.
- Every new lazy part has a loading state and an error boundary (`LazyPart`).
- Every timer, listener, `ResizeObserver`, rAF, mixer, geometry, material, texture, render target, and renderer lease a task creates is freed in that same task.
- **Visual tasks** (W2, W3 to W5, W9, W12, W13) take Playwright screenshots in headless Chromium, compare them with the assets, and tune the look until it is clean. The screenshots are attached to the task report.
- The traceability scripts (`scripts/traceability/*`) do not exist in this repository. Approval and evidence are recorded in this chat and in each task report.

## Branch and commits
- The spec revision and 4-W1 (W1, W2) go on `feat/phase4-screen4-loading` (made from `main`): one commit for the spec revision, one per task, and one pull request.
- Later sub-phases use `feat/phase4-screen4-*` branches. Nothing is committed directly to `main`.

## Assets (supplied in `public/asset/screen4/`)
`screen4-bg.webp`, `window-frame.png`, `portal.glb`, `AggressiveAnimal_Spider.fbx`, `spider_fur.png`. Facts are in requirements 2.1. Q5, Q7, and Q8 are closed (Q8: Stop on one window stops only that window; the others keep working).

## Task index
| # | Node | Sub-phase | Goal | Depends on |
|---|---|---|---|---|
| W1 | F17.1 | 4-W1 | Screen flow through a loading state; session saves the target; restore through loading (app only) | none |
| W2 | F17.2 | 4-W1 | Pinned Screen 2 finish rule, shared street stage, Loading A and B with real part progress and the leap | W1 |
| W3 | F17.3 | 4-W2 | Minimal Screen 4 shell on `screen4-bg.webp`: background map, Return ring and Escape, no Stop bar; run controls moved to Screen 5; `task` parts; lazy Screen 4 code part; Loading A walks in from the left | W2 |
| W4 | F17.4 | 4-W2 | Staggered `window-frame.png` windows with hover lift and per-window Stop and Complete; bug counts; Security matching; window data part | W3 |
| W5 | F17.5 | 4-W2 | Static preview card in the painted box (no network, no Preview button), silk strands; preview card part | W3, W4 |
| W6 | F17.6 | 4-W2 | Assignment store, saving, Reset, the skull tray fallback | W4 |
| W7 | F17.7 | 4-W3 | Kits: portal (merge, materials, vortex spiral), skeleton copies and clips, FBX spider and fur, flame field, bloom controller with shaders prepared; Loading A and B parts | W2, W3 |
| W8 | F17.8 | 4-W3 | Pure motion and timing: emergence timeline, bloom timeline, look-around schedule, sill crawl | W7 |
| W9 | F17.9 | 4-W3 | Screen 4 3D scene: portal, timed bloom, emergence, look-around, drag in 3D, sills, burning spiders, still watcher, pauses, context loss | W6, W7, W8 |
| W10 | F17.10 | 4-W4 | `areas` start option (E1), stop and save (E2), `useAreaCrew`, per-window Stop and Complete on Screen 4 | W6, W4 |
| W11 | F17.11 | 4-W4 | Screen 5 shell: every run control in the side panel, Preview pop-up, Stop / Complete menu, lazy code part, Back through Loading A | W1, W3 |
| W12 | F17.12 | 4-W5 | Screen 5 fight with the FBX spider, fight director, victory on Screen 5 | W9, W10, W11 |
| W13 | F17.13 | 4-W5 | Victory on Screen 4 for one window: step out onto the sill, stand, jump down; that sill's burning spiders die | W9, W10, W12 |
| W14 | F17.14 | 4-W5 | Narrow screens, reduced motion, accessibility, budget checks | W13 |
| W15 | F17 gate | 4-W5 | Full verify, bundle check, manual checklist, as-built notes | W1 to W14 |

---

## W1 (F17.1) Screen flow through a loading state
- **Scope:**
  - `src/store/shellView.ts`: the `loading` view, `viaLoading`, `loadingDone`, `loadingBack`, `savedScreenOf`, and the guards that make the existing moves return the same object for `loading`;
  - `src/hooks/useShell.ts`: `shellActions` go through loading, plus `loadingDone`, `loadingBack`, and `loadRestored`;
  - `src/store/sessionRecord.ts`: save `savedScreenOf(view)`;
  - `src/hooks/useSessionRestore.ts`: the optional `screenRestored` dep and `savedScreenOf` in `finish`; the app instance passes `shellActions.loadRestored`;
  - `src/components/StudioLayout.tsx`: a minimal placeholder for `loading` that calls `loadingDone` on the next frame (W2 replaces it).
- **Not in W1:** removing the Stop bar on Screens 4 and 5 moves to W3, so a Stop control is never missing.
- **Tests:** `tests/shellLoading.test.ts` (new): moves through loading, Back, not-allowed moves, the saved target, and the restore hook. The existing `tests/shellView.test.ts`, session, and refresh tests stay unchanged and must pass.
- **Verify:** `npx vitest run tests/shellLoading.test.ts tests/shellView.test.ts tests/sessionBuild.test.ts tests/sessionRestore.test.ts tests/sessionApply.test.ts tests/sessionPersistence.test.ts tests/refreshMatrix.test.ts tests/screen5Scan.test.ts tests/screens.test.tsx tests/harnessUi.test.tsx && npm run typecheck`

## W2 (F17.2) Loading A and B
- **Scope:**
  - `src/components/screen2/streetTimeline.ts` (new, pure) and `src/components/screen2/useStreetStage.ts` (new);
  - `src/components/screen2/LoadingStreet.tsx` (uses both, same markup);
  - `src/components/loading/{TransitionLoading.tsx,loadingProgress.ts}` (new);
  - `src/components/LoadingScene.tsx` (export `PART_TEXT`);
  - `src/three/scenePrep.ts` (Screen 4 picture parts);
  - `src/config/screen4Limits.ts` (new, `SCREEN4_ASSETS`);
  - `src/styles/screen4.css` (new, `.ld*` only) and `src/main.tsx` (import);
  - `src/components/StudioLayout.tsx` (draws `TransitionLoading`, the reveal, and `releasePictures(4)` on arrival).
- **Steps:**
  1. **First, before moving any code:** write `streetTimeline.ts` as an exact copy of `LoadingStreet`'s `stoodLongEnough` and `checkFinish` rules, and `tests/screen2Timeline.test.ts` with Screen 2's numbers. Run it and report.
  2. Move `LoadingStreet`'s effect into `useStreetStage` and use the pure rule. Run the same test again.
  3. Add the Screen 4 parts (`s4-bg`, `s4-window`) and `progressShare`.
  4. Build `TransitionLoading`: the gradient root, the bar, the pop-up with the part list and Back, releasing the other screens first, waiting one frame, preparing, the leap with `minStandMs: 0`, and `loadingDone` after the fade.
- **Tests:** `tests/screen2Timeline.test.ts`, `tests/transitionLoading.test.tsx` (static markup, progress share, part lists, source checks), and `tests/groundSkeleton.test.tsx` (existing, still passes: its Screen 3 parts are unchanged).
- **Verify:** `npx vitest run tests/screen2Timeline.test.ts tests/transitionLoading.test.tsx tests/groundSkeleton.test.tsx tests/shellLoading.test.ts && npm run typecheck && npm run build`
- **Screenshots:** Screen 2 (unchanged), Loading A (walk, bar, pop-up), the fade to Screen 4, and Loading B. Console errors are checked.

## W3 (F17.3) Minimal Screen 4 shell, run controls moved to Screen 5, Loading A from the left
- **Scope:**
  - `src/components/screen4/{Screen4,ReturnButton}.tsx` and `src/components/screen4/{bgMap,leave,useEscapeToStudio,screen4Ui}.ts`;
  - `src/components/CrewControls.tsx` (new), `src/components/SkeletonCrewScreen.tsx` (uses it), `src/components/DomainScreen.tsx` (renders it; stale line text);
  - `src/components/StudioLayout.tsx` (lazy Screen 4, no Stop bar on Screen 4, the A14 notice beside it, `crew` passed to Screen 5, `useScreenLock` exported);
  - `src/three/scenePrep.ts` (`task` parts and the "Screen 4 code" part);
  - `src/config/screen4Limits.ts` (`SCREEN4_FRAMES`), `src/styles/screen4.css`, `src/components/screen3/icons.tsx` (`return`);
  - `src/components/screen2/{warriorScene,useStreetStage}.ts` and `src/components/loading/TransitionLoading.tsx` (`enterFrom: 'left'` for Loading A).
- **Steps:**
  1. Build the background map, `useBgMap`, and the CSS variables. Draw the picture with the map.
  2. Put the hollow Return button in the painted ring, saving before it leaves. Add the Escape rules.
  3. Move the run controls that leave Screen 4 into `CrewControls` on the existing Screen 5 page in the same commit.
  4. Remove the Stop bar on Screen 4 (Screen 5 keeps it until W11). Draw the A14 notice on Screen 4 only while a request is held.
  5. Add `task` parts and the lazy Screen 4 code part.
  6. Loading A walks in from the left; Screen 2 and Loading B are unchanged.
  7. Edit the tests that looked for the run controls or the Stop bar on Screen 4 (`crewUi`, `crewRunUi`, `crewNoticeOnSkeleton`, `harnessUi`), listing each edit.
- **Tests:** `tests/screen4Shell.test.tsx`:
  - the map maths and frame positions, and Escape rules;
  - Screen 4 has only the allowed elements, and every R17 row is on Screen 5;
  - the lazy part, and walking in from the left.

  Also `tests/scenePrepTasks.test.ts`.
- **Verify:** `npx vitest run tests/screen4Shell.test.tsx tests/scenePrepTasks.test.ts tests/crewUi.test.tsx tests/crewRunUi.test.tsx tests/crewNoticeOnSkeleton.test.tsx tests/crewNarrationWrap.test.tsx tests/harnessUi.test.tsx tests/screens.test.tsx tests/screen5Scan.test.ts tests/screen2Timeline.test.ts tests/transitionLoading.test.tsx && npm run typecheck && npm run build`
- **Screenshots:** the Return button centred in the painted ring at 1376 x 768, 1920 x 1080, and 1280 x 720; Loading A walking in from the left; Screen 5 carrying the run controls.

## W4 (F17.4) Windows with hover lift and per-window Stop and Complete; counts; Security
- **Scope:** `src/engine/areaBugs.ts`, `src/config/securityMatch.ts`, `src/components/screen4/WindowBlock.tsx`, `src/config/screen4Limits.ts` (`SCREEN4_WINDOWS`), the "Window data" part, `Screen4.tsx`, and `screen4.css`.
- **Steps:**
  1. Write the pure counting, the Security matching, `windowLine`, and `sillOf`.
  2. Build the window group (title, frame button with the light and the picture, actions, count line), dim and lit.
  3. Add the hover and focus lift with the reveal of Stop and Complete; no movement with reduced motion; actions always shown with `hover: none`.
  4. Place the windows staggered and tune them on screenshots.
  5. Stop and Complete call `onStop(area)` and `onComplete(area)`. W10 connects them; lit windows need W6's assignments.
- **Tests:**
  - `tests/areaBugs.test.ts`;
  - `tests/windowBlock.test.tsx`: dim and lit markup, the actions only when lit, the names, the count lines, a dim click does not navigate, and the CSS rules for the lift, reduced motion, and `hover: none`.
- **Verify:** `npx vitest run tests/areaBugs.test.ts tests/windowBlock.test.tsx tests/screen4Shell.test.tsx && npm run typecheck && npm run build`
- **Screenshots:**
  - the live Screen 4 with all windows dim at three sizes;
  - a static-markup page with lit windows: at rest, hovered (lifted, controls shown), and focused;
  - the labels' contrast on the web.

## W5 (F17.5) Static preview card and silk strands
- **Scope:** `src/preview/previewCard.ts` (new), `src/components/screen4/{PreviewCard,WebStrands}.tsx`, the "Preview card" part, `Screen4.tsx`, and `screen4.css`.
- **Inspect first:** the `SandboxPanel` input to `buildStaticPreview` (read on 2026-12-03: `entryPath`, `effective` from `practiceContent`, `loaded`, `scripts`, `nonce`, `origin`, `previewStyles`, `media`, `mediaNote`).
- **Steps:**
  1. Build the card once in Loading A: the look-only page with the stricter no-network policy inserted, the 300,000-character limit, and the fallback.
  2. Draw it in `iframe sandbox=""` scaled into the painted box. Screen 4 has no Preview button.
  3. Draw the four strands from the box to the windows.
- **Tests:** `tests/previewCard.test.tsx`:
  - the policy is inserted after `<head>`, and the page is never fetched from the network;
  - the size limit and the fallback lines;
  - `sandbox=""` and no `SandboxPanel` in the Screen 4 markup;
  - the strand paths and the lit and dim classes.
- **Verify:** `npx vitest run tests/previewCard.test.tsx tests/screen4Shell.test.tsx tests/windowBlock.test.tsx && npm run typecheck && npm run build`
- **Screenshots:** the card inside the gold border for the static sample, and the fallback card for the React sample; the strands.

## W6 (F17.6) Assignments, saving, skull tray
- **Scope:** `src/store/{crewAssign,crewAssignStorage,sessionRecord}.ts`, `src/components/screen4/{SkullTray,Screen4,Announcer}.tsx`.
- **Tests:** `tests/crewAssign.test.ts`, `tests/crewAssignStorage.test.ts`, `tests/skullTray.test.tsx`, `tests/sessionRecord.test.ts`, and `tests/sessionReset.test.ts`.
- **Verify:** `npx vitest run tests/crewAssign.test.ts tests/crewAssignStorage.test.ts tests/skullTray.test.tsx tests/sessionRecord.test.ts tests/sessionReset.test.ts && npm run typecheck`

## W7 (F17.7) Kits and loading parts
- **Scope:** `src/three/{portalKit,crewKit,spiderKit,flameField,bloomControl,crewPrep}.ts`, `src/three/scenePrep.ts` (the Screen 4 and Screen 5 kit parts), and `src/config/screen4Limits.ts`.
- **Inspect first:**
  - the glTF association of the `COLOR_0` material clones;
  - the vortex UV range;
  - the texture file name inside the FBX.
- **Steps:**
  1. **Portal:** merge to 5 meshes; set materials 0, 2, and 3 (0.65) and 4 (Arcane Violet, 0.56); make the spiral map.
  2. **Skeletons:** four copies, the clips, and the rig meshes freed.
  3. **Spider:** FBX parse with the URL modifier, one material and texture, copies, and a still watcher pose.
  4. **Flames:** one instanced flame mesh with its flame texture made in code.
  5. **Bloom:** composer at 64 x 64 with the shaders compiled during loading.
  6. `dispose()` frees each kit once. Only one kit set exists at a time.
- **Tests:**
  - `tests/portalKit.test.ts`: 153 parts become 5 meshes, the triangle total is unchanged, the material values are exact, and dispose works;
  - `tests/spiderKit.test.ts`: the copies share geometry, material, and texture; the clip names are present; the watcher has no mixer; the URL modifier maps texture names to the fur;
  - `tests/crewKit.test.ts`;
  - `tests/flameField.test.ts`: one draw object, capacity 96, and the per-instance attributes vary.

  All of these run in Node: three.js geometry and FBX parsing need no WebGL, and fake textures stand in for images.
- **As built:** `src/three/textures.ts` (spiral and flame as pixel arrays) and `onReleaseScreen` in `scenePrep.ts`. Six Loading A parts: Portal, Skeleton model, Skeleton moves, Walk and jump moves, Spider and fur, 3D shaders (Screen 4 has 11 parts). The FBX's picture names go to a blank image, and the fur is loaded once on its own. The kit tests parse the shipped files in Node through `tests/helpers/crewAssets.ts`.
- **Verify:** `npx vitest run tests/portalKit.test.ts tests/spiderKit.test.ts tests/crewKit.test.ts tests/flameField.test.ts tests/bloomControl.test.ts tests/scenePrepTasks.test.ts && npm run typecheck && npm run build`

## W8 (F17.8) Motion and timing (pure)
- **Scope:** `src/three/{spiderMotion,skeletonDirector,bloomControl}.ts` (the pure parts).
- **Tests:**
  - `tests/emergeTimeline.test.ts`: the starts are 1000, 1800, 2600, and 3400 ms; bloom is off before 1000 ms, on from 1000 ms, and off after the fourth landing; it is never on for the return visit or with reduced motion;
  - `tests/lookAround.test.ts`: the order is left, right, up, centre; the gaps are 2.5 to 4 s; it is seeded and stops when picked;
  - `tests/spiderMotion.test.ts`: crawling stays on the sill for 10,000 steps, turns at the ends, has no allocation, and is seeded.
- **As built:** `stepDirector` takes the picked index, so picking stops the look-around and restarts its schedule afterwards.
- **Verify:** `npx vitest run tests/emergeTimeline.test.ts tests/lookAround.test.ts tests/spiderMotion.test.ts && npm run typecheck`

## W9 (F17.9) Screen 4 3D scene
- **Scope:** `src/three/{crewScene,crewSceneLayout}.ts`, `src/components/screen4/{SkeletonHits,Screen4}.tsx`.
- **Steps:**
  1. Place the portal under the preview box and tune its yaw and pitch on screenshots.
  2. Render directly, and use bloom only by the timeline.
  3. Run the emergence, the look-around, drag and tap and keyboard placement, the jump to the sill, and the sill spiders with flames.
  4. Place the still watcher in the corner.
  5. Draw at most 30 fps and pause while hidden or while Preview is open.
  6. Handle context loss and fall back to the skull tray.
  7. Dispose, and write the `scene_memory` log line.
- **Tests:** `tests/crewSceneLayout.test.ts` and `tests/screen4Scene.test.ts` (fake renderer and kits: one lease, bloom on and off calls at the right times, the watcher never updated, the pause rules, and dispose counts).
- **As built:**
  - also changed: `screen4Ui.ts` (`arrivedFrom`), `TransitionLoading.tsx` (sets it in `onDark`), and `screen4.css` (the 3D layer, Stop and Complete above it);
  - there is no Preview pop-up on Screen 4, so only the hidden tab pauses the loop;
  - a lost context goes to the skull tray at once;
  - after review: `crewLights.ts` (one light rig for compiling and drawing), `crewSceneEffect.ts` (kit ownership while Screen 4 starts and stops), `tapAction` in `SkeletonHits.tsx`; tests `tests/bloomControl.test.ts` and `tests/crewSceneEffect.test.ts`.
- **Verify:** `npx vitest run tests/crewSceneLayout.test.ts tests/screen4Scene.test.ts tests/crewSceneEffect.test.ts tests/emergeTimeline.test.ts && npm run typecheck && npm run build`
- **Screenshots:**
  - at 0.5 s: no bloom, the portal violet and glowing at 0.65;
  - at 1.5 s and 3.0 s: bloom on, skeletons coming out;
  - at 5 s: bloom off, the skeletons waiting and looking around;
  - burning spiders on lit sills, and the watcher in the corner.

## W10 (F17.10) Automation only on lit windows (E1 and E2, approved)
- **Scope:** `src/hooks/{useCrewRun,useHarness,useAreaCrew}.ts`, `src/App.tsx`, `src/components/screen4/{WindowBlock,Screen4}.tsx` (Stop and Complete wired), `src/store/crewAssign.ts`.
- **Steps:**
  1. Make the E1 and E2 changes (design 11.1, 11.2).
  2. Write `useAreaCrew` (design 11.3), and `stopWindow` and `completeWindow` (design 11.4, open question Q8).
- **Tests:** `tests/crewAreas.test.ts`, `tests/crewStopSave.test.ts`, `tests/areaCrew.test.ts` (including stopping one window of a multi-window run), and every existing `tests/crew*` file, plus `tests/runResume.test.ts` and `tests/harnessUi.test.tsx`.
- **As built (option (a) chosen, design 11.5):**
  - files: `src/store/areaCrew.ts` (memory-only window state); `windowsOfFindings` in `src/engine/areaBugs.ts`; the note key `skippedWindowStopped` in `src/store/crewRunState.ts`; and the stopped and complete looks in `WindowBlock.tsx` and `screen4.css`;
  - `crewAssign.ts` is unchanged: its last-skeleton refusal reads the run's live windows through `setRunAreasSource`.
- **Verify:** `npx vitest run tests/crewAreas.test.ts tests/crewStopSave.test.ts tests/areaCrew.test.ts tests/crew tests/runResume.test.ts tests/harnessUi.test.tsx && npm run typecheck`

## W11 (F17.11) Screen 5 shell with every run control
- **Scope:** `src/components/screen5/{Screen5,StopMenu,PreviewPopup,ApprovalPopup}.tsx`, `src/components/DomainScreen.tsx`, `src/components/CrewControls.tsx`, `src/components/StudioLayout.tsx` (lazy Screen 5, the Screen 5 code part, the Stop bar removed), `screen4.css` (`.s5-*`).
- **Tests:** `tests/screen5Shell.test.tsx` (every R10.2 control; Preview mounts only on click and unmounts on close; the menu order and disabled states), `tests/screen5Scan.test.ts`, `tests/screens.test.tsx`, and `tests/crewUi.test.tsx` (edited where it reads the old Screen 5 page).
- **As built (design 15.1):**
  - the `stopMenu` icon is in `screen3/icons.tsx`; `LiveScreen5` is exported from `DomainScreen.tsx` with `inlineApproval` and `narrationInControls`;
  - `CrewControls.tsx` is unchanged;
  - `tests/helpers/screen5Render.ts` renders the lazy screen directly, and the old Screen 5 tests (`crewUi`, `crewRunUi`, `crewNoticeOnSkeleton`, `harnessUi`, `screen4Shell`, `studioLayout`, `screen5Scan`, `transitionLoading`) were moved to the new screen.
- **Verify:** `npx vitest run tests/screen5Shell.test.tsx tests/screen5Scan.test.ts tests/screens.test.tsx tests/crewUi.test.tsx && npm run typecheck`

## W12 (F17.12) Screen 5 fight and victory
- **Scope:** `src/three/fightDirector.ts`, `src/three/crewScene.ts` (`fight` mode), `Screen5.tsx`, and the Screen 5 kit parts.
- **Tests:** `tests/fightDirector.test.ts` and `tests/screen5Fight.test.tsx`.
- **As built (design 15.2, 15.3, 13.1):**
  - the fight is its own scene, `src/three/fightScene.ts` (not a `fight` mode in `crewScene.ts`); `seeded` moved to `src/three/seeded.ts` (no three.js) so the pure director can use it;
  - `crewPrep.ts` keeps one kit slot per screen (`takeCrewKit(5)`, `releaseCrewKit(5)`; Screen 5 needs one rig and has no portal or bloom); Loading B gained `s5-skeleton`, `s5-moves`, `s5-spider`, `s5-shaders`;
  - `crewSceneEffect.ts` is generic over the scene's options and handle, counts mounts per slot, passes the handle back (`onHandle`), and never releases a slot after it took the kit (the slot may hold the next visit's kit);
  - `src/components/screen5/victoryFlow.ts` holds the victory: one start (menu, scene, or the area cleared while watched), then complete-if-needed and back once; 6 s safety timer; a Stop is never a win;
  - `makeFloorTexture` in `textures.ts`; `.s5-arena:has(.s5-3d canvas)::after` hides the still picture once the canvas is in;
  - `tests/screen5Shell.test.tsx` and `tests/transitionLoading.test.tsx` now expect the five Screen 5 parts;
  - not in W12: the `view.victory` hand-off to Screen 4 (`backToSkeleton([area])`); its reader `consumeVictory` is W13, so W13 adds both ends.
- **Verify:** `npx vitest run tests/fightDirector.test.ts tests/screen5Fight.test.tsx && npm run typecheck && npm run build`
- **Screenshots:** four skeletons fighting; the spider playing dead; back on Screen 4 with the window complete.

## W13 (F17.13) Victory on Screen 4
- **Scope:** `skeletonDirector.ts` (`jumpDown` from the sill), `crewScene.ts`, `Screen4.tsx`, `WindowBlock.tsx`, `crewAssign.ts`.
- **Tests:** `tests/victory4.test.tsx`, `tests/skeletonDirector.test.ts`, `tests/shellView.test.ts`.
- **As built (design 13.2):**
  - the victory controller is `src/components/screen4/victory4.ts`; `crewAssign.ts` is unchanged (the controller sends each skeleton back through `crewAssignActions.sendBack`);
  - both ends of the `victory` signal are in `shellView.ts` / `useShell.ts` (`backToSkeleton(view, [area])`, `consumeVictory`, `victoryOf`); Screen 5's victory flow leaves with `backToSkeleton([area])`;
  - `SCREEN4_3D.victory` holds the timings; the scene keeps eight spider slots per window and exposes `info().sillSpiders`;
  - `crewSceneEffect.ts` reports only real handle changes.
- **Verify:** `npx vitest run tests/victory4.test.tsx tests/skeletonDirector.test.ts tests/shellView.test.ts tests/emergeTimeline.test.ts && npm run typecheck && npm run build`
- **Screenshots:** a skeleton on the sill, the jump down, and the sill cleared.

## W14 (F17.14) Narrow screens, reduced motion, accessibility, budgets
- **Scope:** `screen4.css`, `src/components/screen4/*`, `Screen5.tsx`, `screen4Limits.ts`.
- **Tests:** `tests/screen4A11y.test.tsx` and `tests/screen4Limits.test.ts`.
- **Verify:** `npx vitest run tests/screen4A11y.test.tsx tests/screen4Limits.test.ts && npm run typecheck`
- **Screenshots:** 1280 x 720, 1024 x 768, 768 x 1024, and 375 x 812.
- **As built (design 5.1, 16, 17):**
  - `bgMap` keeps the safe box `SCREEN4_SAFE` on screen at every shape, from 320 x 640 to 3440 x 1440;
  - the Return ring keeps a 44 px tap target;
  - `src/three/budgetCheck.ts` is the dev-only budget check;
  - the skeleton and rig paths moved into `SCREEN4_ASSETS`;
  - Screen 5's top pills become icon buttons on phones;
  - `tests/screen4Shell.test.tsx` was updated for the new map.

## W15 (F17 gate)
- **Verify:** `npm test && npm run typecheck && npm run build`, and the main chunk grows by no more than 15 KB gzip.
- **Gate result (2026-12-03, branch `feat/phase4-screen4-victory`):**
  - `npm test`: 255 files, 9,865 tests passed;
  - `npm run typecheck` and `npm run build`: exit 0;
  - main chunk 219.13 KB gzip against 275.31 KB on `main` (56 KB smaller: Screens 4 and 5 are lazy chunks);
  - three.js is not in the main chunk's static imports; `package.json` is unchanged;
  - `?fightDemo`, the budget warnings and `scene_memory` are not in the production build.
  - The manual checklist below is still **Unverified**: it needs a real browser, a live AI run and the 4 GB laptop.
- **Manual checklist (Unverified until you run it):**
  - [ ] Screen 3 -> Loading A (the warrior walks in from the left; real parts; leap) -> Screen 4 on the spider-web picture. The Return button is centred in the painted ring, and Screen 4 shows nothing but the card, the portal, the skeletons, the windows, and the spiders.
  - [ ] The portal is bottom-left and violet. The stairs and lava glow at 0.65. Bloom is off, comes on at 1 s while four skeletons come out 0.8 s apart, and goes off after the last one lands.
  - [ ] The skeletons wait at the bottom centre and look left, right, and up.
  - [ ] Burning spiders crawl on the sills, more where there are more bugs. The watcher sits still in the corner.
  - [ ] Drag, tap, and keyboard all assign a skeleton. The window glows golden-amber with a golden inside, and only that area's run starts.
  - [ ] Hovering a lit window lifts it slightly and shows Stop and Complete. Stop stops that window's automation. Complete: the skeleton steps out onto the sill, stands, jumps down, and that sill's spiders are cleared.
  - [ ] A lit window -> Loading B -> Screen 5, where the skeletons fight the spider.
  - [ ] Complete on Screen 5 (menu in the top-right corner): the spiders play dead, then Loading A -> Screen 4, where that window's skeletons step out, stand on the sill, jump down, and the sill spiders are cleared.
  - [ ] Stop and Save, then a refresh: Resume run offers the rest.
  - [ ] The Chrome task manager shows flat memory over five loops of 3 -> 4 -> 5 -> 4 -> 3. Zero console errors. 30 fps on the 4 GB laptop.

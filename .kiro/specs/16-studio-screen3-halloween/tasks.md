# Tasks: 16 Studio Screen 3 Halloween (Phase 4)

Implements `design.md` for `requirements.md`, both in this folder. All tasks use `plan_id: P4-S3` and the F16 nodes in `traceability/PLAN.md`. Active product phase: **Phase 4**.
Status: **draft for approval** (Spec Step 3 of 3, updated 2026-12-02). Task ids are **V1 to V14** so they cannot be confused with earlier specs.

## How each task runs
1. **Wait for your explicit "Go" naming the task** (or a group, for example "Go V1 to V4"). A "Go" covers only the tasks named. Nothing is coded before the first "Go".
2. Edit only the files in the task's `scope`. Tag every new or changed source file with `// @node: F16.x`.
3. Run the task's verify command after the last edit. Report the real exit code and counts.
4. Re-read each edited file, check the diff against the scope, report evidence and anything **Unverified**. Return to `[MODE: DISCUSSION]` and wait.

Rules for every task:
- Two consecutive verify failures on the same error: stop editing, hand a read-only diagnosis to `bug-auditor`, and wait for your approval.
- No new runtime dependency. No new network call. No key in the browser.
- Do not touch `api/*`, `src/engine/*` (read only), the AI adapter, `useCrewRun`, `crew*Stage`, or `contracts.ts`.
- No emoji and no icon font anywhere. All icons are inline SVG.
- Tests that assert removed text are edited only in the task that removes the text, and the report lists each edited test with the reason.
- Every new lazy part has a loading state and an error boundary.
- `scripts/traceability/*` approval is recorded in this chat when the scripts do not exist.

## Branch and commits
Specs go on `spec/16-studio-screen3` (one commit, then a pull request). Code goes on `feat/phase4-screen3-*` branches, one commit per task, one pull request per sub-phase (3-V1 to 3-V5). Never directly on `main`.

## Assets (already supplied)
In `public/asset/screen3/` (**no s**) on branch `feat/phase4-screen2-loading`: `lava-header.gif`, `pumpkin-ground.png`, `Skeleton_Warrior.glb`, `Skeleton_Minion.glb`. The first task that needs them (V2) starts by bringing those four files onto the Screen 3 code branch (created from `main`). Nothing else is needed.

## Task index
| # | Node | Sub-phase | Goal | Depends on |
|---|---|---|---|---|
| V1 | F16.1 | 3-V1 | Tokens, `screen3.css`, icon set, `IconButton`, `HoverHint`, `PopupWindow`, `AnchoredMenu`, `LazyPart` | none |
| V2 | F16.2 | 3-V1 | Lava bar: Project icon and Start/Stop toggle with progress ring; bring the four assets in | V1 |
| V3 | F16.3 | 3-V1 | Ground layer, cursor-following skeleton with glowing eyes | V1 |
| V4 | F16.4 | 3-V1 | New shell: toolbar (gear, palette, clock, download, smiley bot, notebook, book, skeleton), panel frame, tabs, page lock, label removal | V1 to V3 |
| V5 | F16.5 | 3-V2 | Bare Sandbox stage, `sandboxUiStore`, controls moved to pop-ups | V4 |
| V6 | F16.6 | 3-V2 | Compare (side by side and switch) | V5 |
| V7 | F16.7 | 3-V3 | `fontFamily` rule and `shapeModel` (no AI) | V4 |
| V8 | F16.8 | 3-V3 | Edit dock, small pop-up menus, Fonts menu, Lasso pull-out and shape | V5, V7 |
| V9 | F16.9 | 3-V4 | `projectModel` (files, missed, facts) | V4 |
| V10 | F16.10 | 3-V4 | Project panel (one merged section) | V9 |
| V11 | F16.11 | 3-V5 | `zipWriter` and `downloadBytes` | none |
| V12 | F16.12 | 3-V5 | Settings window: Generalized and Studio sections, Save, Save and Stop, Reset, Back to Start | V4, V9, V11 |
| V13 | F16.13 | 3-V5 | Sandbox Settings: device views and Code and Code Files | V5, V9, V12 |
| V14 | F16 | all | Final gate, regression suites, browser run, independent review | V1 to V13 |

---

## V1. Foundations
- **plan_id:** P4-S3  **node_id:** F16.1
- **scope:** `src/styles/screen3.css`, `src/main.tsx` (one import), `src/components/screen3/{icons,IconButton,HoverHint,PopupWindow,AnchoredMenu,LazyPart}.tsx`, `tests/screen3Foundations.test.tsx`
- **Do:** the design 3.1, 3.2, 3.3, 3.14 parts. Gold-red button ramp and purple tokens scoped to `.studio-root`. Icon set drawn by hand. HoverHint delay 2000 ms with one timer. Popups scroll inside only.
- **Tests:** hint appears after 2 s and not before; hides on leave, click, Escape, scroll; keyboard focus shows it; timer cleared on unmount; no emoji code point in the screen3 folder; every `IconButton` has `aria-label`; `LazyPart` shows the retry line when its import rejects; `PopupWindow` closes on Escape.
- **verify:** `npx vitest run tests/screen3Foundations.test.tsx && npm run typecheck`
- **Contrast check:** run `verify_wcag_palette` on the button ramp and report the ratios.

## V2. Lava bar
- **plan_id:** P4-S3  **node_id:** F16.2
- **scope:** `src/components/screen3/{LavaBar,StartStopToggle}.tsx`, `public/asset/screen3/lava-header.gif` (brought in, not changed), `src/styles/screen3.css`, `tests/lavaBar.test.tsx`
- **Do:** design 3.4. The top-left holds two icon buttons only: **Project** (opens the Project panel) and one **Start/Stop toggle** with a progress ring (play when idle; square plus ring while running; click starts or stops).
- **Tests:** exactly two buttons render in the bar (Project and Start/Stop) and neither has text; idle shows play and click calls `harness.run('start')` once; while running it shows stop and the ring fraction equals `position / total`, and click calls `harness.stop()` once; an AI request alone shows the short arc; hints read "Start", "Stop", "Running, 3 of 8"; the GIF is paused to a still when the tab is hidden and under reduced motion; a failed still-capture leaves the GIF playing.
- **Asset check:** run `check_asset_budget` on `public/asset/screen3` and report sizes and decoded memory (expected: GIF 187 KB, about 1.2 MB decoded).
- **verify:** `npx vitest run tests/lavaBar.test.tsx && npm run typecheck`

## V3. Ground and skeleton
- **plan_id:** P4-S3  **node_id:** F16.3
- **scope:** `src/components/screen3/{GroundLayer,SkeletonGuard}.tsx`, `src/three/studioSkeleton.ts`, `src/three/scenePrep.ts` (Screen 3 parts only), `public/asset/screen3/*.glb` and `pumpkin-ground.png` (brought in, not changed), `src/styles/screen3.css`, `tests/groundSkeleton.test.tsx`
- **Do:** design 3.5, 3.6. Ground uses `pumpkin-ground.png` cropped by height. The skeleton is `Skeleton_Warrior.glb`, sits by bone rotation (no animation file), head and upper body follow the cursor, eye glow plus two small lights light the body; one shared renderer lease.
- **Tests:** ground layer has `pointer-events: none` and `aria-hidden`; skeleton canvas has `pointer-events: none`; missing ground image or missing WebGL renders nothing and does not throw; unmount disposes and releases the lease (fake renderer); pointer move updates the target; the loop stops when the tab is hidden.
- **Unverified until a browser run:** the look of the glow and the head turn (screenshots in the report).
- **verify:** `npx vitest run tests/groundSkeleton.test.tsx && npm run typecheck`

## V4. New shell
- **plan_id:** P4-S3  **node_id:** F16.4
- **scope:** `src/components/{StudioLayout,StudioToolbar,PanelFrame,StopBar}.tsx`, `src/store/layoutSlice.ts`, `src/store/layoutStorage.ts`, `src/styles/screen3.css`, `tests/studioLayout.test.tsx`, `tests/layoutState.test.ts`, `tests/layoutStorage.test.ts`, `tests/sessionUi.test.tsx`, `tests/harnessUi.test.tsx` (edits listed in the report)
- **Do:** design 2, 3.7. Round icon toolbar in this order: Settings (gear), Edit (palette), History (clock), Save (download), divider, AI Chat (smiley bot), Log (notebook), Journal (book), Skeleton Crew (skeleton). Tab strip (grid, brush), divider with handle, body lock class, removal of `Saved in browser`, `Sample`, `Static site`, `Mode`, `Run type`, `Start AI chat`, `Automation` from the main view. `ProjectInfo` stops rendering on Screen 3. The AI panel stays mounted. The Project and Save panels and the Settings window may show a short placeholder until V10 and V12. Old tests that assert removed text are updated (allowed).
- **Tests:** old saved layouts still load; new ids accepted; none of the removed strings appears in the Screen 3 DOM; the root has `overflow: hidden` and `100dvh`; the lock class is added on mount and removed on unmount; AI panel form survives switching panels.
- **verify:** `npx vitest run tests/studioLayout.test.tsx tests/layoutState.test.ts tests/layoutStorage.test.ts tests/sessionUi.test.tsx tests/harnessUi.test.tsx && npm run typecheck && npm run build`

## V5. Bare Sandbox
- **plan_id:** P4-S3  **node_id:** F16.5
- **scope:** `src/components/SandboxPanel.tsx`, `src/components/PreviewParts.tsx` (no behaviour change), `src/store/sandboxUiStore.ts`, `src/components/screen3/SandboxMenus.tsx`, `src/styles/screen3.css`, the existing preview UI tests (edits listed in the report), `tests/sandboxStage.test.tsx`
- **Do:** design 3.8. Move the iframe, overlay, and empty picture into the stage. Publish `sandboxUiStore`. Move every other control into pop-ups opened from the toolbar and the Edit panel. Do not change preview logic, `previewHandle`, `previewInfoStore`, or `crewHooks`.
- **Tests:** the stage DOM has no text other than the empty or error state; the crew run, recipe, layout check, and preview tests pass unedited except text locators; an applied change changes `srcdoc` in the same render; `sandboxUiStore` is cleared on unmount.
- **verify:** `npx vitest run tests/sandboxStage.test.tsx tests/preview*.test.ts* tests/crewRun*.test.ts* && npm run typecheck`

## V6. Compare
- **plan_id:** P4-S3  **node_id:** F16.6
- **scope:** `src/components/screen3/CompareView.tsx`, `src/components/SandboxPanel.tsx` (the Compare entry only), `src/styles/screen3.css`, `tests/compare.test.tsx`
- **Do:** design 3.9.
- **Tests:** no changes gives the one-line message; with changes, side by side shows two frames and switch shows one; "Original" and "Before last change" build from the right applied lists; the second frame is removed on close; scroll sync does not loop.
- **verify:** `npx vitest run tests/compare.test.tsx && npm run typecheck`

## V7. Font rule and shape model
- **plan_id:** P4-S3  **node_id:** F16.7
- **scope:** `src/edit/styleModel.ts` (add `fontFamily`), `src/edit/shapeModel.ts`, `tests/fontFamily.test.ts`, `tests/shapeModel.test.ts`
- **Do:** design 3.10, pure code only. Presets and free outline to `StyleDeclaration[]`.
- **Tests:** fonts with quotes, semicolons, braces, `url(`, or over 64 characters are rejected; presets give the exact declarations; a free outline is simplified to 3 to 40 points and clamped to 0 to 100 percent; non-finite points are rejected; hostile strings never reach a declaration.
- **verify:** `npx vitest run tests/fontFamily.test.ts tests/shapeModel.test.ts && npm run typecheck`

## V8. Edit dock, small menus, Lasso, shape
- **plan_id:** P4-S3  **node_id:** F16.8
- **scope:** `src/components/screen3/EditDock.tsx`, `src/components/EditPads.tsx` (split into section components, same output), `src/components/EditPanel.tsx`, `src/components/EditOverlay.tsx` (lifted outline and chip row only), `src/styles/screen3.css`, the Edit pad UI tests (edits listed), `tests/editDock.test.tsx`
- **Do:** design 3.10. Each tool icon opens an `AnchoredMenu` beside it. Fonts menu uses `queryLocalFonts` when allowed, else the fixed list. Lasso lifts the element and opens the chip row. Shape and font changes use the existing commit path.
- **Tests:** a menu opens beside its button, closes on outside click and Escape, and scrolls inside; the Fonts list shows each name in its own font; choosing a shape writes the same declarations the model gives and creates one History entry that undo and redo reverse; an unmappable element becomes Preview Only with a reason; no AI function is called (spy); the old `PropertyForm` output is unchanged.
- **verify:** `npx vitest run tests/editDock.test.tsx tests/editPad*.test.ts* && npm run typecheck`

## V9. Project model
- **plan_id:** P4-S3  **node_id:** F16.9
- **scope:** `src/project/projectModel.ts`, `tests/projectModel.test.ts`
- **Do:** design 3.11, pure code. Reads `RepoSnapshot`, `AnalysisResult`, corrections.
- **Tests:** every inventory entry appears once; each missed entry has a folder and a plain reason; totals equal `RepoCoverage`; each fact lists at least one real source path; a fact without a source is dropped; the sample repositories produce named entry points, routes, and dependencies (no generic text).
- **verify:** `npx vitest run tests/projectModel.test.ts && npm run typecheck`

## V10. Project panel
- **plan_id:** P4-S3  **node_id:** F16.10
- **scope:** `src/components/screen3/ProjectPanel.tsx`, `src/components/StudioLayout.tsx` (mount point), `src/styles/screen3.css`, `tests/projectPanel.test.tsx`
- **Do:** design 3.11. Opens from the Project icon in the lava bar (and the grid tab). Files, Missed, and Understanding in one panel. Search and filter chips. File detail pop-up. Loading, empty, and error states.
- **Tests:** a fact click highlights its source files; the Missed view shows folder and reason; the old inventory, coverage, and understanding blocks are not rendered on Screen 3; a failed analysis still shows the facts and a retry icon.
- **verify:** `npx vitest run tests/projectPanel.test.tsx tests/understanding*.test.ts* && npm run typecheck`

## V11. Zip and binary download
- **plan_id:** P4-S3  **node_id:** F16.11
- **scope:** `src/export/zipWriter.ts`, `src/export/download.ts` (add `downloadBytes`), `tests/zipWriter.test.ts`
- **Do:** design 3.12. Store method, CRC-32, UTF-8 names, size limits from the existing budgets.
- **Tests:** CRC-32 matches known vectors; a produced zip is read back by a small reader in the test and every file equals its input; names with unicode and folders; empty file; over-budget input is refused with a reason; the object URL is released.
- **verify:** `npx vitest run tests/zipWriter.test.ts tests/download*.test.ts && npm run typecheck`

## V12. Settings: Generalized and Studio
- **plan_id:** P4-S3  **node_id:** F16.12
- **scope:** `src/components/screen3/SettingsWindow.tsx`, `src/hooks/useSessionRestore.ts` (Save helper, Back to Start keeps saved work), `src/components/StudioLayout.tsx`, `src/styles/screen3.css`, `tests/sessionReset.test.ts`, `tests/sessionRestore.test.ts` (edits listed), `tests/settingsWindow.test.tsx`
- **Do:** design 3.12. Inspect first how `attachSessionPersistence` saves, and how `backToStart` clears the session record. If Back to Start removes resumable work, change it so it does not (called out in the report).
- **Tests:** repository name shown; Save writes the record; Save and Stop with a running run asks first, "no" changes nothing, "yes" stops, saves, and offers a `.zip`; Reset asks "Do you want to save or not?", each answer behaves as written, and the app returns to Screen 1 with unsaved changes gone; Back to Start returns to Screen 1 and a Resume is still offered.
- **verify:** `npx vitest run tests/settingsWindow.test.tsx tests/sessionReset.test.ts tests/sessionRestore.test.ts tests/sessionUi.test.tsx && npm run typecheck`

## V13. Settings: Sandbox
- **plan_id:** P4-S3  **node_id:** F16.13
- **scope:** `src/components/screen3/{SettingsWindow,CodeFilesWindow}.tsx`, `src/styles/screen3.css`, `tests/deviceViews.test.tsx`, `tests/codeFilesWindow.test.tsx`
- **Do:** design 3.12 and 3.13. Phone 375, Tablet 768, Laptop Fit. Folder tree, code view, dotted branches for uncommitted changes. Page select and Scripts switch live here (moved in V5).
- **Tests:** each device button sets the width and shows as active; the code window lists all loaded files; a changed file shows a dotted branch node and its changed line ranges; an unchanged file shows none; a large file pages instead of rendering all.
- **verify:** `npx vitest run tests/deviceViews.test.tsx tests/codeFilesWindow.test.tsx && npm run typecheck`

## V14. Final gate
- **plan_id:** P4-S3  **node_id:** F16
- **scope:** reports and fixes inside the scopes above only
- **Do:** run the Phase 2 and Phase 3 suites and the full test suite; browser run with Chrome DevTools on a wide laptop, a narrow laptop, and a phone size: no page scroll, no horizontal overflow, zero console errors, every hint appears after 2 to 3 seconds, ground layer clicks pass through, skeleton follows the cursor and its body is lit, lava loops, all five sub-phase features work end to end on a sample repository. Independent review by `verification-agent`.
- **verify:** `npm test && npm run typecheck && npm run build`
- **Report:** exact diffs, command output, screenshots, memory observation, and every **Unverified** item. Phase advance is yours to decide.

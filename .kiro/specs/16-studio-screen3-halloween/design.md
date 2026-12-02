# Design: 16 studio-screen3-halloween (Phase 4, Screen 3)

Implements `requirements.md` in this folder. Status: **draft for approval** (Spec Step 2 of 3, updated 2026-12-02). Node family F16.
Everything here was read from the repository first. Items marked **Inspect first** are named in a task and checked before editing.

## 1. What exists today (read from the repo)
| Need | Existing piece | Fact that shapes the design |
|---|---|---|
| Screen shell | `StudioLayout.tsx` (F3.5) | Screen 3 = `.shell-left` (SandboxPanel + ProjectInfo) + `PanelFrame` + `StudioToolbar`. Screens 4 and 5 reuse `shell-left`. |
| Panels | `layoutSlice.ts` `PanelId = edit, ai, log, history, journal`; one open at a time, saved by `layoutStorage` | A new id must pass `isPanelId` and old saved layouts must still load. |
| Sandbox | `SandboxPanel.tsx` (F7.9, F8.8, F12, F14) | It builds the iframe `srcdoc`, owns the layout check, publishes `previewInfoStore`, `previewHandle`, `crewHooks`. All that logic must stay. |
| Edit | `EditOverlay`, `EditPads.tsx`, `editSlice` (tools `select`, `lasso`, `background`), `edit/geometry.ts`, `edit/styleModel.ts` | Lasso selection and the mapped-or-Preview-Only rule already exist. |
| Practice copy | `practiceContent(snapshot, applied, path)` | The original is `applied = []`; the current is `applied = all`. Compare needs no new storage. |
| Run controls | `HarnessActions { run(name), stop() }`; `ActionName` has `start`, `pause`, `resume`, `step`, `stop` | Start icon = `harness.run('start')` (the practice run). Stop icon = `harness.stop()`. |
| Session | `useSessionRestore`: `backToStart()` (keeps saved work: it clears only the session record, then `ingestion.backToStart`) and `resetSession()` (clears all, state, shell, returns to Screen 1) | Settings buttons call these. `ResetSessionButton` already has a confirm; the new dialog replaces it on Screen 3. |
| 3D | `three/sharedRenderer.ts` (`acquireRenderer`, one lease at a time), `scenePrep.ts` (`PREP_PARTS` is empty; Screen 2 prepares Screen 3) | The skeleton borrows the shared renderer. Screen 3 is the only 3D owner while it is shown. |
| Skeleton asset | `public/asset/screen3/Skeleton_Warrior.glb` and `Skeleton_Minion.glb` (user files; materials `skeleton`, `Glow`; bones `hips`, `spine`, `chest`, `head`, `upperleg`, `lowerleg`, `foot`; **no animations**). The Warrior file is byte-identical to the Screen 2 one | Eyes use `Glow`. Head turn and the sitting pose are bone rotations in code, so no clip file is loaded. |
| Export | `src/export/download.ts` (`createDownloader`, text only), `patchExport.ts` | Zip needs a binary download path and a zip writer. |
| Styles | `main.tsx` imports `styles/screen1.css`, `screen2.css`; Screen 1 defines tokens in `:root` | New `styles/screen3.css` is imported the same way. Screen 3 tokens are scoped to `.studio-root`. |

## 2. Screen layout (matches the reference picture)
```
.studio-root  (position: fixed; inset: 0; overflow: hidden; height: 100dvh)
 |- LavaBar            top oval, full width minus margin: lava loop + [Start][Stop] (left)
 |- .s3-body           grid: [ sandbox | divider+handle | tool panel ] [ toolbar ]
 |    |- SandboxStage  the live app only (or the empty "Sandbox Preview" picture)
 |    |- .s3-divider   dotted vertical line + round handle (< >) = existing toggleWidth
 |    |- ToolPanel     PanelFrame with a top tab strip (grid = Project, brush = Edit)
 |    '- StudioToolbar rounded vertical pill of round icon buttons
 |- GroundLayer        <img>, position fixed bottom, pointer-events none, z-index above frame
 |- SkeletonGuard      lazy 3D canvas, fixed bottom-right, pointer-events none
 '- HintLayer / PopupHost  tooltips, small menus, pop-up windows (the only scrollable things)
```
- The page lock is CSS only: `html, body, #root, .studio-root { height: 100dvh; overflow: hidden; overscroll-behavior: none }`. Applied through a class that Screen 3 adds to `<body>` on mount and removes on unmount, so Screens 1, 2, 4, 5 are unaffected.
- The previewed app can scroll **inside its own iframe**. That is the user's app, not Screen 3, and is the one allowed exception to "scroll only in pop-ups".
- Screens 4 and 5 keep `shell-left` and their current look in this spec. They are not restyled here (out of scope); the body lock class is not added for them.
- Colours: `--s3-bg #07050f`, panel purples, border glow, and the gold-red button ramp are fixed in `screen3.css` from the GIF and the picture. Contrast is checked with `verify_wcag_palette`.

## 3. Main parts

### 3.1 Icons (R1.5)
`src/components/screen3/icons.tsx`: one `Icon` map of small inline SVG components (24x24 viewBox, `stroke="currentColor"`, no fill colours of their own). Names: start, stop, progress ring, settings (gear), edit (palette), project (layers), history (clock), save (download), ai (smiley bot), log (notebook), journal (open book), crew (skeleton), grid, brush, compare, phone, tablet, laptop, lasso, select, background, fonts, color, size, spacing, border, shadow, shape, code, back, reset, close, check, warning. Drawn in the project, not copied from a library. A test scans `src/components/screen3` and the changed files for emoji code points and for icon-font or `<img>` icons.

### 3.2 Hover help (R4)
`HoverHint.tsx`: one provider at the studio root, one timer. Buttons use `<IconButton icon label hint>`; `label` becomes `aria-label`, `hint` is the shown text (default = label). Rules: show after 2 s of rest (`HINT_DELAY_MS = 2000`), hide on leave, click, Escape, scroll, or blur. Keyboard focus uses the same delay. Touch: long-press 600 ms shows it. Placed beside the button, flipped to stay inside the viewport. Text comes from one table `HINTS` (plain words, 1 to 4 words each). The timer is cleared on unmount.

### 3.3 Pop-up windows and small menus (R3.2, R6.5)
- `PopupWindow.tsx`: a centred or anchored window, focus trap, Escape closes, `max-height: min(80dvh, 640px)`, body `overflow: auto`. All Screen 3 scrolling happens in bodies like this one.
- `AnchoredMenu.tsx`: a very small menu placed against its button (right/left/below, flips at edges), `max-width 260px`, inner scroll when long, closes on outside click or Escape. One open at a time. Used by every Edit dock tool.
- Both use `position: fixed` inside `.studio-root`, never change page size, and never cause page scroll.

### 3.4 Lava bar, Project icon, Start/Stop toggle (R1.2, R1.3, R3.5)
- `LavaBar.tsx`: a rounded (`border-radius: 999px`) bar. The background is `public/asset/screen3/lava-header.gif` used as is (187 KB, 9 frames, 300x110; decoded about 1.2 MB). `background-size: cover`, centred on the gold veins. If the stretch looks too soft in the browser screenshot, the fallback is two mirrored tiles side by side (CSS only, no new file).
- The GIF pauses by swapping to a still first frame when the tab is hidden or under `prefers-reduced-motion`. The still is made once at runtime by drawing the first frame to a small canvas (a plain `<img>` cannot be paused), and that canvas is dropped after the data URL is taken. If that fails, the GIF just keeps playing.
- Left side holds two round icon buttons and nothing else:
  1. **Project** icon: opens the right panel on `project` (`openPanelById`). Hint: "Project".
  2. **Start/Stop** icon: one button. State comes from `work.run` and `ai.status`:
     - idle: a play shape, click calls `harness.run('start')`; hint "Start".
     - running or waiting: a square inside a **progress ring** (SVG circle, `stroke-dasharray` = `position / total`), click calls `harness.stop()`; hint "Stop", and while it rests the hint reads "Running, 3 of 8".
     - only an AI request pending (no run): the ring is a short arc that turns slowly (still under reduced motion), click stops the request.
     - finished or stopped: back to play.
- No text appears on either button. The hint text and `aria-label` carry the words.

### 3.5 Ground layer (R2.1)
`GroundLayer.tsx`: `<img src=".../asset/screen3/pumpkin-ground.png" alt="" aria-hidden>` with `position: fixed; left: 0; bottom: 0; width: 100%; pointer-events: none; user-select: none`, above the frame and below pop-ups. The picture is 1600x575 (aspect 2.78), so at full width it would be too tall on a big screen. The layer box is `height: min(36dvh, 100vw / 2.78)` with `object-fit: cover; object-position: left bottom`, so the pumpkin and ground stay and only empty sky above is cut. The image is 78.7 percent transparent (read from its transparency table). Decoded size is about 3.7 MB. A unit test asserts `pointer-events: none`, and a browser check clicks a point under the pumpkin. A missing image renders nothing.

### 3.6 Cursor-following skeleton (R2.2 to R2.4)
- `SkeletonGuard.tsx` (React lazy) wraps `studioSkeleton.ts` (three.js, imported only by this lazy chunk).
- Model: `public/asset/screen3/Skeleton_Warrior.glb` (constant `SKELETON_URL`; switching to `Skeleton_Minion.glb` is a one-line change). Both models have the same bones: `hips`, `spine`, `chest`, `head`, `upperleg.l/.r`, `lowerleg.l/.r`, `foot.l/.r`, and the `Glow` eye material. Loaded through `scenePrep` (parts added for `screen: 3`, which Screen 2 already prepares) with a plain fetch as fallback.
- **Pose, no animation file:** after loading, the code sets bone rotations once: hips lowered, each `upperleg` rotated forward about 90 degrees, each `lowerleg` back about 90 degrees, so the skeleton sits on the ground edge. If a bone name is missing, it stays in the model's default standing pose. The bone angles are tuned in a browser run.
- Renderer: `acquireRenderer('s3-skeleton', onRevoke)`. Canvas about 22 vw, at most 360 px, anchored bottom-right, `pointer-events: none`, pixel ratio at most 1.5.
- Follow: one `pointermove` listener on `window` stores the target in normalised screen coordinates. One `requestAnimationFrame` loop (paused when the tab is hidden) uses `smoothDamp` (from `screen1/sceneLayout`) to turn the `head` bone (up to about 60 degrees) and the `chest` and `spine` bones (about a third of that) toward the cursor.
- Eye glow: the `Glow` material gets a strong emissive colour; two small `PointLight`s sit just in front of the eye sockets (warm orange, short distance, strong) so the light falls on the skull and ribs; one very dim ambient light keeps the rest from vanishing. The body is lit mostly by the eyes, which is the effect asked for. Values are tuned in a browser run and recorded in the report.
- Failure and cleanup: WebGL missing, load error, or revoked lease means the part renders nothing. On unmount: cancel the frame, remove the listener, dispose geometries, materials, and textures, call `lease.release()`.

### 3.7 Toolbar and panels (R1, R3)
- `StudioToolbar.tsx` (changed): a rounded vertical pill of round icon buttons in this order: **Settings** (gear; opens the Settings window, not a panel), **Edit** (palette), **History** (clock), **Save** (download), a thin divider, **AI Chat** (smiley bot face), **Log** (notebook), **Journal** (open book), **Skeleton Crew** (skeleton icon). The Project icon is in the lava bar (3.4), not here. The selected one has a lit ring. No text on any button.
- `layoutSlice.ts`: `PanelId` gains `project` (opened from the lava bar and the grid tab) and `save`; `PANEL_ORDER` and `isPanelId` are updated; an old saved layout with the old ids still loads; `DEFAULT_LAYOUT.openPanel` changes from `ai` to `edit`, because the reference picture shows the brush tab open. A saved layout still wins.
- Tab strip at the top of the right panel: two icon tabs, grid (Project) and brush (Edit), mirroring the picture. They call the same `togglePanel`/`openPanelById`.
- Handle in the divider calls the existing `toggleWidth`. `PanelFrame` loses its text buttons (Collapse, Wide, Close become icon buttons with hints; behaviour unchanged).
- Removed from the main view: `HarnessBar` text row (its state is shown by the Start and Stop buttons being on or off), the `ProjectInfo` block (its content moves into the Project panel and Settings), and every label listed in R3.3. Stop-bar sentences ("Automation", "Practice run (no AI)") move into the hover hint of the Stop icon and the Log.

### 3.8 Sandbox stage and its tools (R5, R3.6)
- `SandboxPanel.tsx` keeps all logic. Its JSX is split: the **stage** (iframe, `EditOverlay`, empty picture) stays in the main view; the toolbar, notes, lint summary, Page select, Scripts switch, workbench picker, console, blocked list, layout status, and Source viewer are moved into a pure `SandboxMenus` render that only appears inside pop-ups. To avoid prop drilling, `SandboxPanel` publishes a plain `sandboxUiStore` (same pattern as `previewInfoStore`) holding the data and callbacks those pop-ups need: `{mode, choices, width, scripts, canMeasure, measureReason, layout, pages, entryPath, component, components, notes, blocked, console}` plus `onMode`, `onWidth`, `onReload`, `onCheck`, `onCheckAll`, `setEntry`, `setScripts`. The store is cleared on unmount, like `previewHandle`.
- Where each old control goes: width buttons go to Settings (Sandbox Settings, device icons); Reload and Check layout go to the Edit panel's Layout fix list (already there) and a small "Checks" pop-up from the Edit dock; Page select and Scripts switch go to Sandbox Settings; `Mode` select is replaced by **Code and Code Files** plus the automatic mode choice (static, workbench) that `detectPreviewMode` already makes; `Run type` and `Static site` text disappear.
- The empty state ("Sandbox Preview, Your project will appear here" with the code-window icon) shows when there is no build yet. A failed build shows one short line with a "Try again" icon button in the same place, not a banner.
- Live update: the iframe already re-keys on `contentKey`. The design adds no extra delay. A test asserts that an applied change changes `srcdoc` within the same render pass, and a browser check measures the visible update time.

### 3.9 Compare (R5.3, R5.4)
- `CompareView.tsx` (lazy). A Compare icon sits at the top-left corner of the stage, as one small round button inside the stage frame (not a bar).
- Two builds from the same builder: `before = build(applied = [])` or `build(applied.slice(0, -1))` (a small two-choice switch inside the compare pop-over: "Original" or "Before last change"), `after = build(applied)`.
- Modes: **Side by side** (the stage splits into two iframes, each at half width) and **Switch** (one iframe; the Compare button flips between earlier and current, with a small corner tag drawn as an icon). Both iframes use the same width setting; vertical scroll is synced by the parent through the same-origin `contentWindow` (the iframes already allow it for measuring).
- No changes yet: one short line, "Nothing changed yet".
- Memory: the second iframe exists only while Compare is open; it is removed on close.

### 3.10 Edit dock, Lasso, shape (R6)
- `EditDock.tsx` (lazy): a small icon column on the stage's left edge when the Edit panel is open (or a row at the top of the Edit panel; the layout test picks the one that does not cover the app, default: top of the Edit panel). Icons: Select, Lasso, Background, Fonts, Colour, Size, Spacing, Border, Shadow, Shape.
- Each style icon opens an `AnchoredMenu` right next to it with only that group's controls. `PropertyForm` in `EditPads.tsx` is split into exported section components (`SizeSection`, `SpacingSection`, `BorderSection`, `ShadowSection`, `TextSection`, `BackgroundSection`, new `FontSection`, new `ShapeSection`). The existing `PropertyForm` keeps rendering all sections in the same order so existing tests keep passing until the Edit panel switches to the dock in 3-V3.
- **Fonts menu**: lists installed fonts the browser exposes. Where the Local Font Access API (`queryLocalFonts`) is available and permitted, its families are listed (the permission prompt is the browser's own; a denial falls back silently). The fallback is a fixed list of about 30 system and web-safe stacks. Every row is drawn in its own font. A search box filters. The chosen name goes through a new `styleModel.fontFamily(name)`: only letters, digits, space, hyphen; at most 64 characters; always quoted with a generic fallback. No font file is fetched, so there is no network call.
- **Lasso pull-out**: reuses the `lasso` tool and `edit/geometry.ts` hit-test. New: after the loop closes, the matched element is highlighted with a lifted outline and a small floating chip row (Shape, Colour, Fonts, Size) opens next to it.
- **Shape change (no AI)**: `edit/shapeModel.ts` (pure):
  - Presets: `round` (`border-radius: 12px`), `pill` (`9999px`), `circle` (`50%` with equal width and height set to the larger side), `hexagon`, `diamond`, `star`, `arrow` as `clip-path: polygon(...)` percent lists.
  - Free outline: the lasso path is converted to element-relative percent points, simplified (Douglas-Peucker) to at most 40 points, validated (finite numbers, 0 to 100 percent, at least 3 points), and written as `clip-path: polygon(...)`.
  - Output is `StyleDeclaration[]` sent through the **same commit path** as every other style change (`onCommit` in `useEditPad`), so mapping to the source line, the Preview Only fallback, the History entry, undo and redo, and the secret check are unchanged. Replacing the old shape works because the existing path rewrites the same property on the same element.
- An element with several matching source lines or no line stays Preview Only with its reason (R6.3).

### 3.11 Project section (R7)
- `src/project/projectModel.ts` (pure, no React): `buildProjectView(snapshot, analysis, corrections)` returns
  - `files[]`: path, folder, size, language/kind (`FileClassification`), role and label (from `FileUnderstanding`), load status and reason, imports, imported-by, routes, API calls, confidence.
  - `missed[]`: every inventory entry that is not fully read, with `folder`, `reasonCode`, a plain reason, and where it was missed (stage and budget name, from `RepoCoverage` and `reasonCode`).
  - `totals`: counts from `RepoCoverage` (found, read, partly read, skipped by policy, missed).
  - `facts`: deterministic repository-specific findings from `AnalysisResult` and `ManifestFacts`: entry points, routes, components, scripts, dependencies with versions, external hosts, broken links, config files. Each fact carries `sources: string[]` (file paths). A fact with no source is dropped.
- `ProjectPanel.tsx` (lazy, in the grid tab): one list with three linked views, **Files** (all, with search and filter chips), **Missed** (the same rows, filtered, with folder and reason), **Understanding** (the facts). Selecting a fact highlights its source files in Files; selecting a file shows its detail pop-up (scrolls inside). The old `CoveragePanel`, inventory table, and the understanding block are no longer rendered on Screen 3 (their files stay, since Screens 4 and 5 and tests may use them).
- Understanding is still produced by the existing `useUnderstanding` flow (mock or live adapter, unchanged). The new deterministic `facts` do not need AI. If the AI result is missing or failed, the Project panel still shows the facts and a short retry icon.

### 3.12 Settings window (R8)
`SettingsWindow.tsx` (lazy `PopupWindow`) with three titled sections.
- **Generalized**: repository name (`snapshot.owner/name`), buttons **Save**, **Save and Stop**, **Reset Session** (icons with visible short captions inside the window, since this is the explanation surface).
  - Save: calls the existing session write (**Inspect first**: `attachSessionPersistence` saves on change; a `saveNow` is added to `SessionActions` only if no direct flush exists) and confirms with one short line.
  - Save and Stop: if a run is `running`, `paused`, or `awaiting_decision` (from `work.run.status`) or an AI request is pending, a small confirm asks "Stop the automation?". Yes calls `harness.stop()`. Then it saves and builds the zip.
  - Zip: `src/export/zipWriter.ts` (store method, CRC-32, no compression, no dependency) writes every text file the snapshot holds with the practice-copy changes applied (`practiceContent(snapshot, applied, path)`), the loaded pictures (`snapshot.media`), and a generated `PATCHBAY_NOT_INCLUDED.txt` listing every file that could not be loaded (from the Project `missed[]`). **The zip therefore is the repository as PatchBay loaded it, not guaranteed to contain files that were too large, binary, or excluded.** The window says this in one line when `missed.length > 0`. File name: `<repo>-updated.zip`. A binary download path is added next to `createDownloader` (`downloadBytes`), with the same URL release rules.
  - Reset Session: confirm "Do you want to save or not?" with three buttons: Save and reset, Do not save and reset, Cancel. "Save and reset" runs Save first. Then `session.resetSession()` (clears everything, resets state, returns to Screen 1).
- **Sandbox Settings**: Phone (375), Tablet (768), Laptop (Fit: the full width of the sandbox pane; widen it with the divider handle) icon buttons that call `preview.setWidth` and show which is active; each also swaps a thin device outline around the stage. **Code and Code Files** opens the code pop-up.
- **Studio Settings**: **Back to Start** calls `session.backToStart()` (keeps saved work: it clears only the session record per the code, and `RestoreNotice`/Resume still offer to continue).
- **Inspect first (conflict check):** Back to Start currently calls `clearSessionRecord`, so it removes the resume record. The requirement says it must not delete saved work. The task for 3-V5 reads this path and, if needed, changes Back to Start so the saved work stays resumable. That is a deliberate fix to an existing behaviour and is called out in the task.

### 3.13 Code and Code Files (R8.2)
`CodeFilesWindow.tsx` (lazy `PopupWindow`, wide). Left: a folder tree of all loaded files (from the Project model). Right: the selected file's code (existing `viewerLines` paging, so a big file stays light). A file with session changes shows a **branch**: the original file node, a dotted vertical connector (`border-left: 2px dotted`) to a "not committed" node holding the changed version, with changed line ranges listed and the diff (existing `unifiedDiff`) one click away. Committed state does not exist in the browser, so every applied change is "not committed yet" by definition. The old `SourceViewer` and `Mode` select are no longer used by Screen 3; Screens 4 and 5 are untouched.

### 3.14 Lazy loading and failure isolation (R9)
- `LazyPart.tsx`: `<ErrorBoundary fallback><Suspense fallback><Lazy/></Suspense></ErrorBoundary>`. The fallback is a small icon-only spinner placeholder (no animation under reduced motion), the error view is one line and a retry icon that remounts the part.
- Eager (in the main chunk): `StudioLayout`, `LavaBar`, `StudioToolbar`, `IconButton`, `HoverHint`, `PanelFrame`, `SandboxPanel` (it holds the logic other code reaches through `previewHandle`), `GroundLayer`.
- Lazy: `SkeletonGuard`, `ProjectPanel`, `SettingsWindow`, `CodeFilesWindow`, `CompareView`, `EditDock` and its menus, `AIAssistantPanel`, `JournalPanel`, `LogPanel`, `HistoryPanel`. The AI panel stays mounted once opened (as today, so its form survives); the others mount on first use.
- A chunk that fails to load never throws into the shell. A dev-only test forces each lazy import to reject and checks the shell still renders.

### 3.15 Resource plan (R10)
- One shared WebGL context, one `requestAnimationFrame` loop (the skeleton's), paused when the tab is hidden.
- No new runtime dependency (icons, tooltip, zip, shape maths are written in the repo).
- The largest new asset is `pumpkin-ground.png` (about 3.7 MB decoded); the budget check runs on `public/asset/screen3`.
- `HoverHint`, menus, popups, video, listeners, object URLs, and GPU objects are all released in effect cleanups.

## 4. Files
New: `src/styles/screen3.css`, `src/components/screen3/{icons,IconButton,HoverHint,PopupWindow,AnchoredMenu,LazyPart,LavaBar,GroundLayer,SkeletonGuard,EditDock,CompareView,ProjectPanel,SettingsWindow,CodeFilesWindow}.tsx`, `src/three/studioSkeleton.ts`, `src/edit/shapeModel.ts`, `src/project/projectModel.ts`, `src/export/zipWriter.ts`, `src/store/sandboxUiStore.ts`, and the matching tests under `tests/`.
Changed: `StudioLayout.tsx`, `StudioToolbar.tsx`, `PanelFrame.tsx`, `SandboxPanel.tsx`, `EditPads.tsx`, `EditPanel.tsx`, `ProjectInfo.tsx` (no longer rendered on Screen 3), `layoutSlice.ts`, `layoutStorage.ts` (accepts new ids), `edit/styleModel.ts` (adds `fontFamily`), `export/download.ts` (adds `downloadBytes`), `hooks/useSessionRestore.ts` (Save helper, Back to Start fix, if needed), `scenePrep.ts` (screen 3 parts), `main.tsx` (CSS import).
Must not change: `api/*`, `src/engine/*` except reading, the AI adapter and crew run logic (`useCrewRun`, `crew*Stage`), backend schemas, `contracts.ts`.

## 5. Tests that change
Tests that assert removed text or buttons are updated in the sub-phase that removes them, never silently: `studioLayout.test.tsx`, `sessionUi.test.tsx`, `sessionReset.test.ts`, `harnessUi.test.tsx`, `phase2Rapid.test.ts`, plus the Sandbox preview and Edit pad UI tests. Each task lists the tests it edits and the reason. New behaviour tests are added with each node.

## 6. Risks
- **Large change to a busy file.** `SandboxPanel.tsx` has many hooks that other features depend on. The split keeps the logic and moves only JSX, and the crew run and preview tests must pass unedited.
- **Lava video look.** A 439x390 GIF stretched across a wide bar can look soft. Fix: `object-fit: cover`, an optional second tile side by side, the final look judged in a browser screenshot.
- **Local fonts.** `queryLocalFonts` is Chrome-only and needs permission; the fixed list is the safe fallback.
- **Zip completeness.** Limited by what was loaded (stated above).
- **Back to Start behaviour** may need a small fix (stated in 3.12).
- **Skeleton light tuning** is visual; it is checked by screenshot and reported as such.

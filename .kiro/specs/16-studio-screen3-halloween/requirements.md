# Requirements: 16 studio-screen3-halloween (Phase 4, Screen 3)

Active phase: **Phase 4** (Visual UI and UX). Node family: **F16** (new; F1 to F14 exist in `traceability/PLAN.md`, F15 is dev tooling).
Status: **draft for approval** (Spec Step 1 of 3, updated 2026-12-02 with the user's asset paths and icon decisions). No code is written until the user says "Go".

Reference pictures and assets. The user's Screen 3 files are in `public/asset/screen3/` (**`asset`, no s**) on branch `feat/phase4-screen2-loading`:
- `Halloween Cyber Sandbox UI.png`: the target look of Screen 3.
- `molten_crimson_gold_loop.gif`: the lava animation for the top oval bar.
- The ground image the user will add to the Screen 3 assets: the ground and pumpkin layer along the bottom of the screen.

## 1. Purpose
Redesign Screen 3 (the Studio) so it matches the reference look, has a clean and locked main view, and gains the listed features. The page stays a front-end change. It must not alter the backend API schemas or the auto-fix / crew run loop logic (Phase 4 limit in `build-phases.md`).

## 2. Decisions already made with the user
- AI Chat, Log, Journal (and the other panel buttons) live in the **oval vertical toolbar only**, as round custom-SVG icon buttons, as in the picture. No text buttons anywhere else.
- Exact asset files, used by these paths and no others: `public/asset/screen3/lava-header.gif` (lava bar, 300x110, 9 frames, 187 KB), `public/asset/screen3/pumpkin-ground.png` (1600x575, palette PNG with real transparency, 41 KB), `public/asset/screen3/Skeleton_Warrior.glb` (default skeleton, 367 KB), `public/asset/screen3/Skeleton_Minion.glb` (plain skull, 319 KB, one constant switches to it). Both models have bones for head, spine, chest, hips, legs, and a `Glow` eye material, and no animation clips.
- The skeleton sits (legs bent by rotating bones in code, no animation file is loaded) or stands if that looks wrong; its head and upper body turn toward the cursor.
- "Live application" means static HTML/CSS/JS sites run for real. React/Vite repos stay on the approximate workbench view (no bundler is added).
- Shape changes are written to the source as CSS by fixed rules, with no AI.
- The zip is built by a small in-repo writer, with no new dependency.

## 3. Requirements

### R1 Look, lava bar, colours
- R1.1 The page uses the dark purple-and-black Halloween look of the reference: glowing thin borders, rounded split layout (Sandbox left, tool panel right, dotted divider with a round handle in the middle), and a rounded vertical toolbar on the far right edge.
- R1.2 A wide oval bar spans the very top. It plays the lava animation from the GIF in a continuous seamless loop.
- R1.3 The animation is `lava-header.gif`, used as is (no conversion). It pauses while the tab is hidden and under `prefers-reduced-motion` shows its first frame.
- R1.4 All buttons use a goldish-red palette (defined once as CSS variables, with the exact values taken from the GIF and the picture). Text and icon contrast on them meets WCAG 3:1 for icons and 4.5:1 for text.
- R1.5 Every button and control on Screen 3 has a custom-drawn inline SVG icon. No emoji, no icon font, no image sprites, anywhere on the screen.

### R2 Ground layer, pumpkin, and cursor-following skeleton
- R2.1 The user's ground-and-pumpkin image is its own layer on top of the screen frame, along the bottom. It has `pointer-events: none`, so every click and hover reaches the workspace underneath. A test checks this.
- R2.2 A 3D skeleton (`public/asset/screen3/Skeleton_Warrior.glb`) sits in a bent-leg pose (or stands) at the bottom-right corner. Its head and upper body turn to follow the mouse cursor (touch: follows the last touch point). It never receives pointer events. The legs are posed by bone rotation only; no extra animation file is loaded.
- R2.3 The skeleton's eyes glow brightly, and that light visibly lights the skeleton's own body so the body is clearly readable against the dark background.
- R2.4 It uses the app's one shared WebGL renderer and the existing scene preloader. It is a lazy chunk: if it fails to load, or WebGL is missing, the screen works without it. It stops drawing while the tab is hidden and frees its resources when Screen 3 closes.

### R3 Locked page and cleaned main view
- R3.1 Screen 3 never scrolls: `html`, `body`, and the Studio root are locked to the viewport size (use `100dvh`, `overflow: hidden`), with no page scroll bar at any window size or on phones.
- R3.2 Scrolling exists **only inside pop-up windows** (explanation windows, button menus, code file viewers, AI chat).
- R3.3 These are removed from the main screen: `Saved in browser` (and "Saved in this browser"), `Sample`, `Static site`, `Mode`, `Run type`, `Start AI chat`, `Automation`. No badge, extra bar, or long explanation stays on the main view.
- R3.4 `Back to Start` and `Reset session` leave the main screen and live only in the Settings window (R8).
- R3.5 The top-left of the lava oval holds only **icon buttons with no text**: the **Project** icon (opens the merged Inventory, Coverage, and Project Understanding section, R7) and **one Start/Stop icon**. The Start/Stop icon is a single button: it shows Start (a play shape) when idle, and Stop (a square) with a **progress ring** around it while a run is going (ring = steps done out of total; a slow turning arc while only an AI request is pending; a still arc under reduced motion). Clicking it starts or stops. Hover help says "Start", "Stop", or "Running, 3 of 8".
- R3.6 Anything the removed items used to do (scripts on/off, Page select, layout check, Stop bar behaviour) stays available, but inside pop-ups opened from the toolbar or Settings, never on the main view. The existing Stop behaviour is reached through the Stop icon.

### R4 Hover help
- R4.1 Buttons carry no long text labels.
- R4.2 When the pointer rests on any button or icon for 2 seconds (shown by 3 seconds at the latest), a small pop-up appears beside it with a very short plain-words description (for example "Edit").
- R4.3 The pop-up hides when the pointer leaves, on click, on Escape, and on scroll. Keyboard focus on a button shows the same text after the same delay. Touch uses long-press.
- R4.4 Every icon button also has an `aria-label` with the same text. One shared tooltip component serves the whole screen, with one timer that is cleared on unmount.

### R5 Direct live Sandbox and Compare
- R5.1 The left Sandbox shows the user's running application and nothing else: no bars, mode labels, or text over it. The empty state is the "Sandbox Preview, Your project will appear here" picture from the reference.
- R5.2 Any edit (Edit tools, Lasso, History undo/redo, applied changes) rebuilds and updates the live view right away. The preview stays in the existing locked iframe, with its current safety rules.
- R5.3 A Compare icon button shows the earlier version (the loaded repository, or the version before the last change) and the current version, either **side by side** or **switched** with one click. Both views use the same width and scroll position.
- R5.4 When there are no changes yet, Compare says so in one short line.

### R6 Lasso, automatic shape change, and small pop-up menus
- R6.1 A Lasso tool lets the user draw around any button or block in the live preview. The enclosed element is lifted out (highlighted and selected) so it can be edited.
- R6.2 The user can reshape that element: shape presets (for example round, pill, circle, hexagon, star) and a free-drawn outline. The app's own code turns the choice into CSS (`border-radius` or `clip-path`) and writes it into the practice copy of the real source file by fixed rules, replacing the element's declaration in the background. **No AI is called.**
- R6.3 An element that cannot be matched to one source line stays a Preview Only change, as today, with a short reason.
- R6.4 Every change is one History entry that can be undone and redone.
- R6.5 Clicking an editing tool (such as Fonts, Colour, Size, Shape) opens a **very small pop-up right next to that button**, like the font or tool pop-up in MS Word or MS Paint. It is not a side panel. Fonts lists every available font with a preview of each, and the pop-up scrolls inside itself. It closes on outside click or Escape.

### R7 One merged Project section
- R7.1 Inventory, Coverage, and Project Understanding become **one connected section**, not three. It opens from the **Project icon in the lava bar** (top-left), in the right panel (the grid tab).
- R7.2 The file list shows every collected file with full detail: path, size, language and kind, role, status (read, partly read, skipped), how it was read, its imports and what imports it, and its understanding entry.
- R7.3 It clearly shows **which files were missed and where**: for each missed or partly read file, the path, the folder it sits in, and the exact reason (too large, excluded type, budget reached, read failed, not fetched), plus the repository's totals.
- R7.4 Project Understanding is much more specific to the loaded repository: it names real files, folders, entry points, routes, components, scripts, and dependencies found in it, and links each statement to the files it came from. A generic summary with no file reference is not allowed.
- R7.5 This section is a lazy chunk with its own loading, empty, and error states. Its text uses plain everyday words.

### R8 Settings button and window
A round Settings icon (gear) is the first button on the toolbar. It opens one pop-up with three sections.

**R8.1 Generalized Settings**
- Shows the Repository name.
- **Save** saves all coding and edits so far.
- **Save and Stop**: if automation is running, a pop-up asks whether to stop it. Then it saves everything and downloads a `.zip` of the whole updated repository (original files with the practice-copy changes applied), ready for the user to commit. The zip holds every file PatchBay loaded (with the changes applied) plus a `PATCHBAY_NOT_INCLUDED.txt` listing files that could not be loaded (too large, binary, excluded), because the browser cannot hold files it never fetched.
- **Reset Session**: a pop-up asks "Do you want to save or not?". After the answer it clears everything, deletes all unsaved changes, resets the whole application, and returns to Screen 1.

**R8.2 Sandbox Settings**
- Three custom icon buttons (no emoji): **Phone**, **Tablet**, **Laptop**. Each switches the live application in the Sandbox to that device width and behaviour.
- **Code and Code Files** (replaces the old Source Inspection mode): an organized view of all code files and the code in them. Changes made in this session appear in a branched tree with **dotted lines** to show they are not committed yet.

**R8.3 Studio Settings**
- **Back to Start** returns to Screen 1 without deleting saved work.

### R9 Loading and failure isolation
- R9.1 The shell, lava bar, toolbar, and Sandbox frame load first. Heavy parts (skeleton, Project section, code viewer, Compare, Lasso, Settings, fonts list, AI Chat, Journal) are lazy chunks.
- R9.2 Each lazy part has a small loading state and an error boundary. A failed part shows a short retry message in its own place. It never blanks or crashes Screen 3.

### R10 Resources and safety
- R10.1 Stays within the 4 GB RAM target: one shared WebGL context, one animation loop, no new runtime dependency, assets size-checked with the `check_asset_budget` tool (raster files under 500 KB warn level).
- R10.2 All timers, listeners, `requestAnimationFrame` loops, object URLs, and GPU resources are released on unmount.
- R10.3 No new network call, no key in the browser, no change to the AI adapter, crew run loop, or backend schemas. AI Chat, Log, Journal, History, and Skeleton Crew keep their current behaviour; only their buttons and placement change.
- R10.4 Zip building runs in the browser from data already in memory. Large repositories use the existing byte budgets and report any file left out.

## 4. Sub-phases (each gets its own approval, verify run, and independent review)
| Sub-phase | Covers |
|---|---|
| 3-V1 Look and lock | R1, R2, R3, R4, R9 (shell parts), icon set |
| 3-V2 Sandbox | R5 |
| 3-V3 Tools | R6 |
| 3-V4 Project | R7 |
| 3-V5 Settings | R8 |

## 5. Phase-exit checks for this spec
- Re-run the Phase 2 and Phase 3 verification suites: no functional regression.
- Narrow screen and phone checks: no horizontal overflow, no page scroll.
- Loading, empty, and error states render for every lazy part.
- `npm test`, `tsc --noEmit`, and `vite build` pass. Zero console errors in a browser run.

## 6. Out of scope
New backend endpoints, changes to the crew run or auto-fix logic, a JavaScript bundler for React/Vite repos, committing to Git from the browser, new AI features, and any later-phase work.

## 7. Decisions (answered by the user on 2026-12-02)
1. Old tests that assert removed labels may be updated. Each edit is listed in its task report with the reason.
2. Toolbar icons (all round, custom SVG, no text): Skeleton Crew = a skeleton icon; Log = a notebook; AI Chat = a smiley bot face; History = a clock. Settings = gear, Edit = palette, Save = download, Journal = an open book. The Project icon is not on the toolbar; it is in the lava bar (R3.5).
3. Asset names and folder: see section 2 (`public/asset/screen3/`).
4. A standing or bent-leg sitting pose is fine, as long as the head and upper body follow the cursor and the glowing eyes light the body (R2.3).
5. Keep everything light for a 4 GB RAM laptop (R10.1).

## 8. Notes from reading the assets
- `lava-header.gif` is 300x110 px. A top oval bar is far wider than that, so the picture is stretched about 3 to 4 times. Lava is soft, so this should look acceptable, but it is judged in a browser screenshot. If it looks blurry, the fallback is mirrored tiles side by side, which needs no new file.
- `pumpkin-ground.png` is a 256-colour palette image. Glow gradients can show slight banding. Judged in the browser screenshot too.
- The assets are on `feat/phase4-screen2-loading`, which lacks the merge commit `ec153af` on `main`. The Screen 3 code branch is created from `main` with those four files brought in.

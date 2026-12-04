# Design: 17 skeleton-crew-screen4 (Phase 4, Screen 4, loading screens A and B, Screen 5 link)

Implements `requirements.md` in this folder. Status: **W1 and W2 built (PR #19); W3 to W5 approved** (Spec Step 2 of 3, revised again 2026-12-03: minimal Screen 4, run controls on Screen 5, per-window Stop and Complete, Loading A walks in from the left). Node family **F17**, plan id `P4-S4`.
Everything below was read from `main` at `512cb51`. Items marked **Inspect first** are named in a task and read again before that task edits anything.

## 0. Answers to the open questions
| Q | Answer used | Where it matters |
|---|---|---|
| Q1 | **Approved by the user (2026-12-03):** E1 (area-limited run) and E2 (stop and save keeps the bookmark). W10 may change `useCrewRun.ts` and `useHarness.ts` once it gets its "Go". | 11.1, 11.2, W10 |
| Q2 | With the live Sandbox closed, the run skips page measuring and recipes with its existing plain reasons. It never opens a hidden Sandbox. | 6.3 |
| Q3 | The first skeleton placed starts the run at once (Review mode). | 11.3 |
| Q4 | Loading A and B leap as soon as every part is finished **and** the warrior has reached the middle. There is no 5 s minimum. | 4.4 |
| Q5 | **Closed:** the dark charcoal gradient. `SCREEN4_ASSETS.loadingBg = null`, so no picture is requested. | 4.5 |
| Q6 | After Complete, the window's spiders stay away until the next scan result. The "N left" text stays. | 13.3 |
| Q7 | **Closed:** no control in the painted top frame. Screen 4 has no global Stop / Complete button. | 5, 12 |
| Q8 | **Answered by the user (2026-12-03):** Stop on one window stops only that window; the other lit windows keep working. W10 chooses the mechanism (section 11.4). | 11.4 |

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
- `skeleton`: from W3, `<LazyPart name="Skeleton Crew" load={() => import('./screen4/Screen4')} />`. The chunk is already in memory, because the "Screen 4 code" part of Loading A imported it. There is no Stop bar. The first-live-request notice is drawn next to it, outside the lazy part, only while a request is held (R3.5).
- `domain`: the existing `DomainScreen` page until W11, with the Stop bar. From W3 it also carries the run controls that leave Screen 4 (`CrewControls`, section 15.1). It becomes the lazy `screen5/Screen5` in W11.
- **Fade in:** when the view changes from `loading` to its target, `StudioScreens` shows `.s2-reveal` for 360 ms.
- **Pictures:** after arriving on Screen 4, `releasePictures(4)` closes the decoded pictures, because the page shows them from the HTTP cache.
- **Unmount order (R2.6):** when the view changes, React runs the old screen's unmount cleanups before `TransitionLoading`'s effects start. `TransitionLoading` also waits one animation frame before preparing.

## 3. Return to Studio and Escape (R1.2, R1.3)
- **`screen4/ReturnButton.tsx`:** a hollow round button, transparent inside, with a thin gold ring on hover and focus and the inline `return` icon (an arrow bending left). It is centred in the painted ring through the background map (5.1), and its diameter is `2 x r x s`. It calls `leave(shellActions.backToStudio)`. It is the only fixed control on Screen 4.
- **`leave(fn)`** runs `saveNowInBrowser()` and then `fn()`. Every way off Screens 4 and 5 uses it.
- **`useEscapeToStudio(enabled)`** adds one `keydown` listener on `window` and removes it on unmount. It acts only when:
  - the key is Escape and `!e.defaultPrevented`;
  - the target is not a text field;
  - no `dialog[open]` and no `[role="menu"]` is open;
  - no skeleton is picked.

  The decision is the pure `escapeLeaves({ key, defaultPrevented, targetTag, editable, dialogOpen, menuOpen, picked })`, so it can be tested.

## 4. Loading screens A and B (R2)
### 4.0 Loading A walks in from the left (R2.1)
- `WarriorAssets` gains `enterFrom?: 'left' | 'right'` (default `'right'`, the Screen 2 behaviour).
- With `'left'`, the warrior starts at `stageX = -0.4 x unit`, faces `+PI/2`, and walks right until `stageX >= mid`.
- `useStreetStage` gains `opts.enterFrom` and passes it on. The follow camera starts at the left end (`cam = 0`) instead of `camMax`, and while the warrior is still loading it aims at 0.
- `TransitionLoading` passes `'left'` when the target is Screen 4 (Loading A), and `'right'` for Loading B. Screen 2 passes nothing.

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

## 5. Screen 4 layout (R3): minimal and faithful to the picture
### 5.1 Background map (`src/components/screen4/bgMap.ts`, pure)
- The picture is `BG = { w: 1376, h: 768 }`.
- `bgMap(vw, vh)` returns `{ s, x, y }`:
  - landscape (`vw / vh >= 1.2`): cover fit and centred, so `s = max(vw / 1376, vh / 768)`, `x = (vw - 1376 s) / 2`, and `y = (vh - 768 s) / 2`;
  - narrower windows: `s = vh / 768`, anchored left (`x = 0`, `y = 0`). W14 rearranges the windows for these.
  - **As built in W14:** cover-fit and centred, but the scale is capped so the safe box `SCREEN4_SAFE` (picture (30, 24) to (1376, 768): the Return ring, the preview box, the portal, all four windows with their labels, the watcher, the ground band) always fits, and the picture moves just enough to keep that box on screen.
    - Shaped like the picture (about 1.75:1 to 1.85:1, 16:9 included), this is plain cover.
    - Any other shape shows the whole scene on the dark ground: thin bands at the sides on wider windows (for example 72 to 93 px at 1920 x 960, 1366 x 650 or 1536 x 730), thin bands above and below on 16:10 (35 to 39 px at 1440 x 900 or 1280 x 800), and wide bands on 4:3, portrait and phones. Before W14, cover cut the Return ring off the left edge at 16:10 already.
    - Anchoring left was dropped: at 1024 x 768 cover already cut the Return ring and the card, and anchored left a portrait or phone screen showed only the card and the portal (no window at all).
    - The Return ring keeps a 44 px tap target on small scenes (`.s4-return::before`, kept on screen). Window titles and counts may go down to 9 px; on narrow or portrait screens a count line wraps under its frame.
    - On small scenes the skeleton buttons and tray skulls are never wider than the gap between two bottom slots (25 px on a 375 px phone, 21 px at 320 px), so a tap never lands on the neighbour. Stop and Complete keep a 24 px target.
- `toScreen(m, px, py) = (m.x + px * m.s, m.y + py * m.s)`, and `rectOf(m, r)` maps a picture rect.
- **`useBgMap(root)`:** one `ResizeObserver` on the root (removed on unmount). It writes `--bg-s`, `--bg-x`, and `--bg-y` on the root and keeps the map in a tiny store (`screen4Ui`) for the strands and, later, the 3D scene. Elements use `left: calc(var(--bg-x) + <px> * var(--bg-s))`, so nothing measures the page every frame.
- **Painted frames** (`SCREEN4_FRAMES` in `screen4Limits.ts`, picture pixels, tuned on screenshots):
  - `ret`: centre (65, 61), r 24;
  - `preview`: (140, 296) to (342, 472), radius 14;
  - `portal`: the area under the preview box, (60, 500) to (420, 768);
  - `ground`: y 700 to 768;
  - `watcher`: centre (1290, 70);
  - `topFrame`: (866, 66), r 24, a painting only (Q7).

### 5.2 Layers
```
.s4-root  (fixed, inset 0, 100dvh, overflow hidden, background #0b0b0c)
 |- z0  img.s4-bg       screen4-bg.webp, placed by the map (left/top/width/height from --bg-*)
 |- z1  svg.s4-strands  four silk strands, card -> windows (pointer-events none)
 |- z2  .s4-card        the static preview card inside the painted box (no buttons)
 |- z2  .s4-windows     four window groups, absolutely placed (section 7)
 |- z3  canvas          (W9) the shared WebGL canvas: portal, skeletons, spiders, watcher; pointer-events none
 |- z4  .s4-hits        (W9) one transparent <button> per skeleton
 |- z5  ReturnButton    inside the painted top-left ring
 '- z6  .s4-live        one polite live region; the A14 notice when a request is held (R3.5)
```
- There are no other controls, pop-up buttons, or menus on Screen 4.
- `useScreenLock()` (exported from `StudioLayout.tsx`) locks the page.

## 6. Preview card and strands (R4)
### 6.1 Card (`screen4/PreviewCard.tsx`, data from `src/preview/previewCard.ts`)
- **Building** (`buildPreviewCard(state)`, pure, run once by the Loading A part "Preview card"):
  - when the preview mode is `static` with an entry page (or, before the Sandbox has run, the page the same detection rule finds), it calls `buildStaticPreview` with the `SandboxPanel` input (`effective` from `practiceContent`, the loaded paths, `scripts: false`, and no Preview Only styles). Pictures are not inlined: the builder shows its small placeholders, so the picture bytes stay readable only by the loader, the Sandbox, and the preview builder (the 3B-1 rule);
  - it keeps the HTML only when the build is `ok` and both the page source and the HTML are under 300,000 characters (the source is checked first, so no work is done for an oversized page);
  - it inserts a stricter content policy right after `<head>`: `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:`. The page's own policy stays as well, and the browser applies both, so the stricter one wins: no network request is possible from the card;
  - otherwise it returns the fallback data: the repository name, the entry page title (from `<title>`, else the entry path, else "No start page"), and the file count.
- **The result is kept in memory** in a one-entry cache, keyed by the snapshot id, the applied-change ids, and the chosen page. It is rebuilt only when that key changes, and freed when Screen 4 closes (Loading A builds it again).
- **Drawing:**
  - the iframe is `<iframe sandbox="" srcdoc tabIndex={-1} aria-hidden title="">`, laid out 720 px wide (readable once scaled; tuned on screenshots) with the box's own shape, and scaled with `transform: scale(k)` into the painted box's inner area (inset 7 picture px from the gold border);
  - the wrapper has `overflow: hidden`, the box radius, and `pointer-events: none`;
  - the card's accessible name is "Preview of {repository}" (`role="img"` on the wrapper).
- The fallback is drawn as text in `--s3-text` and `--s3-dim` inside the box. For a component app it uses the detected start page's `<title>`.
- The card never mounts `SandboxPanel`, never publishes `previewHandle` hooks, and runs no layout check.

### 6.2 Strands (`screen4/WebStrands.tsx`)
- One `<svg>` draws one strand per window. Each runs from four anchor points spread down the preview box's right edge to the left end of that window's sill.
- The curve is quadratic with a sag of `0.06 x length`, and has two short cross threads at 35% and 70%.
- **Dim:** `rgba(236, 222, 190, 0.22)` at 1 px.
- **Lit:** `--s3-gold-hi` at 1.4 px, plus a 4 px stroke at 0.2 opacity. There is no SVG filter.
- The paths are pure (`strandPath(from, to)`) and are rebuilt only when the map changes.

### 6.3 Measuring while the live Sandbox is closed (R4.5, Q2)
No change to the run. Screen 5 shows "Open Preview to let the crew measure the page." while `previewHandle.canMeasureNow === null`.

## 7. Windows and counts (R5)
### 7.1 Structure (`screen4/WindowBlock.tsx`)
A window is a group, not one button, because the Stop and Complete buttons cannot sit inside another button:
```
div.s4-win[role=group][data-area][data-lit][aria-label="Frontend window"|"Frontend window, active"]  (placed by the map)
 |- p.s4-win-title          "Frontend" (+ inline SVG flame mark when lit)
 |- button.s4-win-frame     the frame: opens Screen 5 when lit; hint when dim; drop target (W6)
 |    |- span.s4-win-light  the opening (dark when dim, golden radial light when lit)
 |    '- img                window-frame.png, alt=""
 |- div.s4-win-actions      only when lit: [Stop] [Complete] (inline SVG icons + words)
 '- p.s4-win-count          "{n} bugs" | "1 bug" | "No bugs found" | "Scanning" | "No scan result" | state lines
```
- **Placement** (`SCREEN4_WINDOWS` in `screen4Limits.ts`, picture pixels): `{ area, cx, cy, w }` per window, starting with the values in requirement R5.1. The frame is square (`w x w`), as the picture is 512 x 512.
- **The opening:** inset `29.3%` left, `18.6%` top, `29.3%` right, `24.8%` bottom, from the picture's opening at (150, 95) to (362, 385) out of 512.
- **The sill line** (for W9's skeletons and spiders): y = `cy - w/2 + w x 392/512`, from x `cx - w x 0.44` to `cx + w x 0.44`. It is published by the pure `sillOf(window)`.

### 7.2 Look
- **Dim:** the frame has `filter: brightness(0.45) saturate(0.7)`, the opening is `#0d0d10`, and the title is `--s3-dim`.
- **Lit:**
  - the frame has `filter: drop-shadow(0 0 16px rgba(255, 186, 72, 0.7)) drop-shadow(0 0 3px rgba(255, 214, 140, 0.9))`, so the halo follows the wood's outline;
  - the opening is `radial-gradient(#ffe9a8, #ffc24a 55%, #b86414)`;
  - the title is `--s3-gold-hi`, with the flame mark.
- **Hover lift (R5.7):** `.s4-win[data-lit='true']:hover` and `:focus-within` get `transform: translateY(-6px)`, a slightly wider halo (`drop-shadow(0 0 24px ...)`), and the actions fade in (`opacity` 0 to 1, `visibility`). The transition is `transform 180ms ease-out, filter 180ms ease-out, opacity 140ms`. With `prefers-reduced-motion: reduce` there is no transform and no transition, and only the halo changes. With `@media (hover: none)` the actions are always visible on lit windows.
- **Actions:** two small rounded buttons on the frame's top edge, `rgba(10, 10, 12, 0.78)` with a 1 px `--s3-line-hi` border and `--s3-text` words. Stop uses the existing `stop` icon and Complete uses the existing `check` icon, both inline SVG.
- **Text** has `text-shadow: 0 1px 3px #000, 0 0 8px #000`, so the labels read on the bright web strands. W4 measures the contrast on screenshots.

### 7.3 Data
- **Counts** come from `src/engine/areaBugs.ts` (pure, reads only): `areaBugCounts(findings, files)`, `securityFindingIds`, `findingsInAreas`, `spiderCount`, and `spiderCounts`. A finding counts in every area in its `areas` list (as Screen 5's table lists it). The result is cached once per input change (`windowData`), and the Loading A part "Window data" fills the cache.
- **Measured from the picture** (alpha channel): the opening is x 152 to 359 and y 97 to 383, and the sill plank's top is y 411, spanning x 35 to 477 (of 512).
- **Security matching** lives in `src/config/securityMatch.ts`, as in requirement R5.5. `isSecurityFile(path, labels)` splits the path on `/`, `.`, `-`, and `_`, and matches case-insensitively.
- **Count line:** the pure `windowLine({ scanStatus, count, state })` turns the state into words. The state is `null`, `'waiting'`, `'stopped'`, `'pending'`, or `{ complete, left }`.
- **Lit:** `litAreas` comes from the assignment store (W6). In W4 and W5 Screen 4 has no assignments yet, so every window is dim in the live app. The lit look and the hover controls are checked on a static-markup page in the browser (section 19).
- **Click:** a lit frame calls `leave(() => shellActions.openDomain(area))`. A dim frame announces "Place a skeleton here first" in the live region and shows it as hover help.
- **Stop and Complete** call `onStop(area)` and `onComplete(area)`. W10 connects them (section 12).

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

- **W7 as built:** the URL modifier (`fbxTextureUrl` in `crewPrep.ts`) maps every picture name the FBX carries to a 1 x 1 SVG data URL, and the fur is loaded once on its own and set on the one material, so the FBX never requests a file. The model has 28 bones and 942 triangles. The Phong material is kept (shininess 38). The watcher sits at picture (1278, 104), 132 px across, rotated (1.2, 0, -0.7, `ZXY`).

### 8.2 Crawling on the sills (`src/three/spiderMotion.ts`, pure)
- `sillCrawl(state, dt, sill)`: the position moves along the sill line between `sill.x0 + margin` and `sill.x1 - margin` at 18 to 30 px/s (seeded per spider, scaled by the map).
  - At an end the spider plays `idle` for 0.4 to 0.9 s, turns 180 degrees over 0.35 s, then plays `walk` again.
  - The `walk` time scale matches the speed, so the feet do not slide.
- Several spiders on one sill start spread out, with seeded starting points and directions.
- The spider lies on the sill top, tilted about +0.45 rad toward the viewer, so its back and legs read from the front.
- Tiny spider size is about 26 px across at map scale 1.
- The state is plain numbers, with no allocation per step. Tests step it with fixed `dt`.

- **W8 and W9 as built:** `startCrawl(sill, index, count, seed)` and `stepCrawl(state, sill, dt)` with a 10 px margin. Tiny spiders are 44 px at map scale 1, tilted 0.95 rad, and drawn at z +46.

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

- **W7 as built:** the flame picture is a 32 x 64 `DataTexture` made as a pixel array (`textures.ts`, no canvas, so Node tests can check it). Three flames per spider: the centre flame is 0.36 x the tiny size and the side flames 0.28 x.

### 8.4 Count rule (R6.3)
`spiderCount(bugs) = bugs <= 0 ? 0 : Math.min(8, 1 + Math.floor(Math.log2(bugs)))`, in `areaBugs.ts`. The sum over the windows is capped at `tinyTotal` (32): when the sum is over the cap, each window keeps `floor(cap x share)`, at least 1 when it has bugs.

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

- **W7 and W9 as built:** parts without positions are skipped. The spiral is a 128 x 128 `DataTexture` made as a pixel array (`textures.ts`). The portal stands at picture centre x 228, foot y 716, 330 px wide, yaw 0.78, pitch 0.12, at z -70. The emergence path is `PORTAL_PATH` in model units: door (0, 1.52, -0.82), step (0, 1.4, 0.55), ground (0, 0, 3.35).

### 9.2 Bloom controller (`src/three/bloomControl.ts`)
- **Pure timeline:** `bloomWanted({ msSinceShown, landed, emergeVisit, reduced })` returns `emergeVisit && !reduced && msSinceShown >= 1000 && landed < 4`.
- **`createBloom(renderer, scene, camera)`:**
  - it builds `EffectComposer(renderer, new WebGLRenderTarget(64, 64, { type: UnsignedByteType }))`, `RenderPass`, `UnrealBloomPass(new Vector2(32, 32), 0.85, 0.4, 0.62)`, and `OutputPass`;
  - during Loading A ("3D shaders" part) it renders once with `renderToScreen = false` to compile every bloom program, then keeps the composer at 64 x 64. Its memory is tiny.
- **`on(w, h)`:** sets the pixel ratio to 1, `composer.setSize(w, h)`, and the bloom resolution to `w/2 x h/2`.
- **`off()`:** sets `composer.setSize(1, 1)` and restores the pixel ratio. Once the fourth skeleton has landed, `dispose()` frees every render target and pass. On a 1920 x 1080 screen: 2 x 8.3 MB composer targets + about 4 MB of bloom mips, about 21 MB, for about 3.4 s.
- **Frame:** `bloomOn ? composer.render(dt) : renderer.render(scene, camera)`. The canvas stays transparent over the CSS background, because RenderPass clears to alpha 0 and the bloom composite writes alpha from brightness. W9 checks this on a screenshot.

- **W7 and W9 as built:** the handle has `render(w, h)`, `warm()`, `dispose()` and `disposed`; there is no separate `on` / `off`. The scene sets pixel ratio 1 while bloom is on and restores it after. The bloom is disposed for good once four have landed, or on the first frame of a visit without emergence or with reduced motion. The layer writes `data-bloom` (`on` / `off`) and `data-landed` on `.s4-3d`, and removes both on dispose. The composer is set to pixel ratio 1 when it is made (it would otherwise copy the Loading screen's ratio). Dispose frees every pass (OutputPass included). The handle names its renderer, and a scene on a newer renderer (after a lost context) drops it.

### 9.3 Skeleton kit (`src/three/crewKit.ts`)
- The source is the parsed warrior. Four copies are made with `SkeletonUtils.clone` and share geometry, materials, and texture.
- **Clips:**
  - from `Rig_Medium_General.glb`: `Idle_A`, `Idle_B`, `Interact`, `Throw`, `Hit_A`, `Hit_B`;
  - from `Rig_Medium_MovementBasic.glb` (Screen 4 only): `Walking_A`, `Jump_Start`, `Jump_Idle`, `Jump_Land`;
  - the rigs' meshes are disposed as soon as the clips are read.
- The head and chest bones are found by name, as in `studioSkeleton.ts`.
- The height is `clamp(80, 132 x mapScale, 170)` px.

- **W7 and W9 as built:** the height is 116 picture px x map scale; skeletons walk at 140 px/s. The eyes mesh `Skeleton_Warrior_Eyes` gets `emissiveIntensity` 1.4 once on its shared material.

### 9.4 Screen space (`src/three/crewSceneLayout.ts`, pure)
- One `PerspectiveCamera` with fov 30 sits at `d = (H / 2) / tan(15°)`, so the plane z = 0 shows W x H CSS pixels.
- `toWorld(px, py) = (px - W/2, H/2 - py, 0)`, used together with the background map.
- Depths:
  - the portal at z = -40, so it is behind the skeletons;
  - the skeletons at z = +40;
  - the sill spiders at z = +46, in front of the skeletons' feet on the same sill;
  - the watcher at z = +20.

- **W9 as built:** `pictureToWorld` and `worldToPicture` go through the background map, so a picture point at z 0 shows exactly where the CSS layers put it.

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
- **Placement (R8.4):** the skeleton walks under the window, then jumps (`Jump_Start`, a parabola, `Jump_Land`) onto the sill. Sill slots for one to four skeletons sit at `[-0.27, -0.09, 0.09, 0.27] x frame width`. On the sill it plays `Idle_B`.
- **Returning from Screen 5 (R7.7):** the assigned skeletons start in `onSill` and the others in `standing`. There is no emergence and no bloom.
- **Reduced motion (R7.9):** every state ends at once in its final pose.

- **W8 as built:** phases `hidden`, `door`, `step`, `stairs`, `walk`, `idle`, `climb`, `sill`, `drop`, `drag`. `stepDirector` takes the picked index and returns `landed`. The emergence plays only when Loading A came from Studio (`screen4Ui.arrivedFrom`, set in Loading A's `onDark` and cleared once the scene starts).

### 9.6 Input: DOM hit targets (R8, R15.2)
- `.s4-hits` holds four `<button>`s, "Skeleton 1" to "Skeleton 4", with a state description.
- Each frame, the scene projects each skeleton's feet and head and writes `transform`, `width`, and `height` on that skeleton's button directly.
- **Drag:** `pointerdown` with pointer capture; a move over 6 px starts the drag; the drop is tested against the window rects (from the map); `pointercancel` sends the skeleton back.
- **Tap:** a release without a drag toggles the pick, which draws a gold ring under the feet as a flat ring mesh.
- **Keyboard:** Enter or Space picks or places, and Escape cancels.
- **Send back:** a long press (500 ms) or the context-menu key opens `AnchoredMenu` with "Send back".
- All actions go through the assignment store (section 10).

### 9.7 Scene loop (`src/three/crewScene.ts`, `createCrewScene(host, kits, mode)`)
- **Lease:** `acquireRenderer('s4-canvas', onRevoke)`. The pixel ratio is `min(devicePixelRatio, 1.25)`, or 1 on small or coarse-pointer screens and while bloom is on.
- **Lights:** one hemisphere light, a warm key light from the top-left, a cool rim light from behind, and one violet point light at the vortex (intensity follows the vortex glow). There are no shadows.
- **Loop:** at most 30 frames a second. It does not draw while `document.hidden` is true (and, on Screen 5, while the Preview pop-up is open), and it restarts with `last = 0`.
- **Each frame:**
  - mixers advance only for skeletons and crawling or fighting spiders;
  - the watcher is skipped;
  - the vortex map rotation and the flames advance;
  - the hit buttons are moved.
- **Context loss:** the loop stops, and the next frame takes a new lease. After a second failure the scene reports `lost`, and the screen shows the skull tray (section 14).
- **Dispose:** cancel the rAF and remove every listener; stop and uncache the mixers; dispose each kit (skeleton, spider, portal, flames, bloom) once; release the lease.
- **Dev check:** the `scene_memory` log line records `renderer.info.memory` before and after.

- **W9 as built:**
  - a lost context (or another screen taking the canvas) ends the scene at once and the screen shows the skull tray; there is no second lease attempt;
  - the 3D layer is `.s4-3d` (z 3), between the windows and the skeleton buttons (z 4). Stop and Complete are z 6, so the windows layer has no z-index and a hovered window lifts with `margin-top` (a transform would trap the controls under the 3D layer). A sill skeleton's button carries `data-area`, and hovering it keeps its window's controls showing;
  - `scenePrep.onReleaseScreen(4, …)` lets `releaseScreen(4)` free a kit nobody took;
  - the lights live in `crewLights.ts`. The "3D shaders" step compiles with the same five lights and ACES tone mapping (then gives Loading its tone mapping back), so Screen 4's programs are ready;
  - `crewSceneEffect.ts` owns the kit while Screen 4 starts. A start that throws frees the kit it took, and `createCrewScene` releases its lease. A screen gone before the kit is taken frees it one task later, unless another Screen 4 (React StrictMode's second run) took it;
  - the emergence runs on time on screen (drawn frames only), so a hidden tab does not bunch the skeletons up. Turning reduced motion on midway sends every skeleton straight to its final place;
  - while another skeleton is picked, a tap on a sill skeleton places the picked one on that window. Keyboard focus on a sill skeleton shows the window's Stop and Complete as hover does. The lift and the fade there apply only without reduced motion;
  - the `scene_memory` line is logged in development builds only.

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
- Functions (W6 builds `assign`, `sendBack`, `pick`, `cancelPick`, `countOn`, `litAreas`, and `onWindow`; W10 adds `markPending`, `clearPending`, and `complete`). `sendBack` is refused with "Stop the run first" only for the **last** skeleton on a window the run covers.
- **W6 as built:** the store state is `{ place, picked }`. `pending`, `autoStart`, `completed`, and `consent` arrive with W10 and W13. The app store, its actions, and the save hook live in `src/hooks/useCrewAssign.ts`. Slot positions and the drop test live in `src/components/screen4/crewSlots.ts`. One input component (`SkeletonHits`) serves both the skull tray and the 3D scene. Send back is by drag off, by picking and then clicking the bare picture, or with Delete or Backspace (no extra menu on Screen 4).
- A refusal returns `{ state, reason }`, where the state is the same object.

### 10.2 Saving (`src/store/crewAssignStorage.ts`)
- The key is `patchbay.crew4.v1`: `{ version: 1, repoKey, place }`, a strict zod object with a 300 ms debounce.
- A record with a different `repoKey` is ignored.
- The key is added to `clearAllSession` and `SAVED_PARTS` ("Skeleton places on Screen 4").

## 11. Automation only on lit windows (R9, E1 and E2, approved)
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
  - when no run is active and the scan is done, it starts `{ mode: 'review', codeConsent, areas: activeAreas }`;
  - while a run is active, the area waits (`pending`);
  - while the scan is running, the area waits until the scan finishes.
- `activeAreas` = the lit areas that are not stopped and not complete.
- When a run reaches `finished`, the waiting areas start a new run.
- When a run reaches `stopped` through the Screen 5 menu or the Run panel, `autoStart` is set to false.
- A manual Start on Screen 5 uses a wrapped `CrewRunLive` that adds `areas: activeAreas`.

### 11.4 Stop and Complete on one window (R11.2, R11.3)
- **`stopWindow(area)`** (Q8: only that window stops; the other lit windows keep working):
  1. mark `area` as `stopped` in the assignment store;
  2. if the active run covers only `area`, call the plain `harness.stop()`;
  3. if the run also covers other lit windows, their work must go on. W10 first reads the crew loop again (**Inspect first**) and chooses between:
     - (a) within E1: skip the stopped area's remaining items as the loop reaches them (an `areas` filter that the loop reads per item);
     - (b) a new exception E3, put to the user before any code: a `dropArea(area)` action that marks that area's waiting items skipped.

     Restarting the run for the other windows is not used, because it would visibly interrupt them (a new measure and audit).

     **Chosen by the user (2026-12-03): (a).** No exception E3.
- **`completeWindow(area)`:** runs `stopWindow(area)`, then `complete([area], counts, scanRef)`, then the Screen 4 victory for that window (13.2).
- Both are pure transitions plus one effect, tested with the existing fake crew deps.

### 11.5 W10 as built
- **The controller (`useCrewRun.ts`):**
  - `StartOptions.areas` scopes the queue with `findingsInAreas`. Each finding counts in every window it belongs to, as the window counts do, so a run for Security includes findings in security-sensitive files.
  - `StartOptions.areasNow()` is read before each item. An item none of whose windows is still wanted is skipped with the new note `skippedWindowStopped` ("Skipped: this window was stopped."). The map from finding to windows is `windowsOfFindings` in `areaBugs.ts`. The Design item counts as Frontend.
  - A throwing `areasNow` keeps the item.
  - `stop({ keepBookmark: true })` writes a fresh bookmark, then stops without clearing it, and logs "Run {id} stopped and saved."
- **The window state lives in its own memory-only store** (`src/store/areaCrew.ts`, `areaCrewStore`), not in `AssignState`, so the saved skeleton places and their load stay as W6 built them. Its fields are `stopped`, `completed`, `done`, `pending`, `autoStart`, `runAreas` and `runId`.
- **`attachAreaCrew` (`src/hooks/useAreaCrew.ts`, mounted once in `App` through `useAreaCrew`):**
  - **When a run starts:**
    - it starts a Review run for the wanted windows when no run is active and the start gate (`crewStartState`) is open;
    - the start waits one microtask, so placements made in the same moment share one run, and the previous run's last update is never mistaken for a free controller;
    - runs it starts get no code-lines consent, so no code goes to the AI from Screen 4.
  - **When a run ends:**
    - a finished run marks its windows `done`, and they do not start again until a skeleton is placed on them again (no loop of runs);
    - a stop from outside Screen 4 (the Stop bar, the stop command, the Run panel) turns automation off until the next placement;
    - stopping the last window keeps automation on.
  - **Stop on one window:**
    - when the stopped window is the run's last, the harness's plain Stop;
    - otherwise its items are skipped as the loop reaches them;
    - if the current item belongs only to stopped windows and waits for Approve or Apply, it is rejected with the existing reject actions, so the other windows are not held up.
  - **Complete:** Stop on that window, then `completed[area] = { left, scanRef }`. The Screen 4 victory and the unassignment come with W13.
  - **The harness:** its `start crew` goes through `areaCrewActions.start`, which scopes the run to the wanted windows, or runs the whole project when none is lit (as before).
- **The windows (`WindowBlock`):**
  - `data-mode="stopped"`: a banked ember light, a stop mark, and only Complete.
  - `data-mode="complete"`: a quiet charcoal opening, a check mark, no controls, no lift.
  - Lines: "Stopped", "Complete, N left", "Waiting for the current run", and "Waiting for you: open this window".
  - Screen 4 announces each Stop and Complete in its live region, true to what happened: "The other windows keep working." only when they do.
- **After the review (2026-12-03):**
  - **Starts:**
    - a start while a run is active goes straight to the crew (which refuses) and leaves the running run's tracking alone;
    - a refused start puts the tracking back as it was;
    - an explicit start (the `start crew` command, Screen 5) also takes lit windows whose run finished, but never a stopped or complete one; with every lit window stopped or complete it is refused with a plain reason;
    - Screen 5's own Start makes its window live again;
    - Resume run goes through the area crew, so a resumed run is limited to the lit windows and tracked.
  - **Stopping:**
    - a stopped window's item that was still being worked on is rejected when it reaches Approve or Apply (the check runs on every store change), so the other windows are never held up;
    - an item whose windows cannot be told is kept;
    - a window with no skeleton left also leaves the current run, so sending back the skeleton of a stopped window never puts it back.
  - **Stop and Save:** the bookmark is written when the stop takes effect, after any in-flight Autopilot change has settled. The keep flag also holds when a plain stop is already on its way.
  - **No automatic start while the Edit panel is open:** the layout store is watched, and the run starts when the panel closes.
  - **Detach** cancels a start that was about to happen.

## 12. Stop and Complete controls (R11)
- **Screen 4:** only the per-window Stop and Complete (7.1, 11.4). There is no menu and no global button.
- **Screen 5** (W11): `screen5/StopMenu.tsx`, a translucent round `IconButton` (new `stopMenu` icon) in the top-right corner. It opens `AnchoredMenu role="menu"` with three items:
  1. **Stop and Save Automation:** `crew.stop({ keepBookmark: true })`, then `saveNowInBrowser()`;
  2. **Normal Stop:** `harness.stop()`;
  3. **Complete:** stop, then `complete([area])`, then the Screen 5 victory.
- Items 1 and 2 are `aria-disabled` with the hint "No run is active" when no run is active.

## 13. Victory (R10.7, R12)
### 13.1 On Screen 5
1. The enemy and the tiny spiders play `die` (1.33 s) and then shrink to 0 over 0.4 s.
2. The skeletons play `Interact`, then `Idle_B`.
3. The app calls `complete([area])`, then `leave(() => shellActions.backToSkeleton([area]))`.

As built in W12 (`src/components/screen5/victoryFlow.ts`): the screen decides when to win and the scene only animates. Complete from the menu, or the area moving from `fighting` or `standoff` to `cleared` while the screen is open (watched in React, so it works without 3D and while the Preview is open), starts one victory flow; a second start changes nothing. At 2.4 s the scene says `victoryDone`; the flow completes the window (if the menu did not already) and leaves through Loading A with the plain `backToSkeleton()`, once. Without 3D it leaves at once, and a 6 s timer (cleared on unmount) leaves if the scene never answers. A Stop is never a win: a stopped run, or items skipped with `skippedStopped` or `skippedWindowStopped`, never make the area `cleared`. The `view.victory` hand-off (`backToSkeleton([area])`) is not in W12: its only reader is Screen 4's victory (`consumeVictory`, W13), and `shellView.ts` / `useShell.ts` are outside W12's scope. W13 adds both ends together.

### 13.2 On Screen 4 (Complete on a window, or arriving with `view.victory`)
For that window only:
1. **Step out:** each skeleton on the sill walks 0.15 x frame width toward the front edge of the sill (`Walking_A`, 0.4 s).
2. **Stand on the window:** each straightens with `Idle_B` for 0.6 s, with the spine straight, the arms down, and the head turned down toward the ground (pitch -0.35 rad, chest 35% of it).
3. **Jump down:** 0.25 s apart, `Jump_Start` (0.25 s), then `Jump_Idle` along a parabola from the sill to the ground in front of the window, then `Jump_Land` (0.3 s).
4. **As each one lands:** the window's sill spiders play `die`, their flames shrink to 0 over 0.3 s, and they are removed.
5. **The window** turns dim with the `check` icon, "Complete", and "N left".
6. **The skeletons** are unassigned (`sendBack`, allowed because the run no longer covers the area) and walk to their bottom-centre slots.

Then `consumeVictory()` clears the flag when the victory came from Screen 5.

As built in W13:
- **Signal:** `backToSkeleton(view, [area])` puts `victory` on the Screen 4 view; it rides through Loading A inside `to`. Screen 4 reads it once on mount (`victoryOf`), starts each window's victory, and calls `consumeVictory()` at once. The session record saves only `{ screen: 'skeleton' }`, so a refresh never replays it. The plain Back button on Screen 5 sends no victory.
- **Controller** (`src/components/screen4/victory4.ts`): one app-wide object, so React StrictMode's second mount cannot cut a victory short.
  - It waits up to 2.5 s for the 3D scene, which starts a moment after Screen 4 mounts.
  - Without 3D, with reduced motion, or if the scene never reports (6 s), every skeleton is sent back at once. A scene that ends (lost context, leaving the screen) sends back the rest.
  - A skeleton the user moved to another window meanwhile is left alone.
  - `crewSceneEffect` reports only real handle changes, so StrictMode's first mount never ends a victory.
- **Moves** (`skeletonDirector.ts`, `SCREEN4_3D.victory`):
  - Step out toward the camera by 0.15 x the frame width and down by 0.035 x onto the sill lip (`Walking_A`, 0.4 s).
  - Stand (`Idle_B`, 0.6 s) with the head eased to a pitch of -0.35 (chest 35%).
  - Then each jumps in id order, 0.25 s apart, onto **its own bottom slot** (`Jump_Start`, `Jump_Idle` on a 26 px arc, `Jump_Land`; 1 s straight down, up to 1.5 s sideways). Landing on their own slots means nobody lands on another skeleton or walks through one; landing under the window made them cross on the way home.
  - It reports the landing for one frame; the screen sends it back.
- **Spiders:** each landing kills its share of that sill's spiders (`ceil(alive / pending)`; the last landing kills the rest). They play `die` (1.33 s), their flames burn out in 0.3 s, and they shrink over 0.4 s. Each window now has its own eight spider slots, so one sill clearing never moves the spiders on the others.
- **The window:** a complete window keeps `data-mode="complete"`, the check and "Complete, N left" after its skeletons leave (`data-lit="false"`, dimmed).
- **Q6:** `spidersShown` hides a completed window's spiders while its scan is the one it was completed on, except while its victory runs.

### 13.3 Spiders after Complete (Q6)
A completed window shows no spiders while `completed[area].scanRef === state.scan.result`.

## 14. Failure and fallback (R13)
| Failure | What the user sees |
|---|---|
| No WebGL, the lease lost twice, or the skeleton model skipped | Four `<button>`s with the inline `skull` icon at the bottom centre (`.s4-tray`), with the same pick, drag, and keyboard handling. No portal and no spiders; the background, windows, counts, and strands stay. |
| Portal skipped | No portal and no bloom. The skeletons appear at the bottom centre (no emergence). |
| Spider model or fur skipped | No spiders. The counts stay. |
| A clip set skipped | The skeletons appear in place, using `Idle_A` if present, or the bind pose. |
| Preview card build failed | The fallback card (6.1). |
| A Screen 4 or 5 chunk failed | The `LazyPart` error boundary with "Return to Studio". |
Every case writes one log line with a plain reason (`screen4_fallback`, `portal_skipped`, `spider_skipped`, ...).

## 15. Screen 5 (R10)
### 15.1 Layout (`src/components/screen5/Screen5.tsx`, W11), and the controls moved in W3
- **W3 (before the new Screen 5 exists):** `CrewControls` (new, `src/components/CrewControls.tsx`) holds the scan status line, the area map with its links, the worker slots and Start Crew, the first-live-request notice, the Run panel, and What was checked. These are the parts of today's `LiveScreen4` that are not already on Screen 5. `SkeletonCrewScreen` keeps using it, so its older tests still pass, and the existing `DomainScreen` renders it under its own content when given `live.crew`. With the command bar, narration, and approval card already on Screen 5, every R17 row is reachable there.
- **W11:**
```
.s5-root (fixed, inset 0, 100dvh, overflow hidden, Screen 3 gradient, no lava bar, no toolbar)
 |- top row: [Return to Studio] [Back to Skeleton Crew]   title "{Area}"   [Preview] [StopMenu]
 |- .s5-arena  (left, 62% width; narrow: top 45%) : canvas host for the fight scene
 '- .s5-side   (right, 38%; narrow: below) : scrolls inside itself; every R10.2 control
```
- **Preview** opens `PopupWindow size="wide"` holding `<SandboxPanel variant="stage" />`. Closing it unmounts the Sandbox, and the scene pauses while it is open.
- The scan starts on open (F10.5).
- With no skeleton on this area, the arena shows the spider alone and the text "No skeleton is working here".

- **W11 as built:**
  - **Top row:** pill buttons with an inline icon and words ("Return to Studio", "Back to Skeleton Crew", "Preview"), plus the round translucent menu button (`stopMenu` icon, a stop square beside three menu lines).
  - **The side panel:** it holds `LiveScreen5` from `DomainScreen.tsx`, with the approval card moved to its pop-up and the crew narration placed between the Run panel and What was checked. Its plain controls get the Screen 3 palette under `.s5-root`.
  - **Pop-ups and the menu** portal into the screen's own `.s3-layer`, so they get the same tokens. They open only after the first render.
  - **The approval pop-up:** it opens by itself for a proposal whose finding counts in this window. Closing it only hides it, and a button in the side panel shows it again.
  - **The Stop / Complete menu:**
    - `AnchoredMenu` holds a `role="menu"` list of `menuitem` buttons; a disabled item has `aria-disabled` and its hint (`aria-describedby`);
    - arrow keys, Home and End move between the items; Escape is claimed, so it never also leaves the screen; focus goes to the first usable item one frame after opening;
    - Complete uses the per-window Complete (F17.10), so the other windows keep working, then goes back to Skeleton Crew (the victory comes with W12);
    - Complete is disabled with "No skeleton is working here" when this area has no skeleton (R11.5).
  - **Escape** returns to the Studio unless a pop-up, the menu or a text field takes it.
  - **After the review:**
    - Stop and Save needs an active crew run; Normal Stop is also enabled for another run or a waiting AI request (the old Stop bar's rule);
    - a proposal that arrives while you type waits behind the side panel's button instead of taking the focus;
    - the area map's links save before leaving;
    - with the Preview closed, the side panel says "Open Preview to let the crew measure the page." (design 6.3), because visual fixes need the live Sandbox.
  - **A start from the Run panel** goes through `areaCrewActions.start`.
  - **The arena** shows who works here and the window's state line until W12 adds the fight.
  - **Layout:** columns of 62% and 38%, with 47% for the side panel on landscape screens 901 to 1240 px wide. A side panel narrower than 520 px gets a compact findings table (a container query). Table cells wrap only between whole words.
  - **Removed:** the Stop bar (`HarnessBar`) is gone from `StudioLayout`; the new Screen 5 is the lazy part "Domain Debugging"; Loading B has the "Screen 5 code" part.

### 15.2 Fight scene (W12, `src/three/fightScene.ts`)
- The enemy is the FBX spider at 2.2 x the skeleton height in length, at the centre. The skeletons of this area stand on an arc of radius 2.55 in front of it, facing it: `0°` for one, `±14°` for two, `-40°, 0°, 40°` for three, `[-40°, -14°, 14°, 40°]` for four. Up to 8 tiny burning spiders (0.42 x, 3 flames each) crawl on a ring of radius 2.15 behind it, from 118° to its mirror, so none stands between the enemy and the skeletons.
- **Floor:** one unlit disc of radius 3.7 (`makeFloorTexture`: dark, with a thin ember rim).
- **Camera:** fov 30, straight from the front (`orbitDeg: 0`; a side orbit let the skeletons hide the enemy), raised to 0.62 x the distance, looking at `(0, 0.15, 0.55)`. `fightCameraDistance(aspect)` keeps a 5.5 x 3.1 box in view at every arena shape.
- **Lights:** the shared crew rig (the programs were compiled with it): the violet light as a rim behind the enemy at `(0, 1.6, -2.6)`, the warm fill from above the camera at `(0, 3.4, 2.4)`.
- **Kit:** crewPrep's Screen 5 slot, filled by Loading B's parts `s5-skeleton` ("Skeleton model"), `s5-moves` ("Fight moves", the General rig only), `s5-spider` ("Spider and fur") and `s5-shaders` ("3D shaders"). No portal, no bloom; a Screen 4 bloom left in the kit is freed at once.
- **Runtime:** one lease `s5-canvas`, at most 30 frames a second, pixel ratio at most 1.25, nothing drawn while the Preview pop-up is open or the tab is hidden. The scene writes `data-fight` (the phase) and `data-victory="on"` on its host, and clears both on dispose. A lost context or a revoked lease ends the scene; the arena keeps its words.
- **Draw budget:** four skeletons, the enemy, 8 tiny spiders, 1 flame mesh, and 1 floor stay under 100 calls and 200,000 triangles (checked in `tests/screen5Fight.test.tsx`).
- **Development only:** `?fightDemo` keeps the fight on, counts a kept bug every 6 s and shows 8 tiny spiders, so the moves can be checked without a live AI run. It sits behind `import.meta.env.DEV` and is not in the production build.

### 15.3 Fight director (`src/three/fightDirector.ts`, pure)
- `fightPhase` (as built; `won` is named `cleared`):
  - `cleared`: every item of this area in the run is finished (kept, undone, rejected, skipped, or failed), none was skipped by a Stop, and the run was not stopped;
  - `fighting`: the current item is `working`, counts in this area, and the status is measuring, auditing, or running;
  - `standoff`: a run is active but waiting, paused, or on another area;
  - `idle`: no run, a stopped run, or a finished run that did not clear this area.
- The timings are in `FIGHT_TIMES`: skeleton attacks 1.6 to 2.4 s apart (the first at 0.6 s), the spider every 2.5 s, its blow lands 0.35 s later, `die` 1.33 s, shrink 0.4 s, `Idle_B` at 1.1 s, victory done at 2.4 s.
- **While fighting:**
  - the skeletons attack every 1.6 to 2.4 s (`Throw` or `Interact`);
  - the spider answers every 2.5 s with `attack1`, `attack2`, or `dodge`, and the target skeleton plays `Hit_A` or `Hit_B`;
  - the same seed gives the same moves.
- **When an item is kept:** the spider plays `hit`, and one tiny spider plays `die` and is removed (its flames burn out over 0.3 s).
- **Victory** (Complete from the menu, or this area cleared while you watch): 13.1. With reduced motion there are no attacks and the victory ends at once.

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
- **As built in W14:** `src/three/budgetCheck.ts`, called by both scenes behind `import.meta.env.DEV`. It warns once on the first frame over 100 draw calls or 200,000 triangles, and logs the numbers once at 3 s of drawn time. Frames drawn through the bloom composer (the emergence on Screen 4) are not measured: the composer's passes reset `renderer.info`. Every asset path, including the shared skeleton model and both rigs, is in `SCREEN4_ASSETS` (R14.8).
- **Peak memory at a loading screen:** the loading warrior plus one screen's kits. The leaving screen's kits are already freed.
- **No new dependency:** `FBXLoader`, `SkeletonUtils`, `BufferGeometryUtils`, `EffectComposer`, `RenderPass`, `UnrealBloomPass`, and `OutputPass` come from `three/examples/jsm`. They are dynamic imports only, so the main bundle does not grow by more than 15 KB gzip (checked in W15).

## 17. Accessibility (R15)
- Every control is a real `<button>` with a name and the outline `2px solid var(--s3-gold-hi)`.
- The canvases are `aria-hidden` and take no pointer events.
- One polite live region per screen speaks fixed phrases.
- One `matchMedia('(prefers-reduced-motion: reduce)')` listener per screen sets `reduced` on the scene, the bloom, and the flames, and is removed on unmount.
- The window titles and counts use `--s3-text` (`#f7e6b4`) with a dark text shadow on the web picture. W4 checks the contrast against the brightest web strands behind each label.
- **As built in W14:** `tests/screen4A11y.test.tsx` checks the names, the decorative 3D layers, the one live region, the gold focus outlines, every transition under reduced motion, the reduced-motion listener in each scene, and 4.5:1 for the labels over a pure white strand. On phones (560 px wide or less) Screen 5's top pills become 44 px icon buttons; their words stay in the button as its name.

## 18. Files
**W1 and W2 (built, PR #19):** listed in `tasks.md`.

**W3 to W5 (this "Go")**
- **New:**
  - `src/components/screen4/{Screen4,ReturnButton,WindowBlock,PreviewCard,WebStrands}.tsx`;
  - `src/components/screen4/{bgMap,leave,useEscapeToStudio,screen4Ui}.ts`;
  - `src/components/CrewControls.tsx`;
  - `src/engine/areaBugs.ts`, `src/config/securityMatch.ts`, `src/preview/previewCard.ts`;
  - tests `tests/screen4Shell.test.tsx`, `tests/scenePrepTasks.test.ts`, `tests/areaBugs.test.ts`, `tests/windowBlock.test.tsx`, `tests/previewCard.test.tsx`.
- **Changed:**
  - `src/components/StudioLayout.tsx` (lazy Screen 4, no Stop bar on Screen 4, the notice beside it, `crew` passed to Screen 5, `useScreenLock` exported);
  - `src/components/SkeletonCrewScreen.tsx` (uses `CrewControls`) and `src/components/DomainScreen.tsx` (renders `CrewControls`; the stale line no longer says "Open Skeleton Crew");
  - `src/three/scenePrep.ts` (`task` parts: Screen 4 code, window data, preview card);
  - `src/config/screen4Limits.ts` (frames, windows), `src/styles/screen4.css`;
  - `src/components/screen3/icons.tsx` (the `return` icon);
  - `src/components/screen2/{warriorScene,useStreetStage}.ts` and `src/components/loading/TransitionLoading.tsx` (Loading A walks in from the left).
- **Tests edited because their behaviour moved** (each listed in the report): `crewUi`, `crewRunUi`, `crewNoticeOnSkeleton`, and `harnessUi`. The run controls and the Stop bar are now looked for on Screen 5.

**Untouched:** `api/*`, the AI adapter, `src/types/contracts.ts`, the scan engine, the Skillbook, `useCrewRun.ts`, Screen 1, and Screen 3.

## 19. Test strategy
- **Node only:** pure modules are tested with fixed `dt`, seeds, and fake clocks. UI is tested with `renderToStaticMarkup` and source-text checks. No DOM library is added.
- **W1 and W2:** as built (see `tasks.md`).
- **W3:**
  - the map maths and frame placement;
  - Escape rules (`escapeLeaves`);
  - Screen 4 markup: only the Return button, the card, the windows, and the strands; no Crew, Preview, approval, Stop / Complete, Resume, narration, or What was checked;
  - every R17 row present on Screen 5;
  - `task` parts: done, skipped with a reason, timed out;
  - Loading A walks in from the left (source check plus the pure start position).
- **W4:**
  - counts and the Security union;
  - the `spiderCount` table;
  - window markup when dim and lit (name, flame mark, actions only when lit, count lines);
  - the CSS rules for the lift, reduced motion, and `hover: none`.
- **W5:**
  - the card build (stricter policy inserted, the size limit, the fallback);
  - `iframe sandbox=""`, no `SandboxPanel` on Screen 4, and strand paths.
- **Browser (Playwright, headless Chromium):**
  - the live Screen 4 at 1376 x 768, 1920 x 1080, and 1280 x 720 (frames aligned, card in the box, windows staggered, nothing scrolls);
  - a static-markup page of lit windows with the built CSS, to see the halo, the hover lift, and the Stop and Complete controls, because lit windows need W6's assignments in the live app;
  - Loading A walking in from the left;
  - console errors.

## 20. Risks
| Risk | Mitigation |
|---|---|
| Moving the Screen 2 loop changes Screen 2 | Its finish rule is pinned by tests first. The DOM loop is moved without edits, and a Screen 2 screenshot is compared. |
| Portal merge: mixed attributes (`COLOR_0`, missing `uv`, non-indexed parts) | The steps in 9.1 make the attributes uniform before `mergeGeometries`. W7 tests that the result is 5 meshes, with the triangle total unchanged. |
| Bloom on a transparent canvas loses alpha or darkens the picture | `OutputPass` keeps alpha, and the bloom composite writes alpha from brightness. W9 compares screenshots with bloom on and off. If it fails, bloom is limited to a box around the portal with a scissor test. |
| FBX texture name points to another file | The URL modifier maps any requested image to `spider_fur.png`. |
| 33 skinned spiders cost CPU | Mixers run at 30 fps only for crawling spiders, the watcher never updates, and each spider is 942 triangles. W9 measures the frame time in the browser. |
| The painted frames move if the picture is replaced | All frame positions are in one config table. |

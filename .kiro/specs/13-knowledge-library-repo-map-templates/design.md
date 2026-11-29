# Design: 13 Knowledge Library, Repo Map, and Visual Templates (Phase 3, Sub-phase 3B-2)

Implements `requirements.md` in this folder. Plan id `P3B2-LIBRARY-MAP`. Active product phase: Phase 3, Sub-phase 3B-2. Where this text and the built code differ, the built code wins and the difference is written in "F13 as built".

## 1. Decisions already made

| Decision | Source |
|---|---|
| About 25 to 30 recipes, organised project type, pattern, bug, fix; 0 AI tokens to look up; wired into AI Chat (3A) and the crew run (3B-3) | Your request 2026-11-29 |
| Repo Map in plain JavaScript, no heavy parser, no new dependency | Your request; `PHASE_3B_IMPLEMENTATION_PLAN.md` |
| 10 templates as plain data, applied by the AI, verified by the 3B-1 Visual Linter, undone automatically if anything gets worse | Your request |
| PatchBay's own screens stay black and white; no animation | `build-phases.md` |
| After a refresh the "Let the AI read code lines" tick stays off | Your note, 2026-11-29 |
| Deep Audit gets the Repo Map and up to 2 recipes (tick required); `act` gets neither | Your update, 2026-11-29 |
| Library as language-split JSON packs (`html`, `css`, `javascript`, `servers`, `python`), lazy-loaded in the browser, language lock and trigger rules, automatic validation test, 40 to 50 starter recipes, Python included | Your update, 2026-11-29 |
| Python names in the map (top-level `def` and `class`, line patterns, no parser) | Your answer Q5 |
| Answers Q1 to Q8 | `requirements.md` section 6 |
| Spec folder `13-knowledge-library-repo-map-templates`, task ids `W1` to `W8`, nodes `F13.1` to `F13.8` | This spec |

## 2. Phase 3 compliance and lightweight-architecture audit

| Rule | How 3B-2 meets it |
|---|---|
| Phase boundary | Only 3B-2 is built. No redesign of PatchBay, no Phase 4 styling. |
| `AI_MODE=mock` works | Library lookup, the offline recipe fold, the Repo Map, and the template data all work in mock. The mock assistant ignores them and stays deterministic. A design upgrade item is skipped in mock (the same fixed reason as every AI item). |
| 3-attempt cap | Unchanged. A design item uses the same AI stage. |
| Free tier | No new service. At most 2 recipes (600 characters each) and a map of at most 3,000 characters per request, inside the existing 12,000-character prompt cap. A full Deep Audit window (6 KiB) plus the full map plus two recipes is about 100 characters over the cap, so for `audit` the prompt builder cuts the map and recipes before the window (requirements R4.4); audit timeouts do not grow. |
| 4 GB RAM | The browser loads only the packs for languages present in the opened project (about 6 to 20 KB of text per pack for the starter set); a larger library later stays lazy and capped (2 MiB in all). Templates are about 12 KB. The map reads at most 40 KB of each of at most 200 files, one file at a time, and keeps only short names. Nothing is cached beyond one call. |
| No new dependency | Runtime dependencies stay `acorn`, `react`, `react-dom`, `zod`. |
| No new storage key | Proved by the existing static test and a new one. |
| Procedural: no code until "Go" | This is the spec only. |

Lightweight check (plain words): the library and the templates are **data**, not features that run. The map builder is two pure functions. The one new screen element is a select box and a fold. The only larger change is one more queue item kind (`design`), which reuses the 3B-3 AI stage, keep-or-undo, Autopilot, bookmark, and Undo this run.

## 3. The Knowledge Library

### 3.1 Shape: JSON packs, language lock, triggers

```
src/skillbook/library/packs/
  html.json  css.json  javascript.json  servers.json  python.json     (starter files; more can be dropped in)
  index.ts                                                            (the pack list: name -> loader)
```
A pack file:
```
{ "pack": "python", "version": 1, "entries": [ LibraryEntry, ... ] }

LibraryEntry
  id         lib.<projectType>.<pattern>.<bug>        unique across all packs
  projectType 'static-page' | 'interactive-page' | 'small-server' | 'python-app'
  pattern    'layout' | 'text-and-colour' | 'page-structure' | 'startup-order' | 'code-mistakes' | 'events'
             | 'data-and-storage' | 'safety' | 'secrets-and-input' | 'syntax-and-indentation'
             | 'imports-and-types' | 'web-framework'
  bug        short plain name
  level      'basic' | 'intermediate'
  title      3..80 chars
  signs      <= 200      how to recognise it
  fix        <= 420      the recipe, at most one tiny before and after example
  check      <= 160      how to test that it worked
  languages  1..2 of 'html' | 'css' | 'javascript' | 'python'          <- the language lock
  triggers   { skillIds: string[], keywords: string[], patterns: string[] }   at least one list non-empty
  keywords   1..10       ranking and offline search
  related    <= 3 ids
```
The schema is a strict `zod` object (the same style as the playbook), kept in `librarySchema.ts`. `renderEntry(e)` gives the one text the AI and the screen use (`Title (project type, pattern). Signs: ... Fix: ... Check: ...`), at most 600 characters, cut on a sentence edge.

**Pack and lock consistency** (checked by the validation test): each pack may only hold entries whose `languages` are inside its allowed set.

| Pack | Allowed `languages` in its entries |
|---|---|
| `html` | `html` |
| `css` | `css`, `html` (layout findings point at the page) |
| `javascript` | `javascript`, `html` (inline scripts) |
| `servers` | `javascript`, `python` |
| `python` | `python` |

A new pack file needs a row in `PACK_RULES` (in `libraryPacks.ts`, the one small code table: name, allowed languages, and the file languages that make the browser load it). Entries added to an existing pack need no code change.

**Loading.** `packs/index.ts` has one loader per file: `html: () => import('./html.json')`, and so on. The browser calls `loadPacks(packsForPaths(paths))`, which fetches only the needed chunks (Vite splits each JSON into its own file) and keeps them in a module-level map. `packsForPaths`: `html` if any `.html/.htm`; `css` if any `.css` or any `.html`; `javascript` if any `.js .mjs .cjs .jsx .ts .tsx` or any `.html` with a script; `servers` if any `.js` family or `.py`; `python` if any `.py`. (`.html` alone loads `html`, `css`, and `javascript`, because pages hold styles and scripts; a project of only `.py` files loads `python` and `servers`.) The server (`liveAssistant`) loads every pack once, using static imports in `libraryServer.ts`, so the live engine can pick synchronously; this module is imported only by the live engine.

### 3.2 The 47 starter entries (titles; the texts are written in W2)

**`html.json` (7)** `static-page`, language `html`

| Id ending | Level | Triggers |
|---|---|---|
| `page-structure.unclosed-tag` | basic | skill `scan.frontend.html-structure` |
| `page-structure.duplicate-id` | basic | skill `scan.frontend.html-id-duplicate` |
| `page-structure.image-missing-alt` | basic | skill `scan.frontend.img-alt` |
| `page-structure.button-without-name` | basic | skill `scan.frontend.button-name` |
| `page-structure.link-new-tab-no-noopener` | basic | skill `scan.security.target-blank` |
| `layout.missing-viewport-meta` (the phone shows a tiny desktop page) | basic | keywords `viewport`, `mobile`, `tiny` |
| `page-structure.input-without-label` (a form field with no label) | basic | keywords `label`, `form`, `input`; pattern `<input` |

**`css.json` (8)** `static-page`, languages `css` and `html`

| Id ending | Level | Triggers |
|---|---|---|
| `layout.fixed-width-overflow` | basic | skill `scan.frontend.layout-overflow` |
| `layout.image-too-wide` | basic | skill `scan.frontend.media-unsized` |
| `layout.overlapping-elements` | intermediate | skill `scan.frontend.layout-overlap` |
| `layout.fixed-height-clips-text` | basic | keywords `clipped`, `cut`, `height`; pattern `overflow:hidden` |
| `text-and-colour.low-contrast-text` | basic | skill `scan.frontend.contrast` |
| `text-and-colour.text-too-small` | basic | skill `scan.frontend.text-small` |
| `text-and-colour.tap-target-too-small` | basic | skill `scan.frontend.tap-target` |
| `page-structure.css-missing-brace` | basic | skill `scan.frontend.css-braces`, `scan.frontend.css-possible-invalid` |

**`javascript.json` (12)** `interactive-page`, languages `javascript` (and `html` where scripts live in pages)

| Id ending | Level | Triggers |
|---|---|---|
| `code-mistakes.syntax-mistake` | basic | skills `scan.frontend.js-syntax`, `scan.frontend.balance`; keywords `unexpected`, `syntaxerror` |
| `startup-order.script-runs-before-page` | intermediate | keywords `null`, `loaded`; pattern `<script` |
| `startup-order.query-selector-returns-null` | basic | patterns `querySelector(`, `getElementById(`; keywords `null` |
| `code-mistakes.loose-equality-comparison` | basic | patterns ` == `, ` != ` |
| `code-mistakes.forgot-await` | intermediate | patterns `fetch(`, `async `; keywords `promise` |
| `events.listener-never-removed` | intermediate | skill `scan.frontend.listener-cleanup` |
| `data-and-storage.fetch-without-ok-check` | intermediate | skill `scan.api.fetch-no-ok-check` |
| `data-and-storage.json-parse-crash` | intermediate | patterns `JSON.parse(`, `localStorage`; keyword `json` |
| `safety.innerhtml-with-user-text` | intermediate | skill `scan.security.dangerous-html`; pattern `innerHTML` |
| `safety.eval-on-text` | basic | skill `scan.security.eval`; pattern `eval(` |
| `code-mistakes.undefined-property-read` ("cannot read properties of undefined") | basic | keywords `undefined`, `cannot`, `properties` |
| `code-mistakes.off-by-one-loop` | basic | patterns `<= arr.length`, `<= items.length`, `<= list.length`; keyword `off-by-one` |

**`servers.json` (6)** `small-server`, languages `javascript` and `python` where marked

| Id ending | Level | Languages | Triggers |
|---|---|---|---|
| `secrets-and-input.hardcoded-secret` | basic | javascript, python | skills `scan.security.hardcoded-secret`, `scan.security.env-file` |
| `secrets-and-input.input-not-validated` | intermediate | javascript, python | skill `scan.backend.input-validation` |
| `secrets-and-input.sql-built-from-text` | intermediate | javascript, python | skill `scan.backend.sql-concat` |
| `secrets-and-input.error-leaks-details` | basic | javascript, python | skill `scan.backend.error-leak` |
| `safety.cors-wildcard` | basic | javascript, python | skill `scan.security.cors-wildcard` |
| `code-mistakes.route-never-answers` (a handler that forgets to reply, so the request hangs) | intermediate | javascript | patterns `app.get(`, `router.post(`; keywords `hangs`, `timeout`, `pending` |

**`python.json` (14)** `python-app`, language `python`

| Id ending | Level | Triggers |
|---|---|---|
| `syntax-and-indentation.missing-colon` | basic | patterns `SyntaxError`, `expected ':'`; keywords `colon` |
| `syntax-and-indentation.indentation-error` | basic | patterns `IndentationError`, `unexpected indent`, `expected an indented block` |
| `syntax-and-indentation.tabs-and-spaces-mixed` | basic | patterns `TabError`, `inconsistent use of tabs` |
| `imports-and-types.module-not-found` | basic | patterns `ModuleNotFoundError`, `No module named` |
| `imports-and-types.circular-import` | intermediate | patterns `circular import`, `partially initialized module` |
| `imports-and-types.str-int-concat` | basic | patterns `can only concatenate str`, `unsupported operand type` |
| `imports-and-types.none-attribute` | basic | patterns `'NoneType' object`, `NoneType`; keyword `none` |
| `imports-and-types.keyerror-on-dict` | basic | patterns `KeyError`; keyword `keyerror` |
| `imports-and-types.mutable-default-argument` | intermediate | patterns `=[])`, `={})`, `=[],`, `={},` |
| `web-framework.flask-debug-in-production` | basic | patterns `debug=True`, `app.run(` |
| `web-framework.flask-view-returns-nothing` | basic | patterns `@app.route(`, `view function did not return a valid response` |
| `web-framework.fastapi-body-needs-model` | intermediate | patterns `@app.post(`, `422`, `Unprocessable`; keyword `fastapi` |
| `web-framework.fastapi-blocking-call-in-async` | intermediate | patterns `async def`, `time.sleep(`, `requests.get(` |
| `secrets-and-input.python-sql-format-string` | intermediate | patterns `execute(f"`, `execute("%`, `.format(`; skill `scan.backend.sql-concat` |

Totals: html 7, css 8, javascript 12, servers 6, python 14 = **47** (inside the 40 to 50 target). 23 are tied to a scan skill; the other 24 are found by keywords or literal patterns. Skills left without an entry on purpose (they stay served by the playbook lesson cards): `html-attr-missing`, `route-mismatch`, `no-auth-limit`, `insecure-url`, and the AI-found-bug skill.

### 3.3 Writing rules (checked by the validation test)
Plain English. `signs` starts with what you can see or the error text. `fix` has at most one before and one after line, in a short example that contains none of `<data`, `</data`, `[REDACTED`, or anything `containsSecret` flags. A fix never starts with "always". The word "fixed" is not used as a promise. The entry says "usually" or "often" where the fix depends on the project. Python examples use 4-space indentation and never contain a tab.

### 3.4 Retrieval (`libraryLookup.ts`)

```
pickEntries({ skillId?, instruction, paths, windowText? }) -> LibraryEntry[]    // 0..2, deterministic
  langs = set of languageOfPath(p) for p in paths            // empty -> return []   (fail closed)
  for each loaded entry e with e.languages ∩ langs != ∅:      // the language lock
      score = 100 if skillId in e.triggers.skillIds
            + 10 per e.triggers.patterns text found in (instruction + "\n" + windowText)
            + 3  per e.triggers.keywords word among questionWords(instruction)
      keep if score > 0
  sort by score desc, then id asc; take 2
```
Pattern search is `String.prototype.includes` on text capped at 8 KiB (the question is at most 2,000 characters and the window at most 6 KiB). `questionWords` is imported from `cardPicker.ts`. The project-type guess of the first draft is dropped: the lock and triggers are stricter and simpler.

For the **false-match matrix** test: for every entry and for each of the four file languages, a request with an on-topic question and a path of that language is built; the entry may match **only** when the language is in its lock. A second matrix feeds each entry's own patterns inside a file of every other language and expects no match.

### 3.5 Wiring
- **Offline:** `FindingDetail.tsx` renders `LibraryRecipe`, which calls `useLibraryPacks(paths)` (a small hook with a module cache) and then `entriesForSkillAndPath(skillId, path)`.
- **Server (AI Chat, crew, Deep Audit):** `liveAssistant.ts` calls `pickEntries({ skillId: request.skillId, instruction, paths: request.selectedPaths, windowText: join of sourceContext contents })` for `explain`, `review_finding`, `suggest_change`, and `audit` (not `act`), then passes the result to `buildPrompt`. `buildPrompt` renders `LIBRARY:\n<data name="library">\n[id] text\n</data>` after `CARDS`, applies `neutral()`, and adds the rule sentence to `SYSTEM_TEXT` (a test pins the new text).
- **Consent for audit:** `buildAuditRequest` already needs the content, and the audit starts only with the tick; the pick uses the window text the request already carries. No new consent path is added, and a test proves that an audit request without sent code lines (no `sourceContext`) gets no recipe from a code pattern and no map.
- Cut order (`buildPrompt`): snippets (largest first), second library entry, second card, repo map lines from the end, refuse. **For `audit`: repo map lines from the end, second recipe, first recipe, then the window, then refuse** (the window is what the audit reads).
- **Mock:** `mockAssistant.ts` is not changed. A test compares mock output with and without the library module present.
- The crew's AI stage (`crewAiStage.ts`) is not changed for recipes: it already sends `skillId` and `selectedPaths`.

## 4. The Repo Map ("Capsule")

### 4.1 Idea
Aider's repo map lists, for each file, the most important names, so the model sees the shape of the project without the files. PatchBay keeps that idea, but uses what it already built: the connection map (imports, loads, routes, calls) gives the lines between files; a small new reader adds names. No parser, no tags database, no ranking graph library.

### 4.2 The name reader (`src/engine/repoMap/readNames.ts`)
- Input: a path and its text (at most 40 KB read; the rest ignored). Output: `{ names: string[], extra: {...} }`.
- JavaScript family: `maskJs(src)` (existing, from `sourceScan.ts`) blanks comments and string contents. On the masked text, anchored patterns run once each with a global scan (linear time, no nested quantifiers; each pattern is tested on a 100 KB minified single-line fixture): `\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)`, `\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\(|[A-Za-z_$][\w$]*\s*=>)`, `\bclass\s+([A-Za-z_$][\w$]*)`. In `.jsx` and `.tsx` files names starting with a capital letter are listed first (components). First 8 distinct names in order of appearance; a name longer than 40 characters is dropped.
- HTML: `<title>` text (letters, digits, spaces, `-:.,&'` only, at most 60), the first 6 `id="..."` values that match `[A-Za-z][\w-]{0,39}`, counts of `<script` and `<link ... stylesheet`. Reads from the text with simple anchored patterns on a comment-masked copy.
- CSS: rule count (a count of `{` outside comments, capped at 999) and the first 6 `.class` names.
- Python (`.py`): `maskPy` (existing, from `sourceScanPy.ts`) blanks comments and triple-quoted strings; then one line pattern runs on lines that start in column 0: `^(?:async[ \t]+)?def[ \t]+([A-Za-z_][A-Za-z0-9_]*)` and `^class[ \t]+([A-Za-z_][A-Za-z0-9_]*)`. Methods, nested functions, and decorators are not listed. A name starting with an underscore is listed after the others. First 8 distinct names.
- Everything else: nothing.
- A name is kept only if `[A-Za-z0-9_$.-]+` and not `containsSecret`.

### 4.3 The builder (`src/engine/repoMap/buildRepoMap.ts`)
Input: `{ files: FileUnderstanding[], edges: Edge[], paths: string[] (focus), contentOf(path), loadStatusOf(path) }`. Output `{ text, files, omitted, chars, note? }`.

Line per file (example):
```
REPO MAP v1 (7 files)
index.html [frontend] -> css/app.css, js/app.js; ids: app, save; scripts 1
js/app.js [frontend] -> js/util.js; calls GET /api/items; names: init, render, onSave
server/routes.js [backend] route GET /api/items, POST /api/items; names: getItems, addItem
css/app.css [frontend] rules 24; classes: card, btn
README.md [documentation]
... and 2 more files
```
- The label word is the first of the file's existing labels from the understanding result (`frontend`, `backend`, `shared`, `api_data`, `assets`, `configuration`, `tests`, `documentation`, `infrastructure`, `unknown`); a file with no result shows `unknown`.
- Targets are edge `targetPath`s (imports, loads), at most 4 per line, then `+N`. Routes and calls come from `defines_route` and `calls_api` edges (`target` is already an address, never a value). `calls_external` shows only the host word, not the full address. `reads_config` shows the variable **name** only. Names use the reader.
- Order: focus files, their one-hop neighbours, entry pages (`.html`), files by edge count (high to low), then path order. Lines are added until `maxChars` or `maxFiles` is reached; the remainder becomes `... and N more files`.
- A file that is not loaded gets its line with `unread`. Python files get imports and routes from edges and their top-level `def` and `class` names.
- Pure; no clock, no randomness. Determinism test: shuffled input gives identical text.
- Safety: the final text is checked with `containsSecret`; on a hit, nothing is built and `note` says "The outline was not made because it looked like it contained a secret."

### 4.4 Wiring
- `contextEngine.ts` `ContextInput` gains `repoMap?: { build: () => RepoMapResult } | undefined`, a lazy builder supplied by the caller; `buildContext` calls it **only when `includeContent` is true and there is a snapshot file**, and puts the text in `BuiltContext.repoMap` and a note in `notes`. The caller (`useAssistant.ts`, the one place that already passes `edges`) supplies the builder from `understanding.result` and the practice-copy `contentOf`.
- `aiAssistant.ts` `buildLiveRequest` copies `repoMap` into the request (never into `mock` requests? it copies in both; mock validation accepts it).
- `contracts.ts`: `AIRequestSchema` + `repoMap: z.string().min(1).max(3200).optional()` and `templateId` (section 6). `aiValidate.ts`: task rule, prefix rule, `containsSecret`, and no `<data` text.
- `promptBuilder.ts`: block `REPO MAP:\n<data name="repomap">\n...\n</data>` after `CONNECTIONS` (before `SNIPPETS`), for `explain`, `review_finding`, `suggest_change`, and `audit`.
- **Deep Audit:** `crewAuditStage.ts` builds the prebuilt request with `buildAuditRequest`; the stage gets a `repoMapFor(path)` function from the controller (built from the same understanding result and practice copy, focus = the chunk's file) and passes it to `buildAuditRequest`, which adds it to the request before `validateAIRequest`. The stage adds a map only when the run's code-lines consent is on (it always is when an audit runs; a test proves it). The audit instruction sentences do not change. Cut by whole lines from the end (never below the first line and the focus lines).
- `aiCache.ts`: `repoMap=<fingerprint>` added to the key only when present (same pattern as `measured`).
- The crew's AI stage gets the map for free because it goes through the same `assistant.send` with `includeContent: true`.
- The notes shown to the user: "A short outline of the project (N files, M characters) was included." or "No outline was included: <fixed reason>."

### 4.5 Size claim, and how it is tested
Test on the three bundled samples (`src/data/sampleRepos.ts`): `map.chars <= 3000`; for samples whose loaded code text is over 6,000 characters, `map.chars <= 0.4 * codeChars`. If a sample breaks the 40% rule, the test reports the numbers and the task stops (the claim "far fewer tokens" is then restated honestly in the report). Tokens are not measured exactly; characters are the stated unit (about 4 characters per token is a rough guide and labelled as such).

## 5. Templates

### 5.1 The 10 templates and their first palettes
All pairs were computed on 2026-11-29 with the WCAG contrast formula (the same one as `colors.ts`). W6 re-checks them with the real function and may adjust a value only to make a test pass, never to weaken a rule.

| Id | Style | Mood | font | button | bg | text | primary / onPrimary | Gradient (from, to) |
|---|---|---|---|---|---|---|---|---|
| `tpl.clean-light` | modern | Calm, plain, lots of white space | system-sans | rounded | #ffffff | #1a1d21 | #1f5fbf / #ffffff | #e8f0fb, #f4f6f8 |
| `tpl.midnight` | modern | Dark, low glare, soft blue | system-sans | rounded | #12151c | #eef1f6 | #7aa8ff / #0b0f18 | #12151c, #1f2a44 |
| `tpl.sunset` | modern | Warm, friendly, orange to pink | system-rounded | pill | #fffaf5 | #2b1d16 | #b8430e / #ffffff | #ffe3c8, #ffc9d4 |
| `tpl.ocean` | modern | Fresh, blue and clear | system-sans | rounded | #f5fbfd | #0e2a36 | #0b6b8a / #ffffff | #d6f0f8, #c7e3f7 |
| `tpl.pastel` | modern | Soft purple and sky | system-rounded | pill | #fdfbff | #2a2438 | #6a4fb3 / #ffffff | #f3e8ff, #e3f2fd |
| `tpl.classic-serif` | classic | Newspaper, serif, deep red | system-serif | square | #fbf9f4 | #1e1a14 | #7a1f1f / #ffffff | #f1ede2, #e6dfcd |
| `tpl.paper` | classic | Warm paper, green ink | system-serif | square | #f6f1e4 | #2a2418 | #2f5d3a / #ffffff | #ece5d2, #e2d9bf |
| `tpl.mono` | classic | Typewriter, black and white | system-mono | square | #ffffff | #111111 | #111111 / #ffffff | #f2f2f2, #e6e6e6 |
| `tpl.forest` | classic | Natural, quiet green | system-serif | rounded | #f7faf5 | #14261a | #276b3a / #ffffff | #d9ead2, #e8f0e3 |
| `tpl.bold` | classic | Poster, black on gold, heavy headings | system-sans | square (weight 700) | #fffdf2 | #0d0d0d | #0d0d0d / #ffd400 | #ffd400, #ffe766 |

Measured results of this first pass: every `text` on `bg` ratio is 13.7 or more, `muted` on `bg` 6.5 or more, `onPrimary` on `primary` 5.5 or more, `primary` on `bg` 5.3 or more, and `text` on both gradient ends and their average 10.9 or more. `surface`, `muted`, `accent`, `border`, radius, spacing, layout numbers, and `notes` are chosen in W6 under the same rules; W6 adds `accent` on `bg` at least 3:1 to the contrast test.

Fonts: `system-sans` = `system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`; `system-serif` = `Georgia, "Times New Roman", serif`; `system-mono` = `ui-monospace, "SF Mono", Consolas, monospace`; `system-rounded` = `ui-rounded, "Hiragino Maru Gothic ProN", "Segoe UI", system-ui, sans-serif`. Fixed strings in one file; a template stores only the key.

### 5.2 `templateCss(t)` (`src/skillbook/templates/templateCss.ts`)
Builds a string of this shape (every value validated: colours by `^#[0-9a-f]{6}$`, numbers by integer range, font by key, shape by key):
```
:root{--pb-bg:#ffffff;--pb-surface:#f4f6f8;--pb-text:#1a1d21;--pb-muted:#4a5560;--pb-primary:#1f5fbf;--pb-on-primary:#ffffff;--pb-accent:#...;--pb-border:#...;--pb-radius:8px;--pb-space:8px;--pb-font:system-ui,...}
body{margin:0;background:var(--pb-bg);color:var(--pb-text);font-family:var(--pb-font);line-height:1.5}
h1,h2,h3{line-height:1.2}
small{color:var(--pb-muted)}
a:not([class]){color:var(--pb-primary)}
button:not([class]){font:inherit;min-height:44px;padding:0 calc(var(--pb-space)*2);background:var(--pb-primary);color:var(--pb-on-primary);border:0;font-weight:500;border-radius:var(--pb-radius)}
input:not([class]),select:not([class]),textarea:not([class]){font:inherit;min-height:44px;padding:0 var(--pb-space);border:1px solid var(--pb-border);border-radius:var(--pb-radius);background:var(--pb-surface);color:var(--pb-text)}
.pb-hero{background:linear-gradient(135deg,#e8f0fb,#f4f6f8);padding:calc(var(--pb-space)*4)}
```
One rule per line, at most 30 lines and 1,800 characters. `shape` changes `border-radius` of `button` (`0`, `var(--pb-radius)`, `999px`). No `url(`, no `@import`, no `expression(`, no quote, no backslash, no angle bracket, no `;` inside a value. A fuzz test builds CSS from random valid templates and checks these rules, and a second test runs the output through the 3B-1 CSS check (`cssCheck`) and expects no brace or invalid-rule finding.

The server uses `templateCss` and `notes` and the `layout` fields to write the `TEMPLATE` block (at most 1,400 characters in the prompt: the CSS, then one line with `maxWidth`, columns, and button placement).

## 6. Design upgrade in the crew run (R9)

### 6.1 Where it fits in 3B-3 (read from the built code)
- `crewQueue.ts` has `CrewStage = 'fix' | 'recipe' | 'ai'` and `CrewOrigin = 'scan' | 'measured' | 'ai'`. The queue builder works from findings; a design item is **not a finding**. So the builder takes a new optional input `design?: { templateId, targetPath }` and appends one item of `stage: 'ai'`, `origin: 'design'`, `skillId: 'scan.frontend.design-upgrade'` (a **new** skill entry in `scanSkills.ts` with `kind: 'measured'`, `fix: 'guided'`, never shown as a scan finding; added so every lookup that expects a skill id keeps working and a lesson card exists), after all other items.
- `crewAiStage.ts` `requestOnce` builds the request from a `Finding`. For a design item it takes a second path: instruction from a fixed table, `selectedPaths: [targetPath]`, `includeContent: true`, `templateId`, `measured` unset, `queueOwned: true`. The rest (attempt cap 3, rate limit waits, notice, consent, mock skip) is shared code.
- `runVerify.ts` `decideKeep` takes a `KeepItem` with `origin: 'scan' | 'measured' | 'ai'`. For `design` the item carries `origin: 'design'` and a rule: kept only if for every problem kind the count after is not higher than before at all three widths, **and** the file's re-scan gains no new finding. The existing "worse width", "new problem", "timeout" reasons and phrases are reused. A design item that cannot be measured is never kept by Autopilot (`review_required`).
- `crewRunLimits.ts` is unchanged (the design item is one of the 15 AI items).
- The run bookmark's item-id check gains the pattern `^design:tpl\.[a-z-]{3,20}$` and a membership check against the 10 known ids. A run bookmark with any other design id is refused.
- Undo this run, Review, Autopilot cap, Stop, wait-and-resume all treat the item as any other AI item. **These behaviours are not re-written; tests prove them for the design item.**
- **I have read these files only in part.** W7 starts by reading `crewQueue.ts`, `crewAiStage.ts`, `runVerify.ts`, `useCrewRun.ts`, `crewRunState.ts`, `runStorage.ts`, and `CrewRunPanel.tsx` in full and writes the exact edit list into the task note before editing. If any needed change falls outside design 7.2, that is a stop condition (tasks.md).

### 6.2 Target file
`designTarget(state)` (pure): preview entry page `E` (plain `.html`, loaded, not truncated); `C` = first `loads` edge from `E` to a `.css` path that is loaded and not truncated; target is `C` if present and its text fits one window (at most 6 KiB), else `E` if its text fits, else `none` (the item is listed Guided with the fixed reason "The page is too large for a one-file design upgrade."). The window shown to the AI is the **end** of a CSS file (so a new block is appended last and wins over earlier element rules) or the head of an HTML page.

### 6.3 Prompt block `TEMPLATE`
```
TEMPLATE:
<data name="template">
Name: Ocean (modern). Mood: Fresh, blue and clear.
CSS to add:
:root{...}
body{...}
...
Layout: max width 960px, 2 columns on desktop, 1 on phones, buttons full width on phones.
</data>
```
Rules appended to the answer kinds for a template request: add or replace **one** block of CSS using only the template's values; keep the page's words, links, structure, and scripts; at most 3 edits; stay inside the shown lines; element rules only (body, headings, links, buttons, form fields), not class names the page already uses.

### 6.4 Honest limits (also shown on screen)
- Base look only. A class you wrote yourself keeps its own colours. The linter may then find a contrast problem between your class colours and the template, and the change is undone.
- One file. A project that sets colours in several files is changed only partly.
- Taste is not measured. "No new layout problem" is not "it looks good".
- Pictures and fonts of the page are not changed; no font or picture is ever loaded for a template.

## 7. Files

### 7.1 New
| File | Purpose |
|---|---|
| `src/config/knowledgeLimits.ts` | All 3B-2 numbers (R10). |
| `src/skillbook/library/librarySchema.ts`, `libraryPacks.ts` (pack rules, `languageOfPath`, `packsForPaths`), `loadPacks.ts` (lazy client loader and cache), `libraryServer.ts` (static imports for the server), `libraryLookup.ts`, `renderEntry.ts`, `index.ts` | Schema, pack rules, lazy loading, lookup, rendering. |
| `src/skillbook/library/packs/html.json`, `css.json`, `javascript.json`, `servers.json`, `python.json`, `index.ts` | The 47 starter recipes as JSON, and the loader list. |
| `src/hooks/useLibraryPacks.ts` | Loads the packs that the opened project needs, for the offline fold. |
| `src/skillbook/templates/templateSchema.ts`, `templates.ts`, `templateCss.ts`, `fonts.ts`, `index.ts` | Template data, schema, CSS builder, font table. |
| `src/engine/repoMap/readNames.ts`, `buildRepoMap.ts`, `index.ts` | Name reader and map builder. |
| `src/engine/designTarget.ts` | Target file rule for the design item (pure). |
| `src/components/LibraryRecipe.tsx` | The offline "Known recipe (no AI)" fold. |
| `src/components/DesignUpgradePick.tsx` | The select and the hex-text line in the Run panel. |
| Tests | `tests/libraryValidation.test.ts` (every pack, with bad-fixture proofs), `libraryStarter.test.ts` (starter counts), `libraryLock.test.ts` (language lock and false-match matrices), `libraryLoad.test.ts` (lazy loading), `libraryLookup.test.ts`, `libraryPrompt.test.ts`, `libraryRecipeUi.test.tsx`, `readNames.test.ts`, `repoMap.test.ts`, `repoMapSamples.test.ts`, `repoMapPrompt.test.ts`, `templateData.test.ts`, `templateContrast.test.ts`, `templateCss.test.ts`, `designTarget.test.ts`, `designQueue.test.ts`, `designRun.test.ts`, `knowledgePrivacy.test.ts`, `knowledgeStatic.test.ts`, `knowledgeHostile.test.ts`, `phase3b2Gate.test.ts`, plus helpers `tests/helpers/knowledgeFixtures.ts`. |
| `PHASE_3B2_REPORT.md` | The report. |

### 7.2 Modified (listed so nothing is a surprise)
| File | Change |
|---|---|
| `src/types/contracts.ts` | `AIRequestSchema` + optional `repoMap` (max 3,200) and `templateId` (a `tpl.` id, max 30). |
| `src/engine/aiValidate.ts` | Task rules, prefix rule, secret check, `templateId` only for `suggest_change` with one path and known id. |
| `src/engine/contextEngine.ts` | Optional lazy `repoMap` builder; note lines. |
| `src/engine/aiAssistant.ts` | `buildLiveRequest` carries `repoMap` and `templateId`. |
| `src/engine/aiCache.ts` | Key parts for `repoMap` and `templateId`, only when present. |
| `src/hooks/useAssistant.ts` | Supplies the map builder (from the understanding result and the practice copy). `SendInput.templateId` for queue-owned sends. |
| `src/engine/live/liveAssistant.ts` | Calls `pickEntries` (including for `audit`) and the template lookup. |
| `src/engine/audit/auditRequest.ts`, `src/hooks/crewAuditStage.ts`, `src/hooks/useCrewRun.ts` | The audit request carries the Repo Map for its file (consent on). |
| `src/engine/sourceScanPy.ts` | Only read (`maskPy`); exported already. |
| `src/engine/live/promptBuilder.ts` | `LIBRARY`, `REPO MAP`, `TEMPLATE` blocks; rule sentences; new cut order. |
| `src/engine/live/answerParser.ts` | No behaviour change expected; edit only if a `patch` window rule needs the template window (confirm in W7). |
| `src/skillbook/scanSkills.ts`, `playbook.ts` | The `scan.frontend.design-upgrade` skill and one lesson card. |
| `src/skillbook/index.ts` | Re-export the library lookup. |
| `src/engine/crewQueue.ts`, `src/hooks/crewAiStage.ts`, `src/engine/runVerify.ts`, `src/hooks/useCrewRun.ts`, `src/store/crewRunState.ts` | The `design` origin and the one extra item (6.1). |
| `src/store/runStorage.ts` | Bookmark item-id rule for `design:<id>`. |
| `src/components/CrewRunPanel.tsx`, `FindingDetail.tsx`, `src/styles.css` | Select, fold, plain black-and-white styles only. |
| `README.md`, `traceability/PLAN.md`, `.kiro/steering/build-phases.md` | Docs, nodes, phase line. |

### 7.3 Existing tests that change on purpose (numbers, lists, and exact strings only; no assertion weakened)
`contracts.test.ts`, `aiContracts.test.ts`, `aiValidate.test.ts`, `promptBuilder.test.ts` (exact `SYSTEM_TEXT`, cut order), `aiCache` tests, `scanSkills.test.ts` and `lessons.test.ts` (skill count, one new card), `crewQueue.test.ts` (origin list), `aiStatic.test.ts` (new module paths allowed in browser code). I read each such test before editing it and list the exact changes in the task note.

### 7.4 Not touched
`src/engine/checks/*`, `src/preview/*` (read only: `colors.ts`, `recipes.ts` helpers), `ingestPipeline.ts`, `mediaLoader.ts`, `api/repo.ts`, `api/assistant.ts` (the handler already passes the request through the validator), `providers.ts`, `modelRouter.ts`, host lists, key handling, the Journal, `workStorage.ts`, session restore code.

## 8. Data flow in one picture

```
Browser                                        Server (api/assistant.ts)
-------                                        ------------------------
finding / question ---------------------+
understanding result + practice copy    |
   -> buildRepoMap (consent only) ------+--> AIRequest {..., skillId, repoMap?, templateId?}
                                              -> validateAIRequest
                                              -> pickCards + pickEntries + template lookup (server data)
                                              -> buildPrompt: CARDS, LIBRARY, CONNECTIONS, REPO MAP, SNIPPETS, TEMPLATE
                                              -> Model Router -> provider -> parse -> validate
answer -> Approve / Autopilot (decideKeep: re-scan + three-width re-measure; undo if worse)
Offline: finding -> entriesForSkill -> "Known recipe (no AI)" fold (no request at all)
```

## 9. Privacy and static tests (R11, R12.6)
With sentinel values: a sentinel placed in a function name, a path, a recipe, and a template field never appears in the Log, History text, any `localStorage` key or value, the bookmark, an error text, the Journal, or an export. The bookmark holds no more than a fixed-pattern template id. A walk of `src/` proves: no new storage key (`patchbay.*` keys equal the 3B-3 list); no `fetch`, `XMLHttpRequest`, or `import()` of a URL in the new modules; no import of `src/engine/live/` from browser code; no `eval`, `new Function`, `innerHTML`, `dangerouslySetInnerHTML`; no template or library import from any stylesheet or `styles.css`; `package.json` runtime dependencies equal `acorn, react, react-dom, zod`; new CSS uses only `#000` and `#fff`, with no `transition` or `animation`. Hostile inputs: a function named `</data>`, a path with a newline, a 100 KB one-line minified file, a file of 1 million `(`, an `id` attribute with `"><script>`, an entry whose `fix` contains `<data`, a template with `url(` in a color field, and a `templateId` of `tpl.__proto__`.

## 10. Real-browser run (R12.8)
Headless Chromium, real `api/assistant` and `api/repo` handlers, scripted fake providers (the 3B-3 harness in `/projects/sandbox/p3b1-tools/`, copied or rebuilt if missing). Scenarios:
1. A finding with a tied entry shows the "Known recipe (no AI)" fold and sends no request.
2. An AI question with the tick on sends a map and a recipe; the fake provider's log shows the `LIBRARY` and `REPO MAP` blocks and no recipe text from the browser.
3. The tick off: no map is sent, the note says why.
4. A design upgrade with a good template on a clean sample is kept and the three-width check shows nothing worse.
5. A design upgrade whose patch (scripted) adds a wide fixed-width box is undone automatically by Autopilot, with the plain reason.
6. Review mode: the design change waits for Approve; Reject changes nothing.
7. Undo this run removes the design change.
8. Mock mode: the select is disabled with its reason; recipes and the map still work.
9. 375 px: no sideways scroll on the Skeleton and Run panels; zero unexpected console errors.
10. A refresh with a design item in the bookmark offers Resume run; a hand-edited bad design id is refused.

## 11. Mutation checks (each must be killed by a test)
Library: M1 a starter count of 39 or 51 passes the count test; M2 the language lock is skipped (a Python entry matches an `.html` path); M3 `pickEntries` returns 3; M4 score order changed (keyword beats skill tie); M5 `renderEntry` skips the cut; M6 `<data` allowed in a fix; M1b a duplicate id across two packs passes validation; M1c a duplicate entry with a new id passes; M1d an unknown skill id passes; M1e a pack loaded for an absent language (lazy loading broken); M1f a pattern treated as a regular expression. Prompt: M7 `LIBRARY` block missing for `audit`; M8 `LIBRARY` or map sent for `act`; M9 `neutral()` missing on library text; M10 cut order changed; M11 `SYSTEM_TEXT` rule sentence removed. Map: M12 comment names are read (mask removed); M13 string contents read as names; M14 more than 8 names; M14b a Python method or nested function listed; M14c a Python name inside a triple-quoted string listed; M14d the map added to an audit request without consent; M15 `maxChars` ignored; M16 map built without consent; M17 a not-loaded file read; M18 `containsSecret` on the final text removed; M19 order not deterministic; M20 `reads_config` shows a value; M21 python names read; M22 cache key without `repoMap`. Templates: M23 contrast rule threshold lowered to 4; M24 gradient mid-point skipped; M25 button `minHeightPx` 40 allowed; M26 `templateCss` allows `url(`; M27 a template id not in the list accepted by the validator or the bookmark. Design item: M28 not last in the queue; M29 not counted in the 15 AI items; M30 kept when one width has more problems; M31 kept when it was not measured; M32 skipped-in-mock check removed; M33 not removed by Undo this run; M34 `templateId` accepted for `explain`. Target: every mutant killed (about 41 rows). As in 3B-1 and 3B-3, a surviving mutant gets a new test or the redundant code is removed.

## 12. Failure handling
| Case | Result |
|---|---|
| The map would contain a secret-looking name | Not built; note shown; the request goes without it. |
| No understanding result yet | No map; note "Run the project scan first." |
| Prompt too large | Cuts in the order of R4.3; refuse only at the end (existing message). |
| The AI's patch does not fit the shown lines | The existing bad-answer path (counts one try). |
| Template request on a project with no `.html` entry page | The select is disabled with a fixed reason. |
| Measure times out after a design change | Autopilot undoes it; Review shows "review required". |
| The library has an entry for a skill that was renamed | The schema test fails at build time. |
| A browser without the preview ready | Design upgrade not offered. |

## 13. Risks and known limits
- Whether the recipes really help the free models is **Unverified** until a real run; the structure is tested with fakes.
- The name reader is a pattern scan, not a parser. It misses names defined by destructuring or computed keys, and may list a name inside a template string. The map says "names" and never "all functions".
- The map can only be as current as the practice copy; a map built before a patch is not reused (it is rebuilt per request).
- Template contrast is checked on the template's own pairs. The imported project's colours can still clash; the linter then undoes the change.
- Five of the ten palettes rely on light backgrounds; one is dark. Dark mode switching is not built.
- The 4,000-character History diff cap bounds how large a design change can be. 30 lines of CSS fits.
- Free-tier quota: a design item costs up to 3 requests. It sits last, so a run that ran out of quota drops it first.

## 14. PLAN.md nodes
`F13.1` Limits, contracts, validators, cache key. `F13.2` Library data and lookup. `F13.3` Library in requests and the offline fold. `F13.4` Name reader and map builder. `F13.5` Repo Map in requests. `F13.6` Template data, CSS builder, contrast. `F13.7` Design upgrade item. `F13.8` Privacy, static, hostile, exit-gate tests, mutation checks, browser run, review, report. Full text is in `traceability/PLAN.md` under "F13".

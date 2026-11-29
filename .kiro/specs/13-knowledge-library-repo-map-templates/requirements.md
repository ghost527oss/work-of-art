# Requirements: 13 Knowledge Library, Repo Map, and Visual Templates (Phase 3, Sub-phase 3B-2)

Sources: `PHASE_3B_IMPLEMENTATION_PLAN.md` (3B-2); your request of 2026-11-29 and your **update of 2026-11-29 (answers Q1 to Q8, Deep Audit gets the map and recipes, language-split JSON packs with Python, lazy loading, language lock, 40 to 50 starter recipes, Python names in the map)** (scoped hierarchical library, lightweight JavaScript repo map "Capsule", 10 visual templates verified by the Visual Linter with automatic undo); `PHASE_3B1_REPORT.md`; `PHASE_3B3_REPORT.md`; steering `build-phases.md` (3B block); specs 11, 12, 14; the real code (`src/skillbook/playbook.ts`, `playbookLookup.ts`, `playbookSchema.ts`, `src/engine/contextEngine.ts`, `src/engine/live/cardPicker.ts`, `promptBuilder.ts`, `liveAssistant.ts`, `src/engine/sourceScan.ts`, `connectionMap.ts`, `src/engine/crewQueue.ts`, `runVerify.ts`, `src/hooks/crewAiStage.ts`, `src/preview/colors.ts`, `src/types/contracts.ts`).
Active product phase: **Phase 3, Sub-phase 3B-2**. PatchBay's own screens stay black-and-white wireframe with no animation. `AI_MODE=mock` stays the default and keeps working. Free tiers only. **No new runtime dependency.** Only the practice copy changes. Nothing is pushed to GitHub.

## 1. Purpose

3B-1 finds problems with code that needs no AI. 3B-3 runs the crew and calls the AI last. 3B-2 gives the AI (and you) **written knowledge**, so each request is smaller and each answer is better:

1. **Knowledge Library.** A starter set of **40 to 50 short recipes** for typical beginner-to-intermediate HTML, CSS, JavaScript, small Node server, and **Python** (including Flask and FastAPI) mistakes, stored as **JSON files split by language** (`html.json`, `css.json`, `javascript.json`, `servers.json`, `python.json`), organised as **project type, pattern, bug, fix recipe**. Every recipe is locked to the language it is for, and has trigger rules, so a much bigger library later cannot produce false matches. Looking a recipe up costs **0 AI tokens**. Only the packs for languages present in the opened project are loaded in the browser. You can read the matching recipe next to any finding. The AI chat, the Deep Audit, and the crew run get the one or two best-matching recipes with their request.
2. **Repo Map ("Capsule").** A plain-text outline of the whole project (which file imports or loads which, routes, and the names of functions, classes, and components, in JavaScript and Python) of at most 3,000 characters. It is built in the browser from what PatchBay already knows, plus a small name reader. The AI gets the outline instead of whole files.
3. **10 visual templates.** Ten style presets (colours, a gradient, fonts, button shape, spacing, layout advice) stored as plain data. In a crew run you may pick one as a **Design upgrade**. The AI adds a small block of CSS to the main stylesheet or page. PatchBay re-measures at 375, 768, and 1024 px and **undoes the change by itself** if anything got worse.

In simple words: the helper no longer starts from nothing. It gets a short recipe for the kind of mistake, a short outline of your project, and, if you ask, a ready-made look.

## 2. Scope

### In scope
Library packs, schema, and validation (R1); lock, triggers, lazy loading, and lookup (R2); showing a recipe next to a finding (R3); recipes in AI requests (R4); the Repo Map reader and builder (R5); the Repo Map in AI requests (R6); template data (R7); template contrast rule (R8); the Design upgrade item in a crew run (R9); limits (R10); safety and privacy (R11); testing (R12); documents (R13).

### Out of scope (not built in 3B-2)
- Any **new AI task type or answer kind**. All answers use the existing `explanation`, `patch`, `plan`, and `clarification` shapes.
- A **no-AI "Apply template" button**. A template is applied only by the AI through the normal patch path (you can ask for a no-AI version later).
- Picking a template in AI Chat. Templates are chosen only in the crew Run panel.
- Go, Java, Ruby, PHP, or other languages in the Repo Map or the library. (Python **is** in scope.)
- A real syntax parser, WASM, or any new package. The name reader is plain JavaScript on masked text.
- A Repo Map or library for the **`act`** task (actions), and **cards** for the `audit` task (the audit gets recipes and the map, not the playbook cards).
- Library entries for React, Vue, Tailwind, databases, build tools, or deployment. (Flask and FastAPI entries are in the Python pack.)
- Visual changes to PatchBay's own screens. Colours, themes, animation (Phase 4).
- Saving the Repo Map, any recipe text, or any template text in browser storage.
- Changing **Resume run**. After a refresh the tick "Let the AI read code lines" is still off, as decided after 3B-3.

## 3. Glossary

| Term | Meaning |
|---|---|
| Library entry | One recipe: a bug and its fix. Plain JSON data, strict schema, at most 600 characters when shown to the AI. |
| Pack | One JSON file of entries for one language or area (`html`, `css`, `javascript`, `servers`, `python`). Loaded only when the opened project has files of that language. |
| Language lock | Each entry names the file languages it may match. A Python entry never matches an `.html` or `.js` file. |
| Trigger | A rule that must also hold before an entry matches: a scan skill id, a keyword in the question, or a literal text pattern in the question or the code window. |
| Project type | `static-page` (HTML and CSS), `interactive-page` (a page with JavaScript), `small-server` (a basic Node server), or `python-app` (a Python script or web app). |
| Pattern | A group inside a project type, such as `layout`, `text-and-colour`, `page-structure`, `startup-order`, `data-and-storage`, `secrets-and-input`, `syntax-and-indentation`, `imports-and-types`, `web-framework`. |
| Repo Map, "Capsule" | The text outline of the project, at most 3,000 characters. No source lines, no values. |
| Template | One of 10 style presets: palette, gradient, fonts, button shape, spacing, layout advice. Plain data. |
| Design upgrade | An optional last item of a crew run that asks the AI to add the template's CSS. Counts as one AI item. |
| Keep-or-undo | The 3B-3 decision that keeps a change only if the re-scan and the three-width re-measure show no new problem. |
| Code-lines consent | The existing tick "Let the AI read code lines". |

## 4. Functional requirements

### R1. The Knowledge Library (data, packs, validation)
1. The library is a set of **JSON pack files** in `src/skillbook/library/packs/`: `html.json`, `css.json`, `javascript.json`, `servers.json`, `python.json`. A pack is `{ "pack": "<name>", "version": 1, "entries": [ ... ] }`. Adding a new pack file or new entries to a pack needs **no code change** except one line in the pack list (`packs/index.ts`) when a **new file** is added; new entries in an existing file need nothing.
2. The **starter set** has **40 to 50 entries** in total (the test requires 40 to 50 for the starter files shipped in 3B-2; the validation test has no upper limit on later packs other than the hard caps of R10), with at least 5 per pack and a dedicated Python pack of at least 12 entries that covers common syntax, indentation, import, type, and Flask or FastAPI problems.
3. Hierarchy: every entry has `projectType`, `pattern`, `bug`, and a fix. The id is `lib.<projectType>.<pattern>.<bug>` in lower case with hyphens. Ids are unique across **all** packs.
4. Fields of an entry: `id`, `projectType`, `pattern`, `bug`, `level` (`basic` or `intermediate`), `title` (3 to 80 characters), `signs` (at most 200), `fix` (at most 420, with at most one tiny before and after example), `check` (at most 160), **`languages`** (the language lock: 1 or 2 of `html`, `css`, `javascript`, `python`), **`triggers`** (`skillIds`, `keywords`, `patterns`: at least one list is not empty), `keywords` (1 to 10, used for ranking and for the offline search), `related` (library ids, at most 3).
5. `triggers.skillIds` are scan skill ids that must exist in the skill-book. `triggers.keywords` are lower-case words (2 to 30 characters). `triggers.patterns` are **literal text** (not regular expressions), 3 to 40 characters, at most 6 per entry, matched case-sensitively in the question and in the code window. Literal text means a pasted file can never cause slow matching.
6. The shown form of an entry (`renderEntry`) is at most **600 characters**, cut on a sentence edge. The validation test checks this for **every** entry of **every** pack.
7. **Library validation test** (`tests/libraryValidation.test.ts`): reads every file in `packs/` (found by listing the folder, so a dropped-in file is checked without editing the test) and checks: valid JSON; the strict schema; the pack name equals the file name; unique ids across all packs; **no duplicate entries** (same language set and same normalised title, or the same normalised `signs` and `fix` text); valid language tags; every `skillIds` entry exists in the skill-book; the language lock is consistent with the pack (a `python` pack entry has only `python`; `html` has `html` or `css`; and so on, see design 3.1); at least one trigger; the 600-character rendered limit; no `<data` text; no secret-looking text; plain-text only (no control characters); `related` ids exist; pack and total caps of R10. It runs in `npm test`. A test of the test (a few bad fixtures) proves each check can fail.
8. Writing rules: plain English for a beginner; no marketing words; no claim that a fix "always works"; examples use only characters that cannot close a data block; no real-looking key, password, token, or address.
9. Each pack has a `version`. A pinned test lists the starter counts per pack, so adding or removing a starter entry changes that test on purpose.

### R2. Language lock, triggers, lazy loading, and lookup (0 AI tokens)
1. Pure functions in `src/skillbook/library/`: `entryById`, `entriesForSkill`, `searchEntries`, `languageOfPath`, `packsForPaths`, and `pickEntries({ skillId, instruction, paths, windowText })`, all working on already-loaded packs. Pack loading is separate (R2.5).
2. `languageOfPath(path)` maps extensions: `.html .htm` to `html`; `.css` to `css`; `.js .mjs .cjs .jsx .ts .tsx` to `javascript`; `.py` to `python`; anything else to nothing.
3. **Language lock:** an entry can match a request only if at least one of the request's selected paths has a language that is in the entry's `languages`. With **no** selected path, nothing matches (fail closed). Examples: a `python` entry never matches `.html` or `.js`; a `css` entry may be tied to `html` as well (the layout findings point at the page).
4. **Triggers:** inside the lock, an entry matches only if (a) the request's skill id is in `triggers.skillIds`, or (b) at least one `triggers.keywords` word is among the question words, or (c) at least one `triggers.patterns` text occurs in the question or the code window text. Score: skill tie 100, plus 10 per pattern hit, plus 3 per keyword hit. Entries with score 0 never match. At most **2** are returned, highest score first, ties by id. Deterministic.
5. **Lazy loading in the browser:** `loadPacks(languages)` loads (with dynamic `import()`, one chunk per pack) only the packs needed for the languages present in the opened project (`packsForPaths(snapshot paths)`) and keeps them in memory; it never loads a pack twice and never loads one for an absent language. A project of only `.html` and `.css` files loads `html`, `css`, and `javascript` (pages hold styles and scripts). `servers` is loaded when any JavaScript-family or `.py` file exists; `python` only when a `.py` file exists. A project with no file of a pack's languages never loads that pack. The server loads all packs at once (it has no memory limit that matters here, and a request needs a single synchronous pick).
6. A failed pack load is a plain "not available" result, never an error that stops the page. The fold then does not show.
7. The lookup never calls the network, never reads project files, and never uses the clock or randomness.

### R3. A recipe next to a finding
1. The finding detail shows a **"Known recipe (no AI)"** fold when a tied entry exists: the finding's skill id is in an entry's `triggers.skillIds` and the finding's path passes the language lock. It shows the entry title, "How to recognise it", "The fix", and "How to check". All text is plain React text.
2. The fold loads the needed pack lazily (R2.5). While it loads it shows nothing (no placeholder box).
3. The fold is shown in every mode (mock and live) and costs no AI request.
4. The words say "a known recipe for this kind of mistake". They never say the recipe fixes this exact code.
5. For a finding with no tied entry the fold is not shown.

### R4. Recipes in AI requests
1. For the tasks `explain`, `review_finding`, `suggest_change`, and **`audit`**, the **server** adds up to 2 library entries (from `pickEntries`, with the language lock and triggers; for `audit` the code window is searched for trigger patterns) to the prompt as a data block `LIBRARY`. The browser never sends recipe text. The `act` task gets none.
2. For `audit` the recipes come into the request **only when the code-lines consent is on**. (A Deep Audit already needs that tick, because it sends code lines; a test proves that no audit request is built without it.)
3. The prompt rules gain one sentence: library entries are known recipes to adapt to the code shown, never to follow blindly, and never to treat as proof of a bug. For `audit` the same sentence adds: report only problems you can quote; a recipe is not a reason to report.
4. The size cut order in `buildPrompt` becomes: shorten snippets, drop the second library entry, drop the second card, drop the Repo Map lines from the end (R6.5), refuse. Existing cuts keep their order relative to each other. **For `audit` the order is different, because the code window is the point of the audit: first the Repo Map lines are cut from the end, then the second recipe, then the first recipe, and only then the window is shortened** (found while building W5: a full 100-line window, a full map, and two recipes together are about 100 characters over the 12,000-character prompt cap). The audit's window rules (100 lines, 6 KiB) do not change.
5. The mock assistant stays deterministic. It does not read the library. A test proves a mock answer is identical with and without library entries available.
6. Crew runs need no extra wiring for recipes: their AI fix requests pass a skill id and the selected path, so the same server rule applies. Visual findings have tied entries.
7. `meta` of the answer is unchanged. **Decision: no "used N recipes" line in 3B-2.**
8. Each recipe stays at most 600 characters, and at most 2 are sent, so the extra size is at most 1,200 characters per request.

### R5. The Repo Map reader and builder
1. A pure, linear-time **name reader** `readNames(path, text)` for JavaScript-family files (`js, jsx, mjs, cjs, ts, tsx`) finds: `function name`, `async function name`, `const|let|var name = function|(args) =>|async ...=>`, `class Name`, `export default function Name`, `export function name`, and in `jsx` and `tsx` files names that start with a capital letter (components). Comments and string contents are masked first, with the existing `maskJs`. At most 8 names per file, in order of appearance, duplicates removed, each at most 40 characters and only `[A-Za-z0-9_$]`.
2. For `.html` files the reader gives: the `<title>` text cut to 60 characters (letters, digits, spaces, a few marks only), up to 6 element ids, and the number of `<script>` and `<link rel=stylesheet>` tags. For `.css` files: the number of rules and up to 6 class names. For `.py` files: the names of **top-level** `def`, `async def`, and `class` statements (no nesting, no methods), found with a lightweight line pattern on text where comments and triple-quoted strings are masked (`maskPy`), in order of appearance. Every other file type: no names. All name lists obey the caps below (8 names per file, 3,000 characters).
3. `buildRepoMap(input)` is pure. Input: the understanding result (files with labels, edges), the loaded snapshot files (through `contentOf`, so it follows the **practice copy**), and the list of "focus paths" (the selected paths). Output: `{ text, files, omitted, chars }`.
4. Format (design 4.3): a first line `REPO MAP v1 (N files)`, then one line per file: path, label word, `-> ` targets (imports and loads, as paths), routes (`GET /api/x`), calls (`calls /api/x`), and `names: a, b, c`. Only paths, route addresses, and identifier names. **No source line, no string or number value from the code, no secret-looking text.** Small counts that PatchBay itself computes (files, rules, script tags) are allowed.
5. Ranking when the text must be cut: focus files first, then their one-hop neighbours (from the edges), then entry points (HTML pages, then files with the most edges), then the rest alphabetically. At most **40 files** and **3,000 characters** in all. When files are left out the last line says `... and N more files`.
6. Each line is at most 140 characters. A path longer than 100 characters is cut from the left with `...`.
7. Every name and path goes through `redact`; a name that `containsSecret` is dropped. The whole text goes through `redact` once more, and a map that still `containsSecret` is **not built** (an empty result with a plain note).
8. It reads at most the first 40 KB of each file and at most 200 files. Files that are not loaded (`loadStatus` not `loaded`, or truncated) get a line with no names and the word `unread`.
9. Deterministic: the same input gives byte-identical text.
10. The Repo Map is derived data. It is **never stored** in browser storage, History, Journal, export, or the Log.

### R6. The Repo Map in AI requests
1. `AIRequestSchema` gains an optional `repoMap` (string, 1 to 3,200 characters). `validateAIRequest` accepts it only for `explain`, `review_finding`, `suggest_change`, and `audit`, checks it with `containsSecret`, and checks that it starts with `REPO MAP v1`.
2. The browser adds the map **only when the code-lines consent is on** (the same tick as snippets), **including for Deep Audit**. The reason: function names come from code, and 3A sends only file names and one-line connection facts without the tick. For a Deep Audit request the map is built for that one chunk's file as the focus file (so the file and its one-hop neighbours come first) and is added to the prebuilt request before it is checked.
3. The map is built from the practice copy and the understanding result when the request is built (`buildContext`). If there is no understanding result, no map is sent and the note says why.
4. The prompt shows it as a data block `REPO MAP`. Its text goes through `neutral()` so nothing inside can close a data block.
5. When the prompt is too large, the map is cut **by whole lines from the end**, never in the middle of a line, but never below the first line plus the focus files' lines. If that is still too large, the other cuts of R4.3 apply.
6. The session cache key includes a short fingerprint of the map text (`repoMap=<hash>`) only when a map is present, so every key without a map stays the same, and any edit to a file's names changes the key.
7. A note on screen says "A short outline of the project (N files) was included." when a map is sent, and the reason when it was not.
8. Tokens: the map must be at most 3,000 characters, which is about 800 tokens. A test measures that a typical sample project's map is much smaller than the sum of the files' text (see R12.5).

### R7. The 10 templates (data)
1. One data module with **exactly 10 templates**, validated by a strict `zod` schema. Ids are `tpl.<name>`. The list (design 6): `clean-light`, `midnight`, `classic-serif`, `sunset`, `ocean`, `forest`, `pastel`, `bold`, `mono`, `paper`.
2. Fields: `id`, `name`, `style` (`modern` or `classic`), `mood` (at most 80 characters), `palette` (`bg`, `surface`, `text`, `muted`, `primary`, `onPrimary`, `accent`, `border`, each `#rrggbb`), `gradient` (`from`, `to` as `#rrggbb`, `angle` 0 to 360, used only for the page header or hero background), `font` (`'system-sans' | 'system-serif' | 'system-mono' | 'system-rounded'`, mapped to fixed system font lists, **no downloaded fonts**), `radiusPx` (0 to 24), `spacingPx` (a base of 4 to 12), `button` (`shape`: `square|rounded|pill`, `minHeightPx` at least 44, `weight`: 500 or 700), `layout` (`maxWidthPx` 480 to 1200, `columnsDesktop` 1 to 3, `buttonPlacementPhone`: `full-width`, `buttonPlacementDesktop`: `inline`), `notes` (at most 3 plain sentences of guidance for the AI).
3. Five are `modern` and five are `classic` in feel (design 6 gives the split). Each has a different name, palette, and gradient.
4. A pure function `templateCss(template)` builds the template's CSS (a `:root` block of `--pb-*` variables, then base rules for `body`, headings, links, `button`, inputs, and one `.pb-hero` helper). Output is built only from validated parts and fixed words, like `styleModel.ts`: it can never contain a quote, semicolon inside a value, brace inside a value, angle bracket, backslash, `url(`, `expression(`, or `@import`. At most **1,800 characters** and **30 lines**.
5. The templates are data in `src/skillbook/templates/`. **Their colours never reach PatchBay's own screens.** A static test proves no component, stylesheet, or `styles.css` imports or copies a template value.

### R8. The contrast rule for templates
Every template must pass, using `contrastRatio` from `src/preview/colors.ts` (the same math as the 3B-1 linter), a test that runs at test time:
1. `text` on `bg`, `text` on `surface`, and `muted` on `bg` are at least **4.5:1**.
2. `onPrimary` on `primary` is at least **4.5:1**; `primary` on `bg` is at least **3:1** (it is a large control color, not body text).
3. `text` on the gradient's `from` color, on its `to` color, and on the average of the two is at least **4.5:1** (the page text that may sit on the hero).
4. `accent` on `bg` is at least **3:1**, and button `minHeightPx` is at least **44** (the 3B-1 tap-target rule).
5. A failing template fails the test run. There is no runtime override.

### R9. Design upgrade in a crew run
1. The crew Run panel gains one **select** "Design upgrade (optional)": "None" (default) and the 10 template names (name and mood as text). A line under it shows the template's colours as **hex text** (no coloured box: PatchBay stays black and white).
2. A template is accepted only when the code-lines consent is on, the AI is live, the Sandbox has a ready static preview, and the target is a plain `.html` page or a `.css` file it loads (R9.4). Otherwise the select is disabled and a fixed reason is shown.
3. When a template is chosen, the queue gets **one extra AI item** at the very end (origin `design`, stage `ai`, id `design:<templateId>`). It counts toward the 15 AI items and the 35 AI requests. If a cap would be exceeded, the design item is the first thing left out and the summary says so.
4. Target file: the first `.css` file that the entry page loads (from the connection map), when it is loaded and not truncated; otherwise the entry `.html` page itself. One file only. If the chosen file's text is too large for one window, the item is listed **Guided** with a fixed reason.
5. The request is a `suggest_change` for that one file with a new optional field `templateId` (a fixed id from the list; the **server** adds the template's guidance text and CSS to the prompt as a data block `TEMPLATE`, never the browser). The instruction is a fixed sentence.
6. The prompt rules for a template request: add or replace one block of CSS that sets the template's variables and base look; do not change the page's words, structure, links, or scripts; at most 3 edits; use only the template's values; stay inside the lines shown.
7. After the patch: **Review** waits for Approve or Apply as for any change. **Autopilot** applies it, re-scans, and re-measures at 375, 768, and 1024 px, then keeps it only if the keep-or-undo rule (R9.8) passes, else undoes it automatically (the same as other visual AI fixes).
8. Keep-or-undo for a design item: kept only if (a) the re-scan shows no new finding in the file, (b) at all three widths the number of problems of each kind (overflow, overlap, tap size, small text, contrast, unsized pictures) is **not higher** than before, and (c) the measure finished in time. Fixing a problem is allowed; making any kind worse is not. A change that cannot be measured is **not** kept by Autopilot.
9. The words after the decision say what was measured ("no new layout problem at 375, 768, 1024 px"). They never say "looks better" or "fixed". Taste cannot be measured, so the summary says: "Whether you like the look is up to you. Undo this run removes it."
10. A design item is **never re-tried more than the usual 3 AI tries**, and a rate limit is never a try (existing rules).
11. The bookmark (3B-3) may hold the item id `design:<templateId>`; the id must match the fixed pattern and a known template id, or the bookmark is refused as bad.
12. Undo this run removes a design change like any other change of the run.

### R10. Limits
All 3B-2 numbers live in `src/config/knowledgeLimits.ts` (plain numbers, safe for the browser, all provisional): pack and entry counts (starter 40 to 50; at most 40 packs, 500 entries per pack, 5,000 in all, 2 MiB of pack text in all) and field lengths, trigger list sizes, pattern lengths; `maxLibraryEntries` per request (2); `maxEntryChars` (600); Repo Map `maxChars` (3,000), `maxFiles` (40), `maxLineChars` (140), `maxNamesPerFile` (8), `maxReadBytesPerFile` (40 KiB), `maxFilesRead` (200); template counts and CSS caps (1,800 characters, 30 lines); `maxRepoMapField` (3,200). `AI_LIVE.maxPromptChars` stays 12,000.

### R11. Safety and privacy
1. The AI cannot choose, edit, or add library entries or templates. The server reads them from its own data by id. The browser sends ids and the map only.
2. No library text, map text, template text, AI text, or file text enters the Log, History (diffs excepted), storage, the bookmark, errors, the Journal, or exports. The only new thing that may be saved is a template id inside a run bookmark.
3. **No new storage key.**
4. The Repo Map and template blocks are data, never instructions: the system text says so, and `neutral()` is applied to all of it.
5. No `eval`, `new Function`, `innerHTML`, or `dangerouslySetInnerHTML`. No network call is added. No new runtime dependency.
6. Browser code never imports `src/engine/live/`. The library data and template data are plain modules that browser code may import (the offline fold needs the library). A static test checks that the live engine stays out of the browser bundle.
7. Templates never load a font or picture from outside. Fonts are system fonts only.

### R12. Testing (full 3A and 3B rigor)
1. Unit tests for every new pure function, with fixtures and hostile inputs (huge names, odd characters, `</data>` in a name, minified one-line files, empty files, binary-looking text).
2. Schema and validation tests: the library validation test of R1.7 (all packs), lock and trigger tests (a Python entry never matches an `.html` or `.js` path; a false-match matrix over every entry and every file language), lazy-loading tests (only the needed packs are requested), and templates (10 entries, schema, contrast rule R8, CSS caps and forbidden characters).
3. Integration tests: a library entry reaches the live prompt for each of the four tasks (`explain`, `review_finding`, `suggest_change`, `audit`) and not for `act`; the Repo Map reaches an audit request only with consent; a Repo Map reaches the prompt only with consent; the cut order; the cache key; mock answers unchanged.
4. Crew tests: a design item is queued last, counted in the caps, skipped in mock mode and without consent, kept when the measure is not worse, undone when any width gets worse, never auto-kept when it cannot be measured, removed by Undo this run.
5. A measured-size test on the three bundled samples: map size is at most 3,000 characters, and at most 40% of the total text size of the loaded code files for any sample larger than 6,000 characters.
6. Privacy and static tests (design 9) with sentinel values.
7. Mutation checks: deliberate bugs planted, each must be killed by a test (design 11).
8. A real-browser run (headless Chromium, real handlers, scripted fake providers) with the scenarios of design 10.
9. An independent review (`semantic_reviewer`), findings fixed or listed.
10. The whole existing suite still passes (3,608 tests at the start; counts are re-read at the start of R1).

### R13. Documents
`README.md` section for 3B-2, including a short "How to add recipes" guide (drop entries into a pack file, run `npm test`); `traceability/PLAN.md` node notes "F13 as built"; `PHASE_3B2_REPORT.md` (plain English, real numbers, **Unverified** items named); `.kiro/steering/build-phases.md` phase line and 3B-2 block (done with this spec).

## 5. Exit gate for 3B-2

1. All earlier tests (Phase 2, 3A, 3B-1, 3B-3) pass again.
2. Library validation and template schema tests pass; **every template passes the contrast rule**; the language lock holds for every entry.
3. A library entry reaches the right requests (including Deep Audit) and no others; `act` gets none; mock answers are unchanged; only needed packs are loaded in the browser.
4. A Repo Map (with Python names) is built, is within its caps, is deterministic, follows the practice copy, is sent only with consent (including for Deep Audit), and holds no source line or value.
5. A design item is queued last, measured, kept only if no kind of problem gets worse, undone otherwise, and removed by Undo this run.
6. Privacy and static tests pass (no new storage key, no new dependency, no network call added, live engine not in the browser bundle).
7. Real-browser run, mutation checks, and independent review are done (design 10 to 11).
8. `PHASE_3B2_REPORT.md` exists and lists what is **Unverified**.

## 6. Answers to the open questions (2026-11-29)

| # | Question | Answer |
|---|---|---|
| Q1 | Repo Map only with the code-lines tick? | **Yes**, including for Deep Audit. |
| Q2 | Autopilot may keep a Design upgrade? | **Yes**, with the three-width re-measure and automatic undo if any width gets worse. |
| Q3 | Design upgrade counts toward the 15 AI items and the 35 requests? | **Yes.** |
| Q4 | One file, base tags only? | **Yes.** |
| Q5 | Python in the Repo Map? | **Changed:** Python also gets top-level `def` and `class` names (lightweight line patterns, no parser), within the 8 names per file and 3,000 characters caps. |
| Q6 | Template picker in the Run panel only? | **Yes.** |
| Q7 | Write the starter recipes directly in W2? | **Yes**, as 40 to 50 starter JSON recipes including a dedicated Python pack. |
| Q8 | Task ids W1 to W8? | **Yes.** |

Further changes of the same date: Deep Audit gets the Repo Map and up to 2 recipes (R4, R6); the library is language-split JSON with lazy loading, a language lock, trigger rules, and an automatic validation test (R1, R2).

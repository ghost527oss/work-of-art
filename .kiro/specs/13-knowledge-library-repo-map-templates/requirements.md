# Requirements: 13 Knowledge Library, Repo Map, and Visual Templates (Phase 3, Sub-phase 3B-2)

Sources: `PHASE_3B_IMPLEMENTATION_PLAN.md` (3B-2); your request of 2026-11-29 (scoped hierarchical library of about 25 to 30 recipes, lightweight JavaScript repo map "Capsule", 10 visual templates verified by the Visual Linter with automatic undo); `PHASE_3B1_REPORT.md`; `PHASE_3B3_REPORT.md`; steering `build-phases.md` (3B block); specs 11, 12, 14; the real code (`src/skillbook/playbook.ts`, `playbookLookup.ts`, `playbookSchema.ts`, `src/engine/contextEngine.ts`, `src/engine/live/cardPicker.ts`, `promptBuilder.ts`, `liveAssistant.ts`, `src/engine/sourceScan.ts`, `connectionMap.ts`, `src/engine/crewQueue.ts`, `runVerify.ts`, `src/hooks/crewAiStage.ts`, `src/preview/colors.ts`, `src/types/contracts.ts`).
Active product phase: **Phase 3, Sub-phase 3B-2**. PatchBay's own screens stay black-and-white wireframe with no animation. `AI_MODE=mock` stays the default and keeps working. Free tiers only. **No new runtime dependency.** Only the practice copy changes. Nothing is pushed to GitHub.

## 1. Purpose

3B-1 finds problems with code that needs no AI. 3B-3 runs the crew and calls the AI last. 3B-2 gives the AI (and you) **written knowledge**, so each request is smaller and each answer is better:

1. **Knowledge Library.** 28 short, checked recipes for typical beginner-to-intermediate HTML, CSS, and JavaScript mistakes, organised as **project type, pattern, bug, fix recipe**. Looking a recipe up costs **0 AI tokens**. You can read the matching recipe next to any finding. The AI chat and the crew run get the one or two best-matching recipes with their request.
2. **Repo Map ("Capsule").** A plain-text outline of the whole project (which file imports or loads which, routes, and the names of functions and components) of at most 3,000 characters. It is built in the browser from what PatchBay already knows, plus a small name reader. The AI gets the outline instead of whole files.
3. **10 visual templates.** Ten style presets (colours, a gradient, fonts, button shape, spacing, layout advice) stored as plain data. In a crew run you may pick one as a **Design upgrade**. The AI adds a small block of CSS to the main stylesheet or page. PatchBay re-measures at 375, 768, and 1024 px and **undoes the change by itself** if anything got worse.

In simple words: the helper no longer starts from nothing. It gets a short recipe for the kind of mistake, a short outline of your project, and, if you ask, a ready-made look.

## 2. Scope

### In scope
Library data and schema (R1); offline lookup (R2); showing a recipe next to a finding (R3); recipes in AI requests (R4); the Repo Map reader and builder (R5); the Repo Map in AI requests (R6); template data (R7); template contrast rule (R8); the Design upgrade item in a crew run (R9); limits (R10); safety and privacy (R11); testing (R12); documents (R13).

### Out of scope (not built in 3B-2)
- Any **new AI task type or answer kind**. All answers use the existing `explanation`, `patch`, `plan`, and `clarification` shapes.
- A **no-AI "Apply template" button**. A template is applied only by the AI through the normal patch path (you can ask for a no-AI version later).
- Picking a template in AI Chat. Templates are chosen only in the crew Run panel.
- Python, Go, Java, or other languages in the Repo Map. Python files keep their import lines (PatchBay already knows them) but get **no names**.
- A real syntax parser, WASM, or any new package. The name reader is plain JavaScript on masked text.
- A Repo Map or library for **Deep Audit** requests (the audit stays small: one file window, no cards, no library, no map).
- Library entries for frameworks (React, Vue, Tailwind), databases, build tools, or deployment.
- Visual changes to PatchBay's own screens. Colours, themes, animation (Phase 4).
- Saving the Repo Map, any recipe text, or any template text in browser storage.
- Changing **Resume run**. After a refresh the tick "Let the AI read code lines" is still off, as decided after 3B-3.

## 3. Glossary

| Term | Meaning |
|---|---|
| Library entry | One recipe: a bug and its fix. Plain data, strict schema, at most 600 characters when shown to the AI. |
| Project type | `static-page` (HTML and CSS), `interactive-page` (a page with JavaScript), or `small-server` (a basic Node server). |
| Pattern | A group inside a project type, such as `layout`, `text-and-colour`, `page-structure`, `startup-order`, `data-and-storage`, `secrets-and-input`. |
| Repo Map, "Capsule" | The text outline of the project, at most 3,000 characters. No source lines, no values. |
| Template | One of 10 style presets: palette, gradient, fonts, button shape, spacing, layout advice. Plain data. |
| Design upgrade | An optional last item of a crew run that asks the AI to add the template's CSS. Counts as one AI item. |
| Keep-or-undo | The 3B-3 decision that keeps a change only if the re-scan and the three-width re-measure show no new problem. |
| Code-lines consent | The existing tick "Let the AI read code lines". |

## 4. Functional requirements

### R1. The Knowledge Library (data)
1. The library is one data module of **exactly 28 entries** (hard limits: at least 25, at most 30), in plain TypeScript data, validated by a strict `zod` schema at test time (same style as the playbook).
2. Hierarchy: every entry has `projectType`, `pattern`, `bug`, and `fix`. The id is `lib.<projectType>.<pattern>.<bug>`, all lower case with hyphens. Ids are unique.
3. Fields of an entry: `id`, `projectType`, `pattern`, `bug` (a short plain name), `level` (`basic` or `intermediate`), `title` (3 to 80 characters), `signs` (how to recognise it, at most 200 characters), `fix` (the recipe text with one tiny before and after example, at most 420 characters), `check` (how to test that it worked, at most 160 characters), `skillIds` (zero or more scan skill ids, each must exist in the skill-book), `keywords` (1 to 10), `related` (library ids, at most 3).
4. The shown form of an entry (what the AI and the screen get) is built by one pure function `renderEntry` and is at most **600 characters**. No entry is longer when shown; the function cuts on a sentence edge (the same rule as `cutOnSentence`).
5. The 28 entries are listed in design section 3. 21 of them are tied to a scan skill (`skillIds` not empty) and 7 are knowledge-only (found by words).
6. Writing rules: plain English for a beginner; no marketing words; no claim that a fix "always works"; code examples use only characters that cannot close a data block (`<data`, `</data` never appear); no real-looking key, password, token, or address.
7. The library has a `version` number (starts at 1). A test fails when an entry is added or removed without the version and the count test being updated together.

### R2. Offline lookup (0 AI tokens)
1. Pure functions in `src/skillbook/library/libraryLookup.ts`: `entryById`, `entriesForSkill(skillId)`, `searchEntries(words)`, `entriesByType(projectType)`, and `pickEntries({ skillId, instruction, paths })`.
2. `pickEntries` returns at most **2** entries, in this order: (a) entries whose `skillIds` contain the skill id; (b) entries of the guessed project type whose keywords match the question words; (c) any entry whose keywords match. Ties break by `id`. Deterministic: the same input gives the same output.
3. The project type guess is a pure rule (design 4.3): `.html`, `.htm`, `.css` paths, or a `scan.frontend.*` skill with no script path, give `static-page`; `.js`, `.mjs`, `.jsx`, `.ts`, `.tsx` under a browser path or a `scan.frontend.*` script skill give `interactive-page`; `scan.backend.*`, `scan.api.*`, `scan.security.*` on a server path give `small-server`. When unsure, the guess is `undefined` and only (a) and (c) apply.
4. Lookup never calls the network, never reads files, and never uses the clock or randomness.

### R3. A recipe next to a finding
1. The finding detail shows a **"Known recipe (no AI)"** fold when `entriesForSkill(finding.skillId)` is not empty. It shows the entry title, "How to recognise it", "The fix", and "How to check". All text is rendered as plain React text.
2. The fold is shown in every mode (mock and live) and costs no AI request.
3. The words say "a known recipe for this kind of mistake". They never say the recipe fixes this exact code.
4. For a finding with no tied entry the fold is not shown (no empty box).

### R4. Recipes in AI requests
1. For the tasks `explain`, `review_finding`, and `suggest_change`, the **server** adds up to 2 library entries (from `pickEntries`) to the prompt as a data block `LIBRARY`. The browser never sends recipe text; it already sends the skill id, the question, and the paths. The `audit` and `act` tasks get none.
2. The prompt rules gain one sentence: library entries are known recipes to adapt to the code shown, never to follow blindly, and never to treat as proof of a bug.
3. The size cut order in `buildPrompt` becomes: shorten snippets, drop the second library entry, drop the second card, drop the Repo Map lines from the end (R6.5), refuse. Existing cuts keep their order relative to each other.
4. The mock assistant stays deterministic. It does not read the library. A test proves a mock answer is identical with and without library entries available.
5. Crew runs need no extra wiring for recipes: their AI fix requests already pass a skill id, so the same server rule applies. Visual findings (overflow, overlap, tap size, text size, contrast, unsized pictures) have tied entries.
6. `meta` of the answer is unchanged. The UI may show "Used N known recipes" only if the server tells the browser the count (a number, never entry text). **Decision: not shown in 3B-2** (no contract change for it).

### R5. The Repo Map reader and builder
1. A pure, linear-time **name reader** `readNames(path, text)` for JavaScript-family files (`js, jsx, mjs, cjs, ts, tsx`) finds: `function name`, `async function name`, `const|let|var name = function|(args) =>|async ...=>`, `class Name`, `export default function Name`, `export function name`, and in `jsx` and `tsx` files names that start with a capital letter (components). Comments and string contents are masked first, with the existing `maskJs`. At most 8 names per file, in order of appearance, duplicates removed, each at most 40 characters and only `[A-Za-z0-9_$]`.
2. For `.html` files the reader gives: the `<title>` text cut to 60 characters (letters, digits, spaces, a few marks only), up to 6 element ids, and the number of `<script>` and `<link rel=stylesheet>` tags. For `.css` files: the number of rules and up to 6 class names. For `.py` and every other file type: no names.
3. `buildRepoMap(input)` is pure. Input: the understanding result (files with labels, edges), the loaded snapshot files (through `contentOf`, so it follows the **practice copy**), and the list of "focus paths" (the selected paths). Output: `{ text, files, omitted, chars }`.
4. Format (design 4.3): a first line `REPO MAP v1 (N files)`, then one line per file: path, label word, `-> ` targets (imports and loads, as paths), routes (`GET /api/x`), calls (`calls /api/x`), and `names: a, b, c`. Only paths, route addresses, and identifier names. **No source line, no string or number value from the code, no secret-looking text.** Small counts that PatchBay itself computes (files, rules, script tags) are allowed.
5. Ranking when the text must be cut: focus files first, then their one-hop neighbours (from the edges), then entry points (HTML pages, then files with the most edges), then the rest alphabetically. At most **40 files** and **3,000 characters** in all. When files are left out the last line says `... and N more files`.
6. Each line is at most 140 characters. A path longer than 100 characters is cut from the left with `...`.
7. Every name and path goes through `redact`; a name that `containsSecret` is dropped. The whole text goes through `redact` once more, and a map that still `containsSecret` is **not built** (an empty result with a plain note).
8. It reads at most the first 40 KB of each file and at most 200 files. Files that are not loaded (`loadStatus` not `loaded`, or truncated) get a line with no names and the word `unread`.
9. Deterministic: the same input gives byte-identical text.
10. The Repo Map is derived data. It is **never stored** in browser storage, History, Journal, export, or the Log.

### R6. The Repo Map in AI requests
1. `AIRequestSchema` gains an optional `repoMap` (string, 1 to 3,200 characters). `validateAIRequest` accepts it only for `explain`, `review_finding`, and `suggest_change`, checks it with `containsSecret`, and checks that it starts with `REPO MAP v1`.
2. The browser adds the map **only when the code-lines consent is on** (the same tick as snippets). The reason: function names come from code, and 3A sends only file names and one-line connection facts without the tick.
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
All 3B-2 numbers live in `src/config/knowledgeLimits.ts` (plain numbers, safe for the browser, all provisional): library entry counts and field lengths; `maxLibraryEntries` per request (2); `maxEntryChars` (600); Repo Map `maxChars` (3,000), `maxFiles` (40), `maxLineChars` (140), `maxNamesPerFile` (8), `maxReadBytesPerFile` (40 KiB), `maxFilesRead` (200); template counts and CSS caps (1,800 characters, 30 lines); `maxRepoMapField` (3,200). `AI_LIVE.maxPromptChars` stays 12,000.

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
2. Schema tests: library (28 entries, unique ids, every skill id exists, writing rules, size caps, `related` ids exist, no `<data` text) and templates (10 entries, schema, contrast rule R8, CSS caps and forbidden characters).
3. Integration tests: a library entry reaches the live prompt for each of the three tasks and not for `audit` and `act`; a Repo Map reaches the prompt only with consent; the cut order; the cache key; mock answers unchanged.
4. Crew tests: a design item is queued last, counted in the caps, skipped in mock mode and without consent, kept when the measure is not worse, undone when any width gets worse, never auto-kept when it cannot be measured, removed by Undo this run.
5. A measured-size test on the three bundled samples: map size is at most 3,000 characters, and at most 40% of the total text size of the loaded code files for any sample larger than 6,000 characters.
6. Privacy and static tests (design 9) with sentinel values.
7. Mutation checks: deliberate bugs planted, each must be killed by a test (design 11).
8. A real-browser run (headless Chromium, real handlers, scripted fake providers) with the scenarios of design 10.
9. An independent review (`semantic_reviewer`), findings fixed or listed.
10. The whole existing suite still passes (3,608 tests at the start; counts are re-read at the start of R1).

### R13. Documents
`README.md` section for 3B-2; `traceability/PLAN.md` node notes "F13 as built"; `PHASE_3B2_REPORT.md` (plain English, real numbers, **Unverified** items named); `.kiro/steering/build-phases.md` phase line and 3B-2 block (done with this spec).

## 5. Exit gate for 3B-2

1. All earlier tests (Phase 2, 3A, 3B-1, 3B-3) pass again.
2. Library and template schema tests pass; **every template passes the contrast rule**.
3. A library entry reaches the right requests and no others; mock answers are unchanged.
4. A Repo Map is built, is within its caps, is deterministic, follows the practice copy, is sent only with consent, and holds no source line or value.
5. A design item is queued last, measured, kept only if no kind of problem gets worse, undone otherwise, and removed by Undo this run.
6. Privacy and static tests pass (no new storage key, no new dependency, no network call added, live engine not in the browser bundle).
7. Real-browser run, mutation checks, and independent review are done (design 10 to 11).
8. `PHASE_3B2_REPORT.md` exists and lists what is **Unverified**.

## 6. Open questions (each has a default I will use if you say nothing)

1. **Repo Map needs the code-lines tick.** Default: yes (names come from code). Alternative: send it always (it holds no code lines, only names).
2. **Design upgrade may run in Autopilot**, with automatic undo if any width gets worse. Default: yes. Alternative: Review only, because taste cannot be measured.
3. **Design upgrade counts toward the 15 AI items.** Default: yes.
4. **One file only**, base look only (page, headings, links, buttons, inputs). Classes you wrote yourself keep their own look. Default: accept this limit and say it on screen.
5. **Python in the Repo Map** gets edges only, no names. Default: yes.
6. **Template choice only in the Run panel**, not in Chat. Default: yes.
7. **Library wording review.** The 28 titles are listed in design section 3. Default: I write the texts in W2 and you read them in the report, as for 3B-1's lesson cards. Alternative: I write a `content-draft.md` for you to approve before W2.

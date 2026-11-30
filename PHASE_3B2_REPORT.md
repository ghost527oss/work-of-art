# Phase 3B-2 report: Knowledge Library, Repo Map, and visual templates

**Status:** all eight tasks (W1 to W8) of spec 13 are built, tested, reviewed, and committed on branch `feat/3b-2-library-map`. The spec is on `spec/13-knowledge-library-repo-map-templates`.

`Current Active Phase` is **Phase 3 (Sub-phase 3B-2)**, as you authorised on 2026-11-29. I did not change it again. **Phase 4 is not started.** Moving on is your decision.

All numbers are real command output from this workspace. **Unverified** means it was not run here, with the reason.

## 1. In simple words

- **Recipes (the Knowledge Library).** PatchBay now holds 47 short "known fix" recipes in five plain JSON files: HTML (7), CSS (8), JavaScript (12), small servers (6), and Python (14, including Flask and FastAPI). Looking one up costs **no AI request**. You see it as **"Known recipe (no AI)"** next to a finding. The server also gives the best one or two to the AI (AI Chat, the crew run, and the Deep Audit) so its answer starts from a known fix. Each recipe is **locked to its language**: a Python recipe can never match an `.html` or `.js` file. The browser loads only the packs for the languages in your project.
- **Outline (the Repo Map, "Capsule").** A short text outline of your project: which file loads which, routes, and function and class names (JavaScript and Python). At most 3,000 characters. No code lines, no values. It goes to the AI only if you tick **"Let the AI read code lines"**, also for every Deep Audit window.
- **Templates and the Design upgrade.** Ten style presets (5 modern, 5 classic). In the Run panel you can pick one as **Design upgrade (optional)**. It is the **last** item of the run. The AI may only change **style** (PatchBay checks this itself). PatchBay measures the page at 375, 768, and 1024 px before and after. It **undoes the change by itself** if a new problem appears or an old one gets bigger. In Review you approve it. Autopilot may apply it. **Undo this run** removes it.
- Nothing new is stored in the browser. No new dependency. PatchBay's own screens are still black and white. `AI_MODE=mock` still works: recipes and the outline work, and the Design upgrade is skipped with a plain reason.

## 2. Evidence

| Check | Result |
|---|---|
| `npx vitest run` | **208 files, 4,285 tests, all passed** (start of 3B-2: 182 files, 3,608 tests) |
| `npm run typecheck` | exit 0 |
| `npm run build` | main file `index-Db8JP6hl.js` **926.05 kB, 292.44 kB gzip** (before 3B-2: 894.35 / 281.47). The five recipe packs are their own files, loaded only when needed: `html` 4.59 kB, `css` 5.23 kB, `javascript` 8.17 kB, `servers` 4.16 kB, `python` 9.02 kB. `acorn` unchanged. |
| `npm audit` | 0 vulnerabilities |
| Runtime dependencies | `acorn`, `react`, `react-dom`, `zod`. **No new dependency.** |
| Storage keys | unchanged (six). A static test proves no new one. |
| Code changed | 55 non-test files (+3,235, -79 lines) and 35 test files (+3,263, -7 lines) in 15 commits on this branch |
| Real-browser run (headless Chromium, the real Vite dev server, the real `/api` handlers, a scripted fake provider) | **70 of 70 checks passed** (live 65, mock 5) on the final code. Zero unexpected console errors. |
| Mutation checks (a deliberate bug is planted; a test must fail) | **72 of 72 killed** on the final code. 4 are "combined" rows where two redundant safety layers are removed together. First pass: 70 killed, 2 survived; I added tests for both (see 4). |
| Independent review (`semantic_reviewer`) | verdict *needs changes*: **9 findings (1 high, 4 medium, 4 low), all handled** (see 3). No privacy leak and no way for the AI to approve anything was found. |

### Gate (requirements section 5), item by item
| # | Item | Result |
|---|---|---|
| 1 | Earlier gates pass again | pass (all 3,608 earlier tests pass; one test pinned the phase line to 3B-3 and was updated to 3B-2 with your authorisation) |
| 2 | Library validation and template contrast | pass. Validation reads every file in `packs/` and has 19 tests, many with a deliberately bad fixture, that prove each check can fail. Every template passes all 7 contrast pairs. |
| 3 | Recipes reach the right requests only; `act` gets none; mock unchanged; only needed packs load | pass (tests, and the browser run: only the HTML, CSS, and JavaScript packs were fetched, never Python or servers) |
| 4 | Outline capped, deterministic, follows the practice copy, needs the tick (also for the audit), holds no code | pass (unit tests, sample tests, browser scenarios 2 and 10) |
| 5 | Design upgrade last, measured, kept only if nothing is worse, undone otherwise, removed by Undo this run | pass (tests; browser scenarios 3 to 6) |
| 6 | Privacy and static tests | pass (sentinels in names and files never reached the Log, storage, the bookmark, exports, or HTTP answers) |
| 7 | Browser run, mutation checks, review | done, see above |
| 8 | This report | here |

## 3. The independent review, and what I did

1. **High: nothing forced a Design upgrade to be style-only.** The prompt asked for it, but a bad answer that edited a word, a link, or a script would have been kept by Autopilot. **Fixed:** `designPatch.ts` refuses any template patch unless the file is a stylesheet, or a page whose text outside its `<style>` blocks is identical. It also refuses added imports, outside addresses, scripts, and `expression(`. My own hostile test then found that the first version was slow on a crafted page (92 seconds), so it is now a linear scan, tested with 100,000 repeats.
2. **Medium: a problem getting bigger was not seen** (only a new problem was). **Fixed:** for a Design upgrade, Autopilot also compares the measured size of each problem and undoes it if one got worse (bigger, or smaller for tap size, text size, and contrast).
3. **Medium: the target stylesheet could be a library file.** **Fixed:** `bootstrap`, `normalize`, `*.min.css`, `vendor`, `node_modules`, and similar are skipped. The screen now says only the page shown in the Sandbox is measured.
4. **Medium: map addresses could carry free text or URL parts.** **Fixed:** only `METHOD /path` is kept; outside calls show only a host name.
5. **Medium: a long focus path could be cut out of the map.** **Fixed:** the cut compares the shown form of the path.
6. **Low: the language lock was per request.** **Fixed:** each code window is searched only for recipes of its own file language.
7. **Low: a pack that failed to load was never retried.** **Fixed:** only a bad pack file is final.
8. **Low: the map was rebuilt for every request.** **Fixed:** up to 16 maps are remembered per project state.
9. **Low: the branch edits the phase line.** That was your explicit instruction; nothing to change.
Also fixed from the review (a gap that was already there, outside 3B-2): the file path in the prompt's code header is now treated as data too, so a file named `x</data>.js` cannot close the block.

## 4. What the real-browser and mutation work found

The unit tests were all green, and the browser run still found **two real problems** (plus one wording problem). Each is fixed with a regression test.
1. **Autopilot undid a good template.** On the sample site, the template's button rule gave white text to a button whose own class had a white background, a contrast problem the Visual Linter correctly caught. **Fix:** template CSS styles links, buttons, and form fields only when they have no `class`. Now Autopilot keeps the same template.
2. **A bad design change must not stay.** (Checked, not a bug: a template that made the page wider was undone, and History shows it only as "undone", which can be redone.)
3. **Wording:** the design item's row said "AI fix. Measured in the preview". It now says "Design upgrade".

The mutation checks found two **test gaps**: a "setting line shows a value" bug survived because a test used a substring match, and the final secret check on the map was only exercised through an HTML title. Both now have tests.

## 5. Deviations from the spec and choices you can reverse
- **47 recipes, not 28** (your update of 2026-11-29). `projectType` and `pattern` are plain words so new ones need no code change.
- **The audit prompt is cut in a different order.** A full 100-line window, a full outline, and two recipes are about 100 characters over the 12,000-character cap, and shortening the window would hurt the audit most. So for the audit the outline goes first, then the recipes, then the window. Other requests keep the old order.
- **Task ids W1 to W8** (not R1 to R7), to avoid mixing with requirement numbers.
- **Template CSS is narrower than the first design:** classed elements are left alone (see 4). The gradient goes on `header` without a class.
- **The Design upgrade is stricter than the spec's "count per kind":** it is undone if any problem key is new or any existing size got worse.
- **Select disabled only without the tick.** Live AI and a ready preview are not known to the panel, so the screen says the item is skipped, with a fixed reason, when they are missing (hint text under the select).
- **The F14-only files carry the 3B-2 note inside their F14 tag**, because a 3B-3 static test counts files by tag.
- **No "used N recipes" line** on the answer (decision R4.7).

## 6. Known limits
- A template changes the **base look of one file**. Classes you wrote keep their own look. If your own colours clash with the template, the change is undone.
- Only the **page shown in the Sandbox** is measured. A stylesheet shared with other pages is judged on that one page.
- **Taste is not measured.** "Nothing got worse" is not "it looks good". Undo this run removes it.
- The outline's names come from a **pattern scan, not a parser**: it misses names made by destructuring and may list a name inside a template string. Python lists only top-level `def` and `class` names.
- Page titles in the outline are page text (up to 60 plain characters). They have the same trust level as the code lines you tick to send.
- A free-tier request for a design item can cost up to 3 AI requests; it sits last, so a quota stop drops it first.
- Library entries are generic. They help the model start, they do not prove a bug or a fix.

## 7. Unverified
- **Real AI answer quality** with recipes, outlines, and templates (fake providers only), and real provider limits.
- A real **Vercel** deployment. Phones and touch. Browsers other than Chromium.
- **Dark-mode switching** is not built (one template is dark).
- The 20-change Autopilot cap with a design item (the fixture makes about 4 changes); covered by the 3B-3 tests.
- Pack loading from a real network with a failure (tested with a failing loader).

## 8. Decisions for you
1. **Pull request.** One is open for `feat/3b-2-library-map` into `main`. It is yours to review and merge. I did not merge it.
2. **More recipes.** Drop entries into the JSON packs (README has a short guide) and run `npm test`; the validation test checks them. Do you want me to generate more, or will you add them externally?
3. **Next:** Phase 4 (visual UI) or hardening first. I will not start either without your word.

## 9. Where things are
- Spec: `.kiro/specs/13-knowledge-library-repo-map-templates/` (`requirements.md`, `design.md`, `tasks.md`); PLAN nodes F13.1 to F13.8 and "F13 as built" in `traceability/PLAN.md`.
- Recipes: `src/skillbook/library/packs/*.json`. Outline: `src/engine/repoMap/`. Templates: `src/skillbook/templates/`. Design upgrade: `src/engine/designTarget.ts`, `designPatch.ts`, and the Run panel.
- Throw-away tools (outside the repo): `/projects/sandbox/p3b2-tools/` (`gen_packs.py`, `mutate.mjs`, `run3b2.mjs`, `server3b2.mjs`, the logs `mutation-final.txt`, `browser-results-live.json`, `browser-results-mock.json`, and screenshots in `shots/`). Review file: `/projects/sandbox/semantic-review/2026-11-29-070855-pr-local-3b2.md`.

## Addendum: the 998 uploaded recipes (PR #10)

**What is in it.** The 998 uploaded recipes (css 215, html 174, javascript 336, python 158, servers 115) sit in `src/skillbook/library/packs/` next to the 47 hand-written starter recipes: **1,045 recipes**, every id unique, every recipe still present. The starter recipes come first in each file because they are the only ones tied to a scan check.

**Two lookup rules (code).**
- A bare short word or tag (under 6 characters, like `let`, `null`, `<p>`) cannot bring a recipe by itself.
- What the user asked ranks first: a trigger text found in the question scores 10, a question keyword 3, and a trigger text found only in a code window 2.

**Trigger cleanup (data).** Rebuilt from the original upload plus the starter set, then checked against the three sample projects and against a scratch set of working code (1,511 JavaScript, 2,202 Python, 391 HTML, 782 CSS files from installed libraries, Python's standard library, and public CSS frameworks and Python web frameworks; kept outside the repo).
- 406 trigger texts removed: found in a sample file, found in 2 or more working files of the recipe's language, a tag every page has, a bare short word, or valid normal code (a feature or the fix).
- 5 tightened (`=[])` to `=[]):`, `={})` to `={}):`, `innerHTML` to `innerHTML = `), 30 added (the printed error form, such as `KeyError: '`, plus the visible symptom for three starter recipes, such as `Promise { <pending> }`), 30 error names moved to question keywords (such as `keyerror`).
- 2,513 question keywords removed: language and tool names, generic words, broad category words. The starter recipes' hand-written keywords were kept, except language names.
- 11 texts kept on purpose because they are the mistake itself (`eval(`, `shell=True`, bare `except:`, and others; see `RECIPE_TRIGGER_RULES.md`).
- Every change and its reason is in `RECIPE_TRIGGER_CHANGES.json`.

**Before and after.** Before is the PR #10 branch before the cleanup.

| Measure | Before | After |
|---|---|---|
| Sample files (23) that got a recipe with no bug present (Deep Audit or "explain") | 12 files, 17 recipes | **0** |
| Neutral questions (56: 14 questions on `.html`, `.css`, `.js`, `.py`) that got a recipe | 33 questions, 62 recipes | **0** |
| Real bugs (22 cases) that found the right recipe | 21 | **22** |
| Audit script flags (working-code set) | 300 (original data) | **0** |
| Pack files on disk (css / html / javascript / python / servers, kB) | 266 / 215 / 416 / 200 / 153 | 255 / 204 / 395 / 193 / 146 |
| Pack downloads after build (kB, gzip) | 180 / 145 / 282 / 135 / 106 (35.0 / 28.3 / 55.3 / 27.3 / 22.8) | 174 / 140 / 272 / 132 / 103 (34.9 / 28.2 / 54.9 / 27.2 / 22.7) |

The main file is unchanged (926.07 kB, 292.44 kB gzip). Packs still load only for the languages in the opened project.

**Checks (after the last edit).** `npx vitest run`: 209 files, 9,307 tests pass (new: `tests/libraryNoise.test.ts`, 29 tests). `npx tsc --noEmit`: 0 errors. `npx vite build`: ok. `npm audit`: 0 vulnerabilities. `node scripts/auditRecipeTriggers.mjs`: 0 flagged on the samples and on the working-code set. Real browser (headless Chromium, fake Gemini): 70 of 70 (live 65, mock 5).

**Not verified.** Answer quality with real Gemini; the quality of the 998 recipes' fix text itself (only the triggers were checked); trigger texts that are valid code but absent from the working-code set: I read the 190 pure-code texts it never contained one by one, and only skimmed the longer phrase-like ones.

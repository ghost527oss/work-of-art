# Tasks: 13 Knowledge Library, Repo Map, and Visual Templates (Phase 3, Sub-phase 3B-2)

Implements `design.md` for `requirements.md`, both in this folder. All tasks use `plan_id: P3B2-LIBRARY-MAP` and the F13 nodes in `traceability/PLAN.md`. Active product phase: **Phase 3, Sub-phase 3B-2** (PatchBay's own screens stay black-and-white wireframe, no animation, `AI_MODE=mock` stays the default).

**Status: batch "Go" for all of 3B-2 (W1 to W8, in order) was given by you on 2026-11-29, after the spec update of the same day.** It covers only this plan and scope, not Phase 4. It also covers the full verification (tests, typecheck, build, `npm audit`, real-browser run, mutation checks, independent review), `PHASE_3B2_REPORT.md`, and opening one pull request for you to review and merge. I do not merge it.

Task ids are **W1 to W8**. (The plan said "R1 to R7", but requirements are already numbered R1 to R13 in this spec, so the letter R would be confusing. W is not used by T, M, S, B, C, D, E, P, J, K, L, V, or A.)

## How each task runs

1. Edit only the files in the task's `scope`. Tag every new or changed source file with `// @node: F13.x`.
2. Run the task's verify command after the last edit and report the real exit code and counts. Commit the task (one commit per task).
3. With a batch Go: write a short progress note (task, commit, verify result) and continue with the next task.

**What stops the batch (I stop and ask you, and write nothing more until you answer):**
- Two consecutive verify failures on the same error (2-strike rule): I hand a read-only diagnosis to `bug-auditor` and wait.
- A task needs a file outside its scope, a new dependency, a change to a file in design 7.4, or a weakened existing assertion. (Changes listed in design 7.3 are approved: numbers, lists, and exact strings only.)
- W7 finds that the design item needs a change that is **not** in design 6.1 and 7.2 (for example a new run state or a new storage key).
- The measured map size breaks the 40% rule on a bundled sample (design 4.5): I report the numbers instead of loosening the rule.
- A template cannot pass the contrast rule without lowering the rule.
- A real conflict between this spec and the code that I can't resolve by adapting a call name.
- Anything that would delete or overwrite a file I did not create in this work.
- A privacy, sandbox, or "AI never approves" test fails in a way that suggests the design (not just the code) is wrong.
After W8 the batch ends. I report and return to `[MODE: DISCUSSION]`.

Rules for every task:
- **No new dependency.** Runtime dependencies stay `acorn, react, react-dom, zod`.
- No `eval`, `new Function`, `innerHTML`, or `dangerouslySetInnerHTML` in `src/`. All text is rendered as React text.
- **No library text, map text, template text, AI text, question text, file text, key, or provider error text** in the Log, History (diffs excepted), storage, the bookmark, errors, the Journal, or exports. Tests use sentinel values.
- **No new storage key.**
- New CSS uses only `#000` and `#fff`, no `transition`, no `animation`. Template colours never appear in PatchBay's own CSS or components.
- Browser code never imports `src/engine/live/`. Provider calls stay in `providers.ts`.
- Keep `AI_MODE=mock` working at every task.
- `scripts/traceability/*` do not exist. Approval is recorded in this chat. The checks are the `npm` commands.
- I do not change `Current Active Phase` again and do not start Phase 4.

## Branch and commits

Spec on `spec/13-knowledge-library-repo-map-templates` (from `main` after pull request #8 merged; updated and pushed before the first code commit). Code on `feat/3b-2-library-map` from the spec branch, **one commit per task**, a pull request after W8.

## Task index

| # | Node | Goal | Depends on |
|---|---|---|---|
| W1 | F13.1 | Limits file; contract fields `repoMap` and `templateId`; validators; cache key; baseline counts | 3B-3 |
| W2 | F13.2 | The library: JSON packs (47 starter recipes, Python included), schema, language lock, triggers, lazy loader, validation test, lookup | W1 |
| W3 | F13.3 | Library in AI requests (server, including Deep Audit) and the "Known recipe (no AI)" fold | W2 |
| W4 | F13.4 | Name reader (JavaScript, Python, HTML, CSS) and Repo Map builder (pure) and the sample size test | W1 |
| W5 | F13.5 | Repo Map in AI requests (including Deep Audit): context engine, prompt block, consent, notes | W1, W4 |
| W6 | F13.6 | The 10 templates: schema, data, CSS builder, contrast tests | W1 |
| W7 | F13.7 | Design upgrade item in the crew run: target, queue, request, keep-or-undo, bookmark, Run panel | W3, W5, W6 |
| W8 | F13.8 | Privacy, static, hostile, and exit-gate tests; mutation checks; browser run; review; README, PLAN, report | W1 to W7 |

## W1: Limits, contract fields, validators, cache key (F13.1)
- **Scope:** read the baseline and write down real numbers first (`npx vitest run` file and test counts, `npm run build` sizes). Then add `src/config/knowledgeLimits.ts` (design R10 values). `AIRequestSchema` + optional `repoMap` and `templateId`. `validateAIRequest` rules (design 4.4, 7.2). `aiCache` key parts, only when present. `buildLiveRequest` carries the two fields. The fields are accepted in mock requests too.
- **Files:** `src/config/knowledgeLimits.ts`, `src/types/contracts.ts`, `src/engine/aiValidate.ts`, `src/engine/aiCache.ts`, `src/engine/aiAssistant.ts`, `tests/knowledgeLimits.test.ts`, `tests/contracts.test.ts`, `tests/aiContracts.test.ts`, `tests/aiValidate.test.ts`, `tests/aiCache.test.ts`, `tests/aiStatic.test.ts`.
- **Done when:** every key without the new fields is byte-identical to before (a test pins it); a `repoMap` without the prefix, with a secret, or with `<data` is refused; `repoMap` is refused for `audit` and `act`; `templateId` is refused for any task but `suggest_change`, for two paths, and for an unknown id.
- **verify:** `npm run typecheck && npx vitest run tests/knowledgeLimits.test.ts tests/contracts.test.ts tests/aiContracts.test.ts tests/aiValidate.test.ts tests/aiCache.test.ts tests/aiStatic.test.ts`

## W2: The Knowledge Library (F13.2)
- **Scope:** `librarySchema.ts`, `libraryPacks.ts`, `loadPacks.ts`, `libraryServer.ts`, `renderEntry.ts`, `libraryLookup.ts`, `index.ts`; the five JSON packs with the **47 starter entries** of design 3.2 (written in plain English under design 3.3); `useLibraryPacks.ts`; re-export from `src/skillbook/index.ts`. Keep entry texts in the JSON files only.
- **Files:** `src/skillbook/library/*` (including `packs/*.json` and `packs/index.ts`), `src/hooks/useLibraryPacks.ts`, `src/skillbook/index.ts`, `tests/libraryValidation.test.ts`, `tests/libraryStarter.test.ts`, `tests/libraryLock.test.ts`, `tests/libraryLoad.test.ts`, `tests/libraryLookup.test.ts`, `tests/helpers/knowledgeFixtures.ts`.
- **Done when:** the validation test passes for every pack and fails on each bad fixture it is given; 40 to 50 starter entries (47) with a Python pack of at least 12 (14); unique ids across packs; no duplicates; every skill id exists; every entry renders in at most 600 characters; no `<data` text; no secret-looking text; the language lock holds in both false-match matrices; lazy loading requests only the packs a project needs; `pickEntries` is deterministic, returns at most 2, and fails closed with no path.
- **verify:** `npm run typecheck && npx vitest run tests/libraryValidation.test.ts tests/libraryStarter.test.ts tests/libraryLock.test.ts tests/libraryLoad.test.ts tests/libraryLookup.test.ts tests/scanSkills.test.ts tests/lessons.test.ts`

## W3: Library in AI requests and the offline fold (F13.3)
- **Scope:** `liveAssistant.ts` calls `pickEntries` (language lock, triggers, window text) for `explain`, `review_finding`, `suggest_change`, **and `audit`**, never `act`. `promptBuilder.ts` gets the `LIBRARY` block, the rule sentence, and the new cut step. `LibraryRecipe.tsx` and its mount in `FindingDetail.tsx`. Mock assistant unchanged.
- **Files:** `src/engine/live/liveAssistant.ts`, `src/engine/live/promptBuilder.ts`, `src/components/LibraryRecipe.tsx`, `src/components/FindingDetail.tsx`, `tests/libraryPrompt.test.ts`, `tests/libraryRecipeUi.test.tsx`, `tests/promptBuilder.test.ts`, `tests/liveAssistant.test.ts`, `tests/mockAssistant.test.ts`.
- **Done when:** a tied finding's request has a `LIBRARY` block in the prompt; an `audit` request gets one when its code window matches a trigger pattern of an entry in the file's language; `act` requests have none; an audit request without code lines gets none; the browser request holds no recipe text; the cut order works (a test with an oversized prompt drops the second entry before the second card); the mock answer is identical with and without the library; the fold shows for a tied finding, not for an untied one, and a request is never sent by it.
- **verify:** `npm run typecheck && npx vitest run tests/libraryPrompt.test.ts tests/libraryRecipeUi.test.tsx tests/promptBuilder.test.ts tests/liveAssistant.test.ts tests/mockAssistant.test.ts tests/aiInjection.test.ts tests/aiStatic.test.ts`

## W4: Name reader and Repo Map builder (F13.4)
- **Scope:** `readNames.ts` and `buildRepoMap.ts` (design 4.2, 4.3), pure. Uses `maskJs` from `sourceScan.ts` (read only). The sample size test of design 4.5.
- **Files:** `src/engine/repoMap/*`, `tests/readNames.test.ts`, `tests/repoMap.test.ts`, `tests/repoMapSamples.test.ts`, `tests/knowledgeHostile.test.ts` (map part), `tests/helpers/knowledgeFixtures.ts`.
- **Done when:** names come only from masked code (a name in a comment, a string, or a Python triple-quoted string is not listed); Python lists only top-level `def`, `async def`, and `class` names; at most 8 names; deterministic under shuffled input; both caps hold; a 100 KB minified one-line file is read in well under a second (a time guard, not a benchmark claim); a secret-looking name is dropped; not-loaded files say `unread`; python gets its top-level names; the three bundled samples meet the size rule.
- **verify:** `npm run typecheck && npx vitest run tests/readNames.test.ts tests/repoMap.test.ts tests/repoMapSamples.test.ts tests/knowledgeHostile.test.ts tests/connectionMap.test.ts`

## W5: Repo Map in AI requests (F13.5)
- **Scope:** lazy builder in `contextEngine.ts`; supplied by `useAssistant.ts`; `REPO MAP` block and line-wise cut in `promptBuilder.ts`; notes in the UI text. Only with the code-lines tick on.
- **Files:** `src/engine/contextEngine.ts`, `src/hooks/useAssistant.ts`, `src/engine/live/promptBuilder.ts`, `src/engine/aiAssistant.ts`, `src/engine/audit/auditRequest.ts`, `src/hooks/crewAuditStage.ts`, `src/hooks/useCrewRun.ts`, `tests/auditRequest.test.ts`, `tests/crewAudit.test.ts`, `tests/repoMapPrompt.test.ts`, `tests/contextEngine.test.ts`, `tests/promptBuilder.test.ts`, `tests/useAssistant.test.ts`.
- **Done when:** with the tick off, no map and the note says why (a Deep Audit never runs without the tick; a test proves no audit request carries a map without consent); with the tick on and a scan, the request carries a map built from the **practice copy** (an approved change that renames a function changes the map); no scan gives no map and a fixed note; a prompt that is too large loses map lines from the end but keeps the first line and the focus lines; `neutral()` is applied; the crew AI stage requests and each Deep Audit chunk request carry a map built with that chunk's file as the focus file.
- **verify:** `npm run typecheck && npx vitest run tests/repoMapPrompt.test.ts tests/contextEngine.test.ts tests/promptBuilder.test.ts tests/useAssistant.test.ts tests/crewAiStage.test.ts tests/auditRequest.test.ts tests/crewAudit.test.ts tests/aiPrivacy.test.ts`

## W6: The 10 templates (F13.6)
- **Scope:** `templateSchema.ts`, `templates.ts` (design 5.1), `fonts.ts`, `templateCss.ts`, `index.ts`. Fill `surface`, `muted`, `accent`, `border`, radius, spacing, layout, and `notes` for each template. Adjust a value only to make a rule pass.
- **Files:** `src/skillbook/templates/*`, `tests/templateData.test.ts`, `tests/templateContrast.test.ts`, `tests/templateCss.test.ts`.
- **Done when:** 10 templates, 5 modern and 5 classic, all different; every R8 pair passes with the real `contrastRatio`; `templateCss` is at most 1,800 characters and 30 lines for every template; a fuzz test over random valid templates never produces a forbidden character or `url(`; the output passes `cssCheck` with no finding.
- **verify:** `npm run typecheck && npx vitest run tests/templateData.test.ts tests/templateContrast.test.ts tests/templateCss.test.ts tests/colors.test.ts tests/cssCheck.test.ts`

## W7: Design upgrade item in the crew run (F13.7)
- **Scope:** **First read, in full,** `crewQueue.ts`, `crewAiStage.ts`, `runVerify.ts`, `useCrewRun.ts`, `crewRunState.ts`, `runStorage.ts`, and `CrewRunPanel.tsx`, and write the exact edit list into the task note. Then: `designTarget.ts`; the `scan.frontend.design-upgrade` skill and one lesson card; the `design` origin and one extra queue item; the second request path in the AI stage; `decideKeep` rule for a design item; the bookmark id rule; the TEMPLATE block and rules in `promptBuilder.ts` (the server looks the template up by id); `DesignUpgradePick.tsx` in the Run panel.
- **Files:** `src/engine/designTarget.ts`, `src/skillbook/scanSkills.ts`, `src/skillbook/playbook.ts`, `src/engine/crewQueue.ts`, `src/hooks/crewAiStage.ts`, `src/engine/runVerify.ts`, `src/hooks/useCrewRun.ts`, `src/store/crewRunState.ts`, `src/store/runStorage.ts`, `src/engine/live/promptBuilder.ts`, `src/engine/live/liveAssistant.ts`, `src/hooks/useAssistant.ts`, `src/components/DesignUpgradePick.tsx`, `src/components/CrewRunPanel.tsx`, `src/styles.css`, `tests/designTarget.test.ts`, `tests/designQueue.test.ts`, `tests/designRun.test.ts`, `tests/crewQueue.test.ts`, `tests/runVerify.test.ts`, `tests/runStorage.test.ts`, `tests/scanSkills.test.ts`, `tests/lessons.test.ts`, `tests/crewRunUi.test.tsx`.
- **Done when:** the item is last; it counts toward the 15 AI items and the 35 requests and is the first thing a cap cuts; it is skipped in mock mode and without consent with fixed reasons; Review waits for Approve; Autopilot keeps it only when no problem kind gets worse at any of the three widths and the re-scan is clean, and undoes it otherwise; an unmeasurable result is never auto-kept; Undo this run removes it; the bookmark accepts `design:<known id>` and refuses everything else; the Run panel select is black and white and shows hex text, not coloured boxes; a rate limit is never a try.
- **verify:** `npm run typecheck && npx vitest run tests/designTarget.test.ts tests/designQueue.test.ts tests/designRun.test.ts tests/crewQueue.test.ts tests/runVerify.test.ts tests/runStorage.test.ts tests/crewRunUi.test.tsx tests/crewRun.test.ts tests/crewAiStage.test.ts tests/runUndo.test.ts tests/scanSkills.test.ts tests/lessons.test.ts`

## W8: Privacy, static, hostile, and gate tests; mutation checks; browser run; review; docs; report (F13.8)
- **Scope:** `knowledgePrivacy.test.ts`, `knowledgeStatic.test.ts`, `knowledgeHostile.test.ts` (complete), `phase3b2Gate.test.ts`. Then the mutation checks (design 11, about 41 rows) with a throw-away script outside the repo (as in 3B-3), the real-browser run (design 10) with the scripted fake providers, and an independent review (`semantic_reviewer`). Fix what they find (each fix with a regression test). Then `README.md` (with a "How to add recipes" guide), the "F13 as built" notes in `traceability/PLAN.md`, and `PHASE_3B2_REPORT.md` (plain English, real numbers, Unverified items, decisions for you).
- **Files:** the four test files above, `tests/helpers/knowledgeFixtures.ts`, `README.md`, `traceability/PLAN.md`, `PHASE_3B2_REPORT.md`. Review fixes may touch any file already in scope of W1 to W7.
- **Done when:** the gate in requirements section 5 holds with real command output.
- **verify:** `npm run typecheck && npx vitest run && npm run build && npm audit`

## Exit gate summary (copied from requirements section 5, for the report)
1. Earlier tests pass again. 2. Schema and contrast tests pass. 3. Library reaches the right requests only (not `act`); the language lock holds; only needed packs load; mock unchanged. 4. Map is capped, deterministic, follows the practice copy, needs consent, holds no source lines or values. 5. Design item is last, measured, kept only if nothing gets worse, undone otherwise, removed by Undo this run. 6. Privacy and static tests pass. 7. Browser run, mutation checks, and review are done. 8. `PHASE_3B2_REPORT.md` exists.

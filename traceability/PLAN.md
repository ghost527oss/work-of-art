# PLAN

> plan_id: `P1-ING` — Repository Ingestion (spec `.kiro/specs/01-repository-ingestion/`). Active product phase: Phase 1 (Skeleton, black-and-white wireframe).
> Status: draft for approval. No node is approved for modification. `scripts/traceability/*` do not exist yet, so `verify:` commands call npm/vitest directly.
> Note: `Files` and `Depends on` lines are additions to the starter format.

## F1 — Repository Ingestion
Contract: Given a public GitHub URL (or a bundled sample), produce a validated, coverage-accurate `RepoSnapshot` with a full tree inventory, reporting real pipeline stages. No AI calls, no classification beyond a placeholder, no preview.

### F1.0 — Project scaffold
- Inputs: none
- Outputs: Vite + React + TypeScript project that typechecks, builds, and runs vitest
- Invariants: runtime deps limited to `react`, `react-dom`, `zod`; `"type": "module"`; no router/state/HTTP libraries
- Files: `package.json`, `tsconfig.json`, `vite.config.ts`, `vercel.json`, `index.html`, `.gitignore`, `src/main.tsx` (empty placeholder, replaced in F1.7), `README.md`, `.env.example`
- Depends on: none
- verify: `npm run typecheck && npm run build`

### F1.1 — Contracts and budgets
- Inputs: blueprint contracts, design section 6 and 7
- Outputs: zod schemas and inferred types; `BUDGETS`; coverage consistency checker
- Invariants: one source of truth for each type; `RepoRequest` is strict; coverage consistency rejects counts that disagree with entry statuses
- Files: `src/types/contracts.ts`, `src/config/budgets.ts`, `tests/contracts.test.ts`
- Depends on: F1.0
- verify: `npx vitest run tests/contracts.test.ts`

### F1.2 — Repository URL parsing and validation
- Inputs: free text from the user, or owner/repo/ref from a request
- Outputs: `{owner, repo, ref?}` or a typed validation error
- Invariants: only `github.com` accepted; character sets and lengths enforced; no network access
- Files: `src/engine/repoUrl.ts`, `tests/repoUrl.test.ts`
- Depends on: F1.1
- verify: `npx vitest run tests/repoUrl.test.ts`

### F1.3 — Inventory, file selection, coverage
- Inputs: GitHub tree entries, optional `scope`, budgets
- Outputs: `RepoInventory`, per-file load plan, `RepoCoverage`
- Invariants: no tree entry dropped silently; coverage derived from entry statuses in one pass; `sourceAnalysisComplete` false whenever any supported file is not fully loaded (including over-ceiling and binary files) or the tree is incomplete; dropped entries mark the tree incomplete; deterministic ordering
- Files: `src/engine/repoInventory.ts`, `src/engine/fileSelector.ts`, `tests/repoInventory.test.ts`, `tests/fileSelector.test.ts`
- Depends on: F1.1, F1.2
- verify: `npx vitest run tests/repoInventory.test.ts tests/fileSelector.test.ts`

### F1.4 — GitHub source and ingestion pipeline
- Inputs: `RepoRequest`, injected `fetch`, optional token, `AbortSignal`, event sink
- Outputs: `RepoSnapshot` and ordered `IngestEvent`s, or a typed `IngestError`
- Invariants: only `api.github.com` and `raw.githubusercontent.com` are called and redirects must end on them over https; token only to the API host and only server-side; `requirePublic` rejects private or unconfirmed repositories as `not_found`; non-OK bodies are cancelled; per-request timeout; file-level failures and rate limits degrade to a partial snapshot; abort leaves no result
- Files: `src/engine/githubSource.ts`, `src/engine/ingestPipeline.ts`, `tests/githubSource.test.ts`, `tests/ingestPipeline.test.ts`
- Depends on: F1.1, F1.2, F1.3
- verify: `npx vitest run tests/githubSource.test.ts tests/ingestPipeline.test.ts`

### F1.5 — `/api/repo` endpoint and NDJSON stream
- Inputs: HTTP request, environment (`GITHUB_TOKEN` optional)
- Outputs: NDJSON stream of `IngestEvent`s, or JSON `405/400`
- Invariants: strict method/size/JSON/schema checks; no client-supplied URLs; no file content or secrets in logs; client disconnect aborts upstream work; a configured token only loads confirmed-public repositories
- Files: `api/repo.ts`, `src/engine/ndjson.ts`, `vite.config.ts` (dev middleware), `tests/repoApi.test.ts`
- Depends on: F1.4
- verify: `npx vitest run tests/repoApi.test.ts`

### F1.6 — Samples and client fetcher
- Inputs: user target or sample id; `/api/repo`; optional browser fallback
- Outputs: validated `RepoSnapshot` with events; labelled fallback notice
- Invariants: every response validated before use; fallback only on the allowed failure classes and only when enabled; a failure never yields a sample unless the user chose one; samples go through the same pipeline code and satisfy the coverage invariants
- Files: `src/engine/repoFetcher.ts`, `src/data/sampleRepos.ts`, `tests/repoFetcher.test.ts`, `tests/samples.test.ts`
- Depends on: F1.4, F1.5
- verify: `npx vitest run tests/repoFetcher.test.ts tests/samples.test.ts`

### F1.7 — Store and wireframe UI
- Inputs: ingestion events, snapshot, user actions
- Outputs: Start, Loading, and Studio-stub screens; coverage panel with scoped-load picker
- Invariants: store performs no network calls; stage status changes only via events; `done` only after validation; no percentage shown without known totals; black-and-white only, no animation; one `AbortController` per run, aborted on cancel/retry, and unmount also cancels the run in the store; the folder picker is offered only when the tree is complete
- Files: `src/store/useStudioStore.ts`, `src/hooks/useIngestion.ts`, `tests/useIngestion.test.ts`, `src/components/StartScreen.tsx`, `src/components/LoadingScene.tsx`, `src/components/StudioLayout.tsx`, `src/components/CoveragePanel.tsx`, `src/App.tsx`, `src/main.tsx`, `src/styles.css`, `tests/store.test.ts`
- Depends on: F1.1, F1.6
- verify: `npm run typecheck && npx vitest run tests/store.test.ts tests/useIngestion.test.ts && npm run build`
- manual gate (Unverified until run): Start to Loading to Studio for a sample and for one small public repository, zero console errors

### F1 gate
- verify: `npm run typecheck && npx vitest run && npm run build`

---

> plan_id: `P1-AI` — Mock AI Adapter (spec `.kiro/specs/02-mock-ai-adapter/`). Active product phase: Phase 1. Status: draft for approval; no node is approved for modification. `AI_MODE=mock` only: no provider keys, no external AI calls.

## F2 — Mock AI Adapter
Contract: A user-chosen request goes to `POST /api/assistant` and gets back a deterministic, labelled mock `AIResult` in the contract Phase 3 will keep. The panel renders all four response types as plain text. Nothing can be applied, no AI model is called, and no secret reaches a result, a log, or an error.

### F2.1 — AI contracts, limits, and validation
- Inputs: raw request objects, results, and the limits
- Outputs: `AIRequest`, `AIResponse`, `AIResult` schemas; `AI_LIMITS`; `validateAIRequest`; `validateAIResult`
- Invariants: strict request schema; a malformed request is `invalid_request`, never merely `oversized`; messages name fields and never repeat values; every `evidencePaths` and `affectedPaths` entry is within `selectedPaths`; paths that look like secrets are rejected
- Files: `src/types/contracts.ts`, `src/config/aiLimits.ts`, `src/engine/aiValidate.ts`, `tests/aiContracts.test.ts`, `tests/aiValidate.test.ts`
- Depends on: F1.1, F1.2
- verify: `npm run typecheck && npx vitest run tests/aiContracts.test.ts tests/aiValidate.test.ts`

### F2.2 — Secret redaction
- Inputs: any string or JSON value
- Outputs: redacted text with a count and kinds; `containsSecret`
- Invariants: fixed named patterns only; idempotent; never throws; replaces matches with `[REDACTED:<kind>]`; type annotations such as `token: string` survive
- Files: `src/engine/redact.ts`, `tests/redact.test.ts`
- Depends on: none
- verify: `npx vitest run tests/redact.test.ts`

### F2.3 — Unified diff and mock responder
- Inputs: a validated, redacted `AIRequest` and a redaction count
- Outputs: a deterministic `AIResponse`; a one-line-insert unified diff
- Invariants: pure (no clock, randomness, or environment); never echoes the instruction; response type follows the selected-file-count rule; mock notice is the first `limitations` or `risks` entry; the diff is valid, inserts one line, removes none, touches only the selected path, and applies to the redacted content
- Files: `src/engine/unifiedDiff.ts`, `src/engine/mockAssistant.ts`, `tests/helpers/applyDiff.ts`, `tests/unifiedDiff.test.ts`, `tests/mockAssistant.test.ts`
- Depends on: F2.1, F2.2
- verify: `npx vitest run tests/unifiedDiff.test.ts tests/mockAssistant.test.ts`

### F2.4 — `/api/assistant` endpoint and dev routes
- Inputs: HTTP request, environment (`AI_MODE` only)
- Outputs: `200` `AIResult`, or a JSON error with `405/400/413/501/500`
- Invariants: mode is checked before the body; `live` and unknown values return `unsupported`; reads no environment variable except `AI_MODE`; makes no outbound request; stateless; logs no instruction, content, path, or secret; stops on client disconnect
- Files: `api/assistant.ts`, `src/engine/httpBody.ts`, `vite.config.ts` (dev route table), `README.md`, `tests/assistantApi.test.ts`
- Depends on: F2.1, F2.2, F2.3
- verify: `npx vitest run tests/assistantApi.test.ts`

### F2.5 — Client service
- Inputs: a snapshot, form values, an abort signal
- Outputs: a validated `AIRequest`, or a validated `AIResult`, or a typed error
- Invariants: all `/api/assistant` calls are made here; an invalid request makes no network call; contents are sent only on opt-in and only from `loaded` files; a response that fails validation is never shown; no browser-side substitute response exists
- Files: `src/engine/aiAssistant.ts`, `tests/aiAssistant.test.ts`
- Depends on: F2.1, F2.4
- verify: `npx vitest run tests/aiAssistant.test.ts`

### F2.6 — Store slice, actions, and controller
- Inputs: assistant events and snapshot changes
- Outputs: `ai` state, session-log entries, `createAssistantController`
- Invariants: stale request ids are ignored; one request at a time; the slice and log never hold instruction text or file content; the slice clears when the snapshot is replaced or cleared and any pending request is aborted; `dispose` cancels a pending request
- Files: `src/store/aiSlice.ts`, `src/store/aiActions.ts`, `src/store/useStudioStore.ts`, `src/hooks/useAssistant.ts`, `tests/aiState.test.ts`, `tests/useAssistant.test.ts`
- Depends on: F1.7, F2.5
- verify: `npm run typecheck && npx vitest run tests/aiState.test.ts tests/useAssistant.test.ts tests/store.test.ts`

### F2.7 — AI panel
- Inputs: the store, the assistant controller
- Outputs: the wireframe panel and response view in the Studio stub
- Invariants: always labelled mock; all text rendered as text, never HTML; no Apply, Approve, or Reject control; no color or animation; works by keyboard and touch; empty, pending, error, and cancel states; no horizontal page overflow at 375 px
- Files: `src/components/AIAssistantPanel.tsx`, `src/components/AIResponseView.tsx`, `src/components/StudioLayout.tsx`, `src/App.tsx`, `src/styles.css`, `vite.config.ts` (vitest include line), `tests/aiResponseView.test.tsx`
- Depends on: F2.6
- verify: `npm run typecheck && npx vitest run && npm run build`
- manual gate (Unverified until run): headless browser run for all four response types plus error, empty, pending, and cancel; zero console errors

### F2 gate
- verify: `npm run typecheck && npx vitest run && npm run build`
- Phase 1 core-loop evidence (with F1): live dev-server run of all four request shapes with no unhandled server error

---

> plan_id: `P2A-SHELL` — Studio Shell (spec `.kiro/specs/03-studio-shell/`). Active product phase: Phase 2, Sub-phase 2A. Status: draft for approval; no node is approved for modification. Black-and-white wireframe, no animation, `AI_MODE=mock` only, no new dependency. `scripts/traceability/*` do not exist, so `verify:` commands call npm/vitest directly.

## F3 — Studio Shell
Contract: The Studio screen has a left area, a vertical 6-button toolbar on the far right edge, and one right-hand panel that opens, closes, collapses, and switches between two widths. Skeleton Crew (Screen 4) and Domain Debugging (Screen 5) exist as empty pages without the toolbar. The panel layout is saved in browser storage and restored. The current screen is kept as plain data in a store so the whole session (repository address, screen, layout, edits, Log, History) can be saved and restored by a later sub-phase; 2A saves only the layout. Existing Studio features and the AI panel keep working. No action list, chat commands, scanner, sandbox, or editor.

### F3.1 — Layout state, saved layout, store and hook
- Inputs: panel and width actions; a storage object
- Outputs: `LayoutState { openPanel, collapsed, width }`, saved record, `layoutStore`, `useLayout`, `useLayoutPersistence`
- Invariants: `collapsed` implies a panel is open; a no-op returns the same object; the saved record has exactly four fields plus a version and is under 200 bytes; bad, missing, oversized, or old data gives the default; blocked or full storage never throws or shows an error; no repository data, text, or secret is stored; slice and storage files import nothing from React, the engine, `api/`, or the AI store
- Files: `src/store/layoutSlice.ts`, `src/store/layoutStorage.ts`, `src/hooks/useLayout.ts`, `tests/layoutState.test.ts`, `tests/layoutStorage.test.ts`
- Depends on: F1.7 (`createStore`)
- verify: `npm run typecheck && npx vitest run tests/layoutState.test.ts tests/layoutStorage.test.ts`

### F3.2 — Screen navigation and screen store
- Inputs: navigation actions; the experience stage
- Outputs: `ShellView` (studio, skeleton, domain with an area) as plain data, `AREAS`, `toolbarVisible`, `viewWhenStudio`, `shellStore`, `useShellView`, `shellActions`, `useShellReset`
- Invariants: the pure file imports nothing from React, the engine, or the stores; a move that is not allowed returns the same object; the toolbar is visible only on the Studio screen; the view is plain data that survives a JSON round trip; the view lives in a store, not a component, so a restore step can set it; it returns to the Studio screen only when the experience leaves `studio`; not saved in 2A and no browser storage use
- Files: `src/store/shellView.ts`, `src/hooks/useShell.ts`, `tests/shellView.test.ts`
- Depends on: none
- verify: `npm run typecheck && npx vitest run tests/shellView.test.ts`

### F3.3 — Toolbar, panel frame, placeholder panel
- Inputs: props only
- Outputs: `StudioToolbar` (Edit, AI Chat, Log, History, Journal, Skeleton Crew), `PanelFrame` (collapse, width, close, closed), `PlaceholderPanel`, shell CSS
- Invariants: six buttons in fixed order; `aria-pressed` on the five panel buttons; the panel body stays mounted when collapsed or closed; text rendered as text; black and white only, no transition or animation; no Apply, Approve, Reject, Pause, Resume, or Stop control
- Files: `src/components/StudioToolbar.tsx`, `src/components/PanelFrame.tsx`, `src/components/PlaceholderPanel.tsx`, `src/styles.css`, `tests/studioShell.test.tsx`
- Depends on: F3.1
- verify: `npm run typecheck && npx vitest run tests/studioShell.test.tsx`

### F3.4 — Screens 4 and 5
- Inputs: props only
- Outputs: `SandboxPlaceholder`, `SkeletonCrewScreen`, `DomainScreen`
- Invariants: plain text and buttons only; no toolbar; area names come from `AREAS`; black and white only
- Files: `src/components/SandboxPlaceholder.tsx`, `src/components/SkeletonCrewScreen.tsx`, `src/components/DomainScreen.tsx`, `src/styles.css`, `tests/screens.test.tsx`
- Depends on: F3.2, F3.3
- verify: `npm run typecheck && npx vitest run tests/screens.test.tsx tests/studioShell.test.tsx`

### F3.5 — Studio rewiring
- Inputs: the existing store, layout store, snapshot, existing callbacks
- Outputs: the new Studio screen with Project info in the left area, the Log panel, and the AI panel kept mounted behind the AI Chat button
- Invariants: every existing Studio behavior and text is kept (scoped reload, cancel, retry, dismiss, Back to Start, coverage, inventory, log); the AI panel never unmounts while the Studio screen is shown; leaving Studio returns to Screen 3 and a remount or background reload keeps the screen; the Studio reads the snapshot, screen, and layout only from stores (session restore later needs no change here); Back to Start does not reset the layout; no existing test is edited
- Files: `src/components/ProjectInfo.tsx`, `src/components/LogPanel.tsx`, `src/components/StudioLayout.tsx`, `src/App.tsx`, `src/styles.css`, `tests/studioLayout.test.tsx`
- Depends on: F3.1, F3.2, F3.3, F3.4, F2.7
- verify: `npm run typecheck && npx vitest run && npm run build`
- manual gate (Unverified until run): headless browser run of every item in `requirements.md` section 6, item 7; zero console errors

### F3 gate
- verify: `npm run typecheck && npx vitest run && npm run build`
- Sub-phase 2A gate (build-phases.md): layout survives refresh; rapid clicks cause no desync

---

> plan_id: `P2B-HARNESS` — Action Harness (spec `.kiro/specs/04-action-harness/`). Active product phase: Phase 2, Sub-phase 2B. Status: draft for approval; no node is approved for modification. Depends on 2A (`P2A-SHELL`) being built. Black-and-white wireframe, no animation, `AI_MODE=mock` only, no new dependency, no AI call from any 2B code. `scripts/traceability/*` do not exist, so `verify:` commands call npm/vitest directly.

## F4 — Action Harness
Contract: One short list of safe actions (help, status, start, pause, resume, step, stop, approve, reject, undo, redo, open, reset) that the user runs by typing fixed words in AI Chat. A labelled offline practice run gives the controls something to act on, and its proposals are approved or rejected by typed word or by card button. Approved changes go to an in-memory practice copy with Undo and Redo. One always-visible Stop button. Opening Edit pauses automation. Log and History are real and saved per repository. No scanner, sandbox, editor, or AI call.

### F4.1 — Diff apply, reverse, and fingerprint
- Inputs: file text and a unified diff
- Outputs: `applyUnifiedDiff`, `reverseUnifiedDiff`, `hashText`
- Invariants: pure; exact matching with no fuzz; every failure returns a reason and no partial text; reverse then apply restores the text exactly (including CRLF and no final newline); never throws; no React, store, or network imports; agrees with the independent test-side applier
- Files: `src/engine/diffApply.ts`, `tests/diffApply.test.ts`
- Depends on: F2.3 (`buildInsertDiff` fixtures)
- verify: `npm run typecheck && npx vitest run tests/diffApply.test.ts`

### F4.2 — Limits and command parser
- Inputs: free text typed in AI Chat
- Outputs: `ACTIONS`, `PANEL_WORDS`, `parseCommand` returning `command`, `refused`, or `none`; `WORK_LIMITS`
- Invariants: pure; only an exact action name (with at most one panel word for `open`) is a command; a two-word near miss is refused with the correct form; three or more words are never a command; never throws; no React, store, or network imports; limits provisional
- Files: `src/config/workLimits.ts`, `src/engine/commands.ts`, `tests/commands.test.ts`
- Depends on: none
- verify: `npm run typecheck && npx vitest run tests/commands.test.ts`

### F4.3 — Practice script and practice copy
- Inputs: a snapshot; the applied history
- Outputs: a deterministic script of at most 8 steps or `null`; `practiceContent(snapshot, applied, path)`
- Invariants: same snapshot gives the same script; only fully loaded, safe, small, secret-free files are used; proposals are zero-context diffs holding no repository content; the snapshot is never mutated; no network, no AI, no `mockAssistant` import
- Files: `src/engine/practiceScript.ts`, `tests/practiceScript.test.ts`
- Depends on: F4.1, F4.2, F2.2 (`redact`), F2.3 (`buildInsertDiff`)
- verify: `npm run typecheck && npx vitest run tests/practiceScript.test.ts`

### F4.4 — Work state
- Inputs: run, proposal, and history actions
- Outputs: `WorkState` and pure transitions
- Invariants: at most one proposal; `awaiting_decision` iff a proposal exists; `idle` implies no proposal; at most 50 history entries; every refusal returns the same object; repeated pause, resume, stop, and approve end where the first press ends; plain data that survives a JSON round trip (except chat and run counter); no imports from React, stores, network, or AI
- Files: `src/store/workSlice.ts`, `tests/workState.test.ts`
- Depends on: F4.1, F4.2, F4.3
- verify: `npm run typecheck && npx vitest run tests/workState.test.ts`

### F4.5 — Work actions and store integration
- Inputs: commands, ticks, Edit-open events
- Outputs: whole-state actions with Log entries; effects `cancel_ai`, `clear_slot`, `open_panel`; `openPanelById`; `StudioState.work`
- Invariants: one command is one atomic update of run, history, log, and chat; Log entries hold paths and fixed phrases only, never instruction text, content, secrets, or diffs; stale ticks change nothing; existing tests pass unedited; no import cycle
- Files: `src/store/workActions.ts`, `src/store/useStudioStore.ts`, `src/store/layoutSlice.ts`, `tests/workActions.test.ts`, `tests/workStore.test.ts`
- Depends on: F4.4, F3.1
- verify: `npm run typecheck && npx vitest run tests/workActions.test.ts tests/workStore.test.ts tests/store.test.ts tests/aiState.test.ts tests/layoutState.test.ts`

### F4.6 — Saved work
- Inputs: the work state, the log, a storage object, a loaded snapshot
- Outputs: the saved record under `patchbay.work.v1`; the restore result
- Invariants: one slot keyed by repository; strict schema and size limits; no file content, secrets, AI text, chat lines, or mode saved; a running run is saved paused; the log is restored once per page load; a fingerprint mismatch discards history, run, and proposal but keeps the log; applied changes are never dropped silently; blocked or full storage never throws
- Files: `src/store/workStorage.ts`, `src/store/workActions.ts` (`restoreWork`), `tests/workStorage.test.ts`
- Depends on: F4.1, F4.4, F4.5
- verify: `npm run typecheck && npx vitest run tests/workStorage.test.ts tests/workActions.test.ts`

### F4.7 — Harness controller
- Inputs: text commands, button presses, the studio store, the layout store, services
- Outputs: `createHarnessController`, `useHarness`
- Invariants: at most one timer; ticks are guarded by run id and position; a button press and a typed command share one code path; no save before restore finishes for the current snapshot; opening Edit pauses and closing it does not resume; Stop and reset cancel a pending AI request; `dispose` clears the timer and both subscriptions; no fetch or AI service import
- Files: `src/hooks/useHarness.ts`, `tests/harnessController.test.ts`
- Depends on: F4.5, F4.6, F3.1
- verify: `npm run typecheck && npx vitest run tests/harnessController.test.ts`

### F4.8 — Stop bar, proposal card, History, Edit panel
- Inputs: props only
- Outputs: `StopBar`, `ProposalCard`, `HistoryPanel`, `EditPanel`, styles
- Invariants: text rendered as text; the only buttons are Stop, Approve, and Reject; no Pause, Resume, or Step button; black and white only, no transition or animation; usable by keyboard and touch
- Files: `src/components/StopBar.tsx`, `src/components/ProposalCard.tsx`, `src/components/HistoryPanel.tsx`, `src/components/EditPanel.tsx`, `src/styles.css`, `tests/harnessUi.test.tsx`
- Depends on: F4.4
- verify: `npm run typecheck && npx vitest run tests/harnessUi.test.tsx`

### F4.9 — Wiring into Chat, Log, Studio, and App
- Inputs: the controller, the existing panels
- Outputs: command hand-off in AI Chat, replies and card in the chat panel, Stop bar on Screens 3, 4, and 5, real Log, History, and Edit panels
- Invariants: ordinary text still goes to the AI exactly as before; command text never reaches the AI; AI Chat patch proposals stay display-only; every existing test passes unedited
- Files: `src/components/AIAssistantPanel.tsx`, `src/components/LogPanel.tsx`, `src/components/StudioLayout.tsx`, `src/App.tsx`, `src/styles.css`, `tests/harnessUi.test.tsx`
- Depends on: F4.5, F4.7, F4.8, F3.5, F2.7
- verify: `npm run typecheck && npx vitest run && npm run build`
- manual gate (Unverified until run): headless browser run of every item in `requirements.md` section 6, item 11; zero console errors

### F4 as built (2B)
- F4.1: `reverseUnifiedDiff` swaps the two `@@` range tokens as written, so reversing twice returns the exact original text. It returns `null` for an unreadable diff.
- F4.6: a restored run script and waiting proposal must equal the rebuilt practice script and practice diff, otherwise the saved work is discarded. Saved Log messages pass through `redact`.
- F4.9: `StudioLayout` and `AIAssistantPanel` take an optional `harness` prop (no Stop bar without it). Three assertions in `tests/studioLayout.test.tsx` that checked the 2A placeholders (Log note, History, Edit) were updated because 2B replaces those placeholders.

### F4 gate
- verify: `npm run typecheck && npx vitest run && npm run build`
- Sub-phase 2B gate (build-phases.md): every command updates state predictably, survives a refresh (through restore), and handles repeated commands

---

> plan_id: `P2C-UNDERSTAND` — Project Understanding (spec `.kiro/specs/05-project-understanding/`). Active product phase: Phase 2, Sub-phase 2C. Status: draft for approval; no node is approved for modification. Depends on 2A (`P2A-SHELL`) and 2B (`P2B-HARNESS`) being built. Black-and-white wireframe, no animation, `AI_MODE=mock` only, no new dependency, no network and no AI call from any 2C code. `scripts/traceability/*` do not exist, so `verify:` commands call npm/vitest directly.

## F5 — Project Understanding
Contract: For the loaded repository, PatchBay works out offline what role each file plays (labels, confidence, and plain-English reasons from a built-in skill-book), puts unsure files in Needs Review, lets the user correct labels (saved, logged), and maps the real connections between files (imports, page loads, API calls and routes, settings names) for JavaScript, TypeScript, HTML, CSS, and basic Python, with each link marked Confirmed, Inferred, or Broken. The analysis is the real `classifying` stage of the Loading screen, after the sources are loaded. Results appear in a Project understanding section in Project info, below the Sandbox. Every limit reached makes the result Partial with a reason. Security is shown as "pending scan (2D)". No scanner findings, no AI, no network.

### F5.1 — Limits and skill-book v1
- Inputs: none
- Outputs: `UNDERSTANDING_LIMITS`, `SKILLBOOK` (version and 31 sort skills), `skillById`
- Invariants: unique stable ids; every skill has strength, label from the existing label set, clue family, and a plain-English explanation without banned jargon; the book is frozen; data only; no React, store, engine, or network imports
- Files: `src/config/understandingLimits.ts`, `src/skillbook/types.ts`, `src/skillbook/sortSkills.ts`, `src/skillbook/index.ts`, `tests/skillbook.test.ts`
- Depends on: F1.1 (label set)
- verify: `npm run typecheck && npx vitest run tests/skillbook.test.ts`

### F5.2 — Source scanner: JavaScript, TypeScript, HTML, CSS
- Inputs: a file path and its content
- Outputs: imports, loads, routes, mounts, calls, config names, code patterns, alias imports, each with a line number
- Invariants: pure and never throws; comments and decoy strings ignored; returns only specifiers, addresses, names, and markers (never source lines or setting values); bounded patterns; hostile 200 KB input finishes in under 1 second; unsupported file types report `unsupported`; no React, store, or network imports
- Files: `src/engine/sourceScan.ts`, `tests/sourceScan.test.ts`
- Depends on: F5.1
- verify: `npm run typecheck && npx vitest run tests/sourceScan.test.ts`

### F5.3 — Source scanner: basic Python
- Inputs: a `.py` file path and its content
- Outputs: the same shape as F5.2 for imports (absolute and relative), Flask and FastAPI routes with prefixes and mounts, `requests` and `httpx` calls, `os.environ` and `os.getenv` names
- Invariants: `#` comments and triple-quoted bodies ignored; only decorators on names bound to a known app or router count as routes; Django URL files are flagged, not read; same limits and no-source-lines rule as F5.2
- Files: `src/engine/sourceScanPy.ts`, `src/engine/sourceScan.ts`, `tests/sourceScanPy.test.ts`
- Depends on: F5.1, F5.2
- verify: `npm run typecheck && npx vitest run tests/sourceScanPy.test.ts tests/sourceScan.test.ts`

### F5.4 — File sorting
- Inputs: inventory files, scans, manifest facts, optional edges
- Outputs: one `FileUnderstanding` per file entry
- Invariants: no file dropped; a label exists only with at least one skill hit; no guessing (no clue gives `unknown`, Low, Needs Review); fixed confidence rule; strong helper labels suppress weaker area labels; Low label dropped next to Medium or High; `shared` only from Confirmed imports by both sides and never from a folder or file name; path-only files use no content skills; deterministic output; per-file failure isolated; every evidence id exists in the skill-book
- Files: `src/engine/sortFiles.ts`, `tests/sortFiles.test.ts`
- Depends on: F5.1, F5.2, F5.3
- verify: `npm run typecheck && npx vitest run tests/sortFiles.test.ts`

### F5.5 — Connection map
- Inputs: scans, inventory paths, whether the tree is complete, limits
- Outputs: edges, external names, not-scanned counts, partial reasons
- Invariants: real connections only; certainty Confirmed, Inferred, or Broken by the stated rules; a repository with no backend routes is not Broken; route mounts resolved only through literal requires, imports, or same-file bindings; unresolved absolute Python imports become external names; names only for settings; aliases counted not followed; bounded and deterministic; every limit reached adds a plain-words partial reason
- Files: `src/engine/connectionMap.ts`, `tests/connectionMap.test.ts`
- Depends on: F5.2, F5.3
- verify: `npm run typecheck && npx vitest run tests/connectionMap.test.ts`

### F5.6 — Analysis run, view helpers, sample expectations
- Inputs: a snapshot, an abort signal, an injected yield, clock, and progress callback
- Outputs: `AnalysisResult`; `applyCorrections`, `summarize`, filters, area and helper tables
- Invariants: batches of 40 with a yield between; the 8 second limit and every other limit give a partial result with a reason each; abort leaves nothing; one failing file isolated; the snapshot is never mutated; the three sample results equal the hand-written tables exactly; Security is always `pending`, never a number
- Files: `src/engine/analyzeProject.ts`, `src/engine/understandingView.ts`, `tests/analyzeProject.test.ts`, `tests/understandingView.test.ts`, `tests/analyzeSamples.test.ts`
- Depends on: F5.4, F5.5
- verify: `npm run typecheck && npx vitest run tests/analyzeProject.test.ts tests/understandingView.test.ts tests/analyzeSamples.test.ts`

### F5.7 — Understanding state and actions
- Inputs: run events, correction actions
- Outputs: `StudioState.understanding`; whole-state actions with Log entries
- Invariants: stale run ids ignored; corrections never start a run or change the result; the 501st correction is refused and none is dropped; log entries hold paths, counts, and label names only; state cleared with `ai` and `work`; existing tests pass unedited
- Files: `src/store/understandingSlice.ts`, `src/store/understandingActions.ts`, `src/store/useStudioStore.ts`, `tests/understandingState.test.ts`
- Depends on: F5.6, F1.7
- verify: `npm run typecheck && npx vitest run tests/understandingState.test.ts tests/store.test.ts tests/aiState.test.ts tests/workStore.test.ts`

### F5.8 — The `classifying` stage in the loading run
- Inputs: the validated snapshot in the loading run, optional `analyze` and `loadCorrections` services
- Outputs: the stage active with progress, then done, failed, or skipped; one completion update carrying the snapshot, the result, and the corrections; the Loading screen listing "Classify files" after "Load source files"
- Invariants: the server pipeline and `/api/repo` are unchanged; the stage uses the run's `AbortController`; Cancel stops the whole run; an analysis failure never fails loading; a missing `analyze` skips the stage and behaves as before; stale run ids ignored; only the two named `tests/store.test.ts` tests change; `preparing_preview` stays "not available yet"
- Files: `src/types/contracts.ts`, `src/store/useStudioStore.ts`, `src/hooks/useIngestion.ts`, `src/components/LoadingScene.tsx`, `tests/store.test.ts`, `tests/classifyStage.test.ts`
- Depends on: F5.6, F5.7, F1.7
- verify: `npm run typecheck && npx vitest run tests/classifyStage.test.ts tests/store.test.ts tests/useIngestion.test.ts tests/understandingState.test.ts && npm run build`

### F5.9 — Saved corrections and controller
- Inputs: the studio store, a storage object, services
- Outputs: record `patchbay.corrections.v1`; `createUnderstandingController`, `useUnderstanding`
- Invariants: one slot keyed by repository; only paths and label names saved; strict schema and bounds; loading a snapshot never writes the slot; restore only for a matching repository and existing paths; re-analysis aborted on replace, clear, cancel, and dispose; Back to Start keeps the slot; no fetch or AI import
- Files: `src/store/correctionsStorage.ts`, `src/hooks/useUnderstanding.ts`, `tests/correctionsStorage.test.ts`, `tests/understandingController.test.ts`
- Depends on: F5.7, F4.6 (`repoKeyOf`)
- verify: `npm run typecheck && npx vitest run tests/correctionsStorage.test.ts tests/understandingController.test.ts`

### F5.10 — Section components
- Inputs: props only
- Outputs: `UnderstandingSection`, `FileLabelsTable`, `LabelEditor`, `ConnectionsTable`, styles
- Invariants: text rendered as text; certainty shown in words; the Security row reads "pending scan (2D)"; Files, Connections, and the scanned note are collapsed by default and tables scroll inside themselves; a Partial line lists every reason; label editor offers the nine selectable labels with plain names; black and white only, no transition or animation; keyboard and touch usable
- Files: `src/components/UnderstandingSection.tsx`, `src/components/FileLabelsTable.tsx`, `src/components/LabelEditor.tsx`, `src/components/ConnectionsTable.tsx`, `src/styles.css`, `tests/understandingUi.test.tsx`
- Depends on: F5.6
- verify: `npm run typecheck && npx vitest run tests/understandingUi.test.tsx`

### F5.11 — Wiring into Project info, Studio, App, and default services
- Inputs: the controller, the existing Project info, the ingestion controller
- Outputs: the section below the Sandbox and the coverage panel and above the inventory; the real `analyze` and `loadCorrections` in the default ingestion services
- Invariants: no existing test edited beyond the two in F5.8; Screens 4 and 5 and the toolbar unchanged; ingestion, AI, shell, and harness behavior unchanged
- Files: `src/components/ProjectInfo.tsx`, `src/components/StudioLayout.tsx`, `src/App.tsx`, `src/hooks/useIngestion.ts`, `src/styles.css`, `tests/understandingUi.test.tsx`
- Depends on: F5.8, F5.9, F5.10, F3.5
- verify: `npm run typecheck && npx vitest run && npm run build`
- manual gate (Unverified until run): headless browser run of every item in `requirements.md` section 6, item 13; zero console errors

### F5 as built (2C)
- Ignored files are those skipped for dependency, generated, minified, lock file, source map, or symlink reasons. Media and unsupported types stay sortable by path (the worked examples need `assets` for images).
- A call is never Broken when its address or method is unknown at read time (concatenation, template prefix, options without a literal `method`). `backendAllLoaded` requires every Backend file to be scanned. `treeComplete` is false when the 20,000-file cap cut entries.
- Credentials and query strings are removed from external hosts and request-call evidence. Paths over 250 characters cannot be corrected.

### F5 gate
- verify: `npm run typecheck && npx vitest run && npm run build`
- Sub-phase 2C gate (build-phases.md): no guessed labels; low-confidence files go to Needs Review

---

> plan_id: `P2D-CREW` — Scanner and Skeleton Crew (spec `.kiro/specs/06-scanner-skeleton-crew/`). Active product phase: Phase 2, Sub-phase 2D. Status: draft for approval; no node is approved for modification. Depends on 2A (`P2A-SHELL`), 2B (`P2B-HARNESS`), and 2C (`P2C-UNDERSTAND`) being built. Black-and-white wireframe, no animation, `AI_MODE=mock` only, no new dependency, no network and no AI call from any 2D code. `scripts/traceability/*` do not exist, so `verify:` commands call npm/vitest directly.

## F6 — Scanner and Skeleton Crew
Contract: An offline scanner with 16 built-in checks in four areas (Frontend, Backend, Security, APIs & Data) finds problems in the loaded files. Every finding shows its file, lines, a short redacted snippet, a plain explanation, why it matters, and a plan, with a severity, a Found or Possible certainty, and an honest fix label (one automatic fix, the rest Guided or Explanation only). No scores: only real counts and a list of what was and was not checked. The Skeleton Crew is an automatic run started by `start crew` that reuses the 2B controls, narrates each finding, proposes the one safe fix and waits for Approve or Reject, and verifies by checking again. Screen 4 shows the four-area map and the worker slots. Screen 5 shows one area's findings and narration. A command box serves both screens, and a Start Crew button on Screen 4 does the same as `start crew`. No sandbox, no editor, no AI, no network.

### F6.1 — Limits and the 16 scan skills
- Inputs: none
- Outputs: `SCAN_LIMITS`, `SKILLBOOK.scan` (16 skills), `scanSkillById`
- Invariants: ids, areas, severities, certainties, and fix labels match the requirements table; exactly one automatic fix; plain-English text without banned jargon, scores, or "secure"; the book is frozen; the 31 sort skills are unchanged; data only
- Files: `src/config/scanLimits.ts`, `src/skillbook/types.ts`, `src/skillbook/scanSkills.ts`, `src/skillbook/index.ts`, `tests/scanSkills.test.ts`
- Depends on: F5.1
- verify: `npm run typecheck && npx vitest run tests/scanSkills.test.ts tests/skillbook.test.ts`

### F6.2 — Scan helpers, Frontend checks, APIs & Data checks
- Inputs: file text and path
- Outputs: `maskComments` export, snippet and id helpers, five checks
- Invariants: comments ignored; snippets at most 12 lines of at most 200 characters with secrets redacted; ids stable per place and occurrence; bounded patterns; hostile input under 1 second; no React, store, or network imports
- Files: `src/engine/sourceScan.ts`, `src/engine/scanText.ts`, `src/engine/scanFrontend.ts`, `src/engine/scanApi.ts`, `tests/scanChecks.test.ts`
- Depends on: F6.1, F5.2
- verify: `npm run typecheck && npx vitest run tests/scanChecks.test.ts tests/sourceScan.test.ts`

### F6.3 — Security checks and the one automatic fix
- Inputs: file text, inventory paths, a finding
- Outputs: six checks; `buildTargetBlankFix`; `buildFixProposal`
- Invariants: a secret value never appears in any finding text; `env-file` works for unread files and ignores example files; an automatic fix is offered only when its diff applies, the finding disappears, nothing new appears, and the diff holds no secret; otherwise the finding is Guided with a note; reverse then apply restores the text exactly
- Files: `src/engine/scanSecurity.ts`, `src/engine/scanFix.ts`, `tests/scanChecks.test.ts`, `tests/scanSecrets.test.ts`, `tests/scanFix.test.ts`
- Depends on: F6.1, F6.2, F4.1
- verify: `npm run typecheck && npx vitest run tests/scanChecks.test.ts tests/scanSecrets.test.ts tests/scanFix.test.ts`

### F6.4 — Backend checks and route mismatch
- Inputs: file text, 2C edges
- Outputs: four Backend checks and `scan.api.route-mismatch`
- Invariants: Possible checks say what was not seen; a repository with no routes never gets a mismatch finding; one `no-auth-limit` finding per repository at the first write route; parameterised queries are not flagged; bounded patterns
- Files: `src/engine/scanBackend.ts`, `tests/scanChecks.test.ts`
- Depends on: F6.1, F6.2, F5.5
- verify: `npm run typecheck && npx vitest run tests/scanChecks.test.ts`

### F6.5 — Scan engine, view helpers, sample expectations
- Inputs: a snapshot, the 2C result, effective content, an abort signal, injected yield and clock
- Outputs: `ScanResult`; `scanProject`, `rescanPaths`, `scanFile`; counts, links, worker slots, and what-was-checked helpers
- Invariants: batches of 40; limits give plain-words partial reasons; abort leaves nothing; a throwing check is isolated; deterministic order; applicability follows effective labels; incremental re-check changes only the given paths; the three sample results equal the hand-written findings; no score, grade, percentage, "secure", or "no problems"
- Files: `src/engine/scanProject.ts`, `src/engine/scanView.ts`, `tests/scanProject.test.ts`, `tests/scanSamples.test.ts`, `tests/scanView.test.ts`
- Depends on: F6.2, F6.3, F6.4, F4.3
- verify: `npm run typecheck && npx vitest run tests/scanProject.test.ts tests/scanSamples.test.ts tests/scanView.test.ts`

### F6.6 — Scan state, actions, store slice, Security row
- Inputs: scan events
- Outputs: `StudioState.scan`; whole-state actions with Log entries; the optional scan argument of `summarize`
- Invariants: stale run ids ignored; log entries hold counts and titles only; state cleared with `ai`, `work`, and `understanding`; the Security row stays "pending scan (2D)" until a scan is done and then shows a count; existing tests pass unedited
- Files: `src/store/scanSlice.ts`, `src/store/scanActions.ts`, `src/store/useStudioStore.ts`, `src/engine/understandingView.ts`, `src/components/UnderstandingSection.tsx`, `tests/scanState.test.ts`
- Depends on: F6.5, F5.6, F5.7
- verify: `npm run typecheck && npx vitest run tests/scanState.test.ts tests/store.test.ts tests/understandingView.test.ts tests/understandingUi.test.tsx tests/workStore.test.ts`

### F6.7 — Crew script and run changes
- Inputs: findings, the 2B run state, commands and ticks
- Outputs: `buildCrewScript`, `narrate`; run kind `crew` with area, finding, propose, and verify steps; same-update re-check after approve, undo, and redo
- Invariants: the practice run is unchanged and the 2B suite passes unedited; each finding narrated once under its primary area; at most 12 per area and 150 steps with "left out" notes; narration holds no code and no secret; the crew never changes anything without a decision; "verified" only after a real re-check; findings and applied fixes never disagree; the 2B invariants hold for both kinds
- Files: `src/engine/crewScript.ts`, `src/store/workSlice.ts`, `src/store/workActions.ts`, `tests/crewScript.test.ts`, `tests/crewRun.test.ts`
- Depends on: F6.3, F6.5, F6.6, F4.4, F4.5
- verify: `npm run typecheck && npx vitest run tests/crewScript.test.ts tests/crewRun.test.ts tests/workState.test.ts tests/workActions.test.ts tests/workStore.test.ts`

### F6.8 — Commands, saved-record guard, harness changes
- Inputs: typed commands, the saved record, the harness timer
- Outputs: `start`, `start practice`, `start crew`; the crew run and proposal not saved; the history secret guard; crew tick 1,000 ms; crew wording in the Stop bar and card
- Invariants: only the 2B tests that assert `start` takes no argument change; a history diff with a secret prevents saving history and logs it; the practice-run record is unchanged; context diffs up to 2,000 characters round-trip and restore with fingerprint checks
- Files: `src/engine/commands.ts`, `src/store/workStorage.ts`, `src/hooks/useHarness.ts`, `src/components/StopBar.tsx`, `src/components/ProposalCard.tsx`, `tests/commands.test.ts`, `tests/crewStorage.test.ts`, `tests/crewRun.test.ts`
- Depends on: F6.7, F4.2, F4.6, F4.7
- verify: `npm run typecheck && npx vitest run tests/commands.test.ts tests/crewStorage.test.ts tests/crewRun.test.ts tests/workStorage.test.ts tests/harnessController.test.ts tests/harnessUi.test.tsx`

### F6.9 — Scan controller
- Inputs: the studio store, services
- Outputs: `createScanController`, `useScan`
- Invariants: starts only when the 2C analysis is done and never during loading; one scan at a time; abort on cancel, snapshot change, and dispose; a label correction marks the scan out of date and starts nothing; no fetch or AI import
- Files: `src/hooks/useScan.ts`, `tests/scanController.test.ts`
- Depends on: F6.6
- verify: `npm run typecheck && npx vitest run tests/scanController.test.ts`

### F6.10 — Screen components and command box
- Inputs: props only
- Outputs: area map, worker slots, scan summary, what-was-checked, findings table and detail, narration, request trace, changes made, command box, styles
- Invariants: text rendered as text; snippets escaped and redacted; no score, grade, percentage, "secure", or "no problems"; no Apply, Pause, Resume, or Step button; the only buttons acting on the run are Start Crew, Stop, Approve, and Reject, and Start Crew is disabled with its reason unless `start crew` would be accepted; tables scroll in boxes; black and white only, no transition or animation
- Files: `src/components/AreaMap.tsx`, `src/components/WorkerSlots.tsx`, `src/components/StartCrewButton.tsx`, `src/components/ScanSummary.tsx`, `src/components/WhatWasChecked.tsx`, `src/components/FindingsTable.tsx`, `src/components/FindingDetail.tsx`, `src/components/CrewNarration.tsx`, `src/components/RequestTrace.tsx`, `src/components/ChangesMade.tsx`, `src/components/CommandBar.tsx`, `src/styles.css`, `tests/crewUi.test.tsx`
- Depends on: F6.5
- verify: `npm run typecheck && npx vitest run tests/crewUi.test.tsx`

### F6.11 — Wiring Screens 4 and 5
- Inputs: the controllers, the harness, the stores
- Outputs: the real Skeleton Crew and Domain screens, with no toolbar and with the command box and Stop bar
- Invariants: the scan starts only when Screen 4 opens; the 2A, 2B, and 2C suites pass unedited apart from the named `start` tests; `open <panel>` from the command box returns to Screen 3
- Files: `src/components/SkeletonCrewScreen.tsx`, `src/components/DomainScreen.tsx`, `src/components/StudioLayout.tsx`, `src/App.tsx`, `src/styles.css`, `tests/crewUi.test.tsx`
- Depends on: F6.8, F6.9, F6.10, F3.4, F3.5
- verify: `npm run typecheck && npx vitest run && npm run build`
- manual gate (Unverified until run): headless browser run of every item in `requirements.md` section 6, item 15; zero console errors

### F6 as built (2D)
- The four per-area check files are small functions over masked text (`ctx.masked`) and a string-blanked variant (`ctx.code`) so text inside strings and comments does not fire a check. `crewStartState` also refuses a stale scan (labels changed).
- Screens 4 and 5 keep their 2A props and render the live content only when `live` is given. The 2B run gained `kind`; `Proposal` gained `source`; `HistoryEntry` gained an optional `area` (saved, a plain word).
- Existing tests edited as named by the design or forced by new required fields: `tests/commands.test.ts` (`start` takes one word), and type-only additions in `tests/workState.test.ts` and `tests/workStore.test.ts`.

### F6 gate
- verify: `npm run typecheck && npx vitest run && npm run build`
- Sub-phase 2D gate (build-phases.md): every finding shows its file, lines, snippet, and reason; no invented scores

---

> plan_id: `P2E1-SANDBOX` — Sandbox Preview (spec `.kiro/specs/07-sandbox-preview/`). Active product phase: Phase 2, Sub-phase 2E-1. Status: draft for approval; no node is approved for modification. Depends on 2A to 2D being built. PatchBay's own screens stay black-and-white wireframe with no animation, `AI_MODE=mock` only, no new dependency, no network and no AI call from PatchBay's code. `scripts/traceability/*` do not exist, so `verify:` commands call npm/vitest directly.

## F7 — Sandbox Preview
Contract: The left Sandbox shows a safe preview of the loaded project in one of three honest modes: Live Static Preview (look-only by default, with an explicit switch to run the project's own scripts in a locked iframe), an approximate static Component Workbench for React, Vue, and Svelte, and Source Inspection. The preview document is rewritten from an allowlist with everything escaped, loaded inside an iframe whose sandbox flags and content policy block scripts (look-only), external content, popups, forms, and any access to PatchBay. Messages from a script-running preview are validated and shown only as text. The layout overflow check is measured in the look-only preview and is the 17th finding. The preview is read only. No Edit pad, no code changes.

### F7.1 — Limits and the 17th skill
- Inputs: none
- Outputs: `PREVIEW_LIMITS`; `scan.frontend.layout-overflow` (measured); merged findings and counts; updated "what was checked" text
- Invariants: the text scan never runs a measured skill; the crew script is built from merged findings in F7.10; the 2D sample expectations are unchanged; only the named 2D test assertions change
- Files: `src/config/previewLimits.ts`, `src/skillbook/types.ts`, `src/skillbook/scanSkills.ts`, `src/engine/scanProject.ts`, `src/engine/scanView.ts`, `tests/previewLimits.test.ts`, `tests/scanSkills.test.ts`, `tests/scanView.test.ts`
- Depends on: F6.1, F6.5
- verify: `npm run typecheck && npx vitest run tests/previewLimits.test.ts tests/scanSkills.test.ts tests/scanView.test.ts tests/scanProject.test.ts tests/scanSamples.test.ts tests/crewScript.test.ts`

### F7.2 — HTML tokenizer and allowlists
- Inputs: HTML text
- Outputs: tokens with offsets, lines, and columns; escape helpers; tag and attribute allowlists
- Invariants: never throws and is linear; tokens reproduce the input; allowlists contain no script, frame, object, embed, base, meta, link, or `on...` attribute; no DOM and no `DOMParser`
- Files: `src/preview/htmlTokens.ts`, `src/preview/htmlAllow.ts`, `tests/htmlTokens.test.ts`
- Depends on: none
- verify: `npm run typecheck && npx vitest run tests/htmlTokens.test.ts`

### F7.3 — Flags, CSS sanitiser, and the static document builder
- Inputs: effective page files, options (scripts, nonce, origin)
- Outputs: sandbox flag string, policy string, sanitised CSS, the preview document with an element table and a report
- Invariants: the sandbox string is exactly `allow-same-origin` or `allow-scripts` and never both or any other token; the policy is one of two fixed strings; the document is written from the allowlist with all text and attribute values escaped; exactly two `<meta>` tags; no PatchBay value in any output; bounded; deterministic; pure
- Files: `src/preview/previewFlags.ts`, `src/preview/cssSanitize.ts`, `src/preview/previewDocument.ts`, `tests/previewFlags.test.ts`, `tests/previewDocument.test.ts`, `tests/previewHostile.test.ts`
- Depends on: F7.2
- verify: `npm run typecheck && npx vitest run tests/previewFlags.test.ts tests/previewDocument.test.ts tests/previewHostile.test.ts tests/htmlTokens.test.ts`

### F7.4 — Mode detection and source viewer helpers
- Inputs: a snapshot and the 2C result
- Outputs: the mode, its reason, the entry page, the possible modes; grouped files; redacted numbered lines
- Invariants: a fixed reason sentence per rule; `source` is always possible; viewer lines redacted and capped; unread files show their reason
- Files: `src/preview/previewMode.ts`, `src/preview/sourceView.ts`, `tests/previewMode.test.ts`, `tests/sourceView.test.ts`
- Depends on: F5.6, F7.1
- verify: `npm run typecheck && npx vitest run tests/previewMode.test.ts tests/sourceView.test.ts`

### F7.5 — Workbench extractors and builder
- Inputs: JSX, TSX, Vue, and Svelte files, 2C imports
- Outputs: component list and approximate static documents
- Invariants: nothing is run or evaluated; expressions become visible markers; inlining at most 3 levels with cycle protection; one unreadable component does not stop the others; output goes through the same allowlist builder with no annotation; bounded
- Files: `src/preview/jsxExtract.ts`, `src/preview/templateExtract.ts`, `src/preview/workbenchDocument.ts`, `tests/workbench.test.ts`
- Depends on: F7.3, F5.5
- verify: `npm run typecheck && npx vitest run tests/workbench.test.ts`

### F7.6 — The bridge and the inspector
- Inputs: message events from the preview iframe
- Outputs: validated messages; the fixed inspector script text
- Invariants: source, origin `null`, strict schema, size, rate, and nonce checks; only a console line, a ready signal, or an invalid count can result; the inspector posts to the exact parent origin, never `'*'`, and contains no PatchBay data
- Files: `src/preview/previewBridge.ts`, `tests/previewBridge.test.ts`
- Depends on: F7.1
- verify: `npm run typecheck && npx vitest run tests/previewBridge.test.ts`

### F7.7 — Layout overflow check (pure)
- Inputs: measurement tables, the element table, effective content
- Outputs: measured findings for `scan.frontend.layout-overflow`
- Invariants: three fixed rules; `auto` and `scroll` excluded; one finding per element and kind across widths; at most 100 with a stated reason; numbers clamped; findings carry file, lines, a redacted snippet, and measured numbers
- Files: `src/preview/layoutCheck.ts`, `tests/layoutCheck.test.ts`
- Depends on: F7.1, F7.3
- verify: `npm run typecheck && npx vitest run tests/layoutCheck.test.ts`

### F7.8 — Preview state and actions
- Inputs: panel and bridge events
- Outputs: `StudioState.preview`; whole-state actions with Log entries
- Invariants: scripts forced off on every mode change, snapshot change, and reset; scripts can only be on in `static` mode; console and counters bounded; stale updates ignored; Log entries hold titles and counts only; nothing from the preview state is saved; existing tests pass unedited
- Files: `src/store/previewSlice.ts`, `src/store/previewActions.ts`, `src/store/useStudioStore.ts`, `tests/previewState.test.ts`
- Depends on: F7.1, F7.7, F1.7
- verify: `npm run typecheck && npx vitest run tests/previewState.test.ts tests/store.test.ts tests/workStorage.test.ts`

### F7.9 — Panel components, browser adapter, and controller
- Inputs: the preview state, effective content, the iframe
- Outputs: the Sandbox panel and its parts; the read-only DOM adapter; the controller for the bridge listener and the layout check
- Invariants: the iframe has no `src`, the exact sandbox value, `referrerpolicy="no-referrer"`, and `allow=""`; no PatchBay value in `srcdoc`; the confirmation text states both script-mode limits; the listener exists only while scripts are on and is always released; the adapter only reads; text rendered as text; black and white chrome only
- Files: `src/components/SandboxPanel.tsx`, `src/components/PreviewToolbar.tsx`, `src/components/ScriptsSwitch.tsx`, `src/components/PreviewNotes.tsx`, `src/components/ConsolePane.tsx`, `src/components/WorkbenchPicker.tsx`, `src/components/SourceViewer.tsx`, `src/preview/previewDom.ts`, `src/hooks/usePreview.ts`, `src/styles.css`, `tests/sandboxUi.test.tsx`, `tests/previewController.test.ts`
- Depends on: F7.3, F7.4, F7.5, F7.6, F7.7, F7.8
- verify: `npm run typecheck && npx vitest run tests/sandboxUi.test.tsx tests/previewController.test.ts`

### F7.10 — Wiring into the Studio and the 2D views
- Inputs: the panel, the findings
- Outputs: the panel on Screens 3, 4, and 5; measured findings in the 2D views; Open in viewer
- Invariants: only the named placeholder and check-count assertions in 2A and 2D tests change; screens remount the panel and scripts turn off; the Skeleton Crew narrates measured findings under Frontend from already-measured data, never measures itself, and says when nothing was measured; a state without measured findings gives the 2D crew script unchanged
- Files: `src/components/StudioLayout.tsx`, `src/components/SkeletonCrewScreen.tsx`, `src/components/DomainScreen.tsx`, `src/components/ScanSummary.tsx`, `src/components/FindingsTable.tsx`, `src/components/FindingDetail.tsx`, `src/components/WhatWasChecked.tsx`, `src/engine/crewScript.ts`, `src/store/workActions.ts`, `src/App.tsx`, `src/styles.css`, `tests/sandboxUi.test.tsx`, `tests/crewScript.test.ts`, `tests/crewRun.test.ts`
- Depends on: F7.9, F3.5, F6.7, F6.11
- verify: `npm run typecheck && npx vitest run && npm run build`
- manual gate (Unverified until run): the isolation browser test and the browser run in `requirements.md` section 6, items 13 and 14

### F7 as built (2E-1)
- `sanitizeCss` removes `<` and CSS backslash escapes first and filters until the text stops changing. Template extractors are capped at 100 KB and use the linear tokenizer.
- The bridge listener ignores messages from other windows, rate-limits before validating, and flushes the invalid counter at most once a second. A layout result is dropped when the content key changed while measuring.
- Not built: the "Open in viewer" button on a finding (the viewer exists in Source Inspection mode).
- Existing tests edited: 2D tests that counted 16 checks (now 17) and one crew-script test (the Frontend step carries the "not measured" sentence when no layout check ran).

### F7 gate
- verify: `npm run typecheck && npx vitest run && npm run build`
- Sub-phase 2E-1 gate (build-phases.md): imported code cannot read PatchBay data, cookies, or secrets, or load external scripts or any other external content; messages from the preview are validated and shown only as plain text

---

> plan_id: `P2E2-EDITPAD` — Edit Pad (spec `.kiro/specs/08-edit-pad/`). Active product phase: Phase 2, Sub-phase 2E-2. Status: draft for approval; no node is approved for modification. Depends on 2A to 2E-1 (`P2E1-SANDBOX`) being built. PatchBay's own screens stay black-and-white wireframe with no animation, `AI_MODE=mock` only, no new dependency, no network and no AI call. The 2E-1 isolation files are read only. `scripts/traceability/*` do not exist, so `verify:` commands call npm/vitest directly.

## F8 — Edit Pad
Contract: In the Edit panel the user selects elements in the look-only preview (click, lasso, background, or a list) and changes size, corners, spacing, border, shadow, text, and colours through validated tools and drag handles. When an element in a plain HTML page can be mapped exactly, the change is written as that element's `style` attribute in the in-memory practice copy and recorded in History (merged per element burst, with Undo and Redo and the 2B fingerprint checks). Everything else is Preview Only, with one fixed reason. Layout findings are re-checked after edits, with Try a fix suggestions to Keep or Discard. Nothing changes the loaded snapshot or the real repository. Export is 2F.

### F8.1 — Limits, style model, inline style
- Inputs: user field values
- Outputs: `EDIT_LIMITS`; validated `StyleDeclaration`s; merged inline style text
- Invariants: only the listed properties; numeric ranges and `#rrggbb` colours enforced; generated values never contain `url(`, `expression(`, quotes, semicolons, braces, angle brackets, or backslashes (fuzz proof); a complex `style` attribute is reported as too complex; pure
- Files: `src/config/editLimits.ts`, `src/edit/styleModel.ts`, `src/edit/inlineStyle.ts`, `tests/styleModel.test.ts`, `tests/inlineStyle.test.ts`
- Depends on: none
- verify: `npm run typecheck && npx vitest run tests/styleModel.test.ts tests/inlineStyle.test.ts`

### F8.2 — Text diff, mapping, start-tag rewrite, builder changes
- Inputs: file text, an element table entry, declarations
- Outputs: one-hunk diffs with 3 context lines; map results with fixed reasons; rewritten start tags; element keys and Preview Only application in the preview builders
- Invariants: only the start tag's text changes; a stale table or unknown tag or SVG element or complex style is not mapped; workbench elements are never mappable; the 2E-1 isolation tests still pass; only the named 2E-1 test assertions change
- Files: `src/edit/textDiff.ts`, `src/edit/elementMap.ts`, `src/preview/previewDocument.ts`, `src/preview/workbenchDocument.ts`, `tests/textDiff.test.ts`, `tests/elementMap.test.ts`, `tests/previewDocument.test.ts`, `tests/workbench.test.ts`
- Depends on: F8.1, F7.3, F7.5
- verify: `npm run typecheck && npx vitest run tests/textDiff.test.ts tests/elementMap.test.ts tests/previewDocument.test.ts tests/previewHostile.test.ts tests/workbench.test.ts tests/previewFlags.test.ts`

### F8.3 — Selection geometry and suggestions
- Inputs: element rectangles, pointer positions, layout findings
- Outputs: hit test, lasso selection (outermost, at most 20), handle resize maths, layout suggestions
- Invariants: whole pixels from 1 to 5000; inputs clamped; fixed suggestion per finding kind passing the validators; pure
- Files: `src/edit/geometry.ts`, `src/edit/suggestions.ts`, `tests/editGeometry.test.ts`
- Depends on: F8.1
- verify: `npm run typecheck && npx vitest run tests/editGeometry.test.ts`

### F8.4 — History integration
- Inputs: a path, a new text, an edit key
- Outputs: `applyUserEdit`; amended or appended or removed History entries; optional `editKey`
- Invariants: practice copy, History, Log, and findings change in one update; amend only for the same key, last entry, and empty redo list; text equal to the original removes the entry; refusals (stale, full, too large, no apply, secret) change nothing and become Preview Only; Undo and Redo restore exact text; old saved records still load; the snapshot is never mutated
- Files: `src/store/workSlice.ts`, `src/store/workActions.ts`, `src/store/workStorage.ts`, `tests/userEdit.test.ts`
- Depends on: F8.2, F4.4, F4.5, F4.6, F6.5
- verify: `npm run typecheck && npx vitest run tests/userEdit.test.ts tests/workState.test.ts tests/workActions.test.ts tests/workStorage.test.ts tests/crewRun.test.ts tests/crewStorage.test.ts`

### F8.5 — Edit state and actions
- Inputs: tool and selection events, Preview Only changes
- Outputs: `StudioState.edit`; whole-state actions; the page change
- Invariants: selection at most 20 with a notice; Preview Only at most 50 with a refusal message; element keys survive a rebuild or are reported missing; opening Edit turns scripts off; nothing saved; existing tests pass unedited
- Files: `src/store/editSlice.ts`, `src/store/editActions.ts`, `src/store/useStudioStore.ts`, `src/store/previewSlice.ts`, `src/store/previewActions.ts`, `tests/editState.test.ts`
- Depends on: F8.3, F8.4, F7.8
- verify: `npm run typecheck && npx vitest run tests/editState.test.ts tests/store.test.ts tests/previewState.test.ts tests/workStorage.test.ts`

### F8.6 — Browser adapter and controller
- Inputs: pointer, keyboard, and field events; the preview document
- Outputs: live style changes; the commit pipeline; selection and scroll restore; the layout re-check; suggestions
- Invariants: the only writes to the preview are `style.setProperty` and `style.removeProperty` with validated values on known `data-pb` numbers; one live update per frame; commits only on release, blur, Enter, or `change`; offsets rewritten from the end of the file backwards; everything released on close, rebuild, and unmount; no fetch or AI import
- Files: `src/edit/previewEditDom.ts`, `src/hooks/useEditPad.ts`, `tests/editController.test.ts`
- Depends on: F8.2, F8.3, F8.4, F8.5, F7.9
- verify: `npm run typecheck && npx vitest run tests/editController.test.ts`

### F8.7 — Panel components and overlay
- Inputs: props only
- Outputs: the Edit panel, tools, property form, selection details, Preview Only list, layout block, overlay, page selector
- Invariants: text rendered as text; labelled inputs with units and ranges; only Undo and Redo act on History; no Apply, Approve, Reject, Pause, Resume, or Step button; black and white only, no transition or animation
- Files: `src/components/EditPanel.tsx`, `src/components/EditTools.tsx`, `src/components/PropertyForm.tsx`, `src/components/SelectionInfo.tsx`, `src/components/PreviewOnlyList.tsx`, `src/components/LayoutFixList.tsx`, `src/components/EditOverlay.tsx`, `src/components/PageSelect.tsx`, `src/styles.css`, `tests/editUi.test.tsx`
- Depends on: F8.1, F8.5
- verify: `npm run typecheck && npx vitest run tests/editUi.test.tsx`

### F8.8 — Wiring and the Page selector
- Inputs: the controller, the Sandbox panel
- Outputs: the Edit panel for the Edit toolbar button; the overlay above the iframe in Edit mode; the Page selector; `useEditPad()` in `App`
- Invariants: no edit to any test beyond the named ones; Screens 4 and 5 have no Edit panel or overlay; choosing a page keeps History; opening Edit turns scripts off
- Files: `src/components/StudioLayout.tsx`, `src/components/SandboxPanel.tsx`, `src/components/PreviewToolbar.tsx`, `src/App.tsx`, `src/styles.css`, `tests/editUi.test.tsx`
- Depends on: F8.6, F8.7, F7.10
- verify: `npm run typecheck && npx vitest run && npm run build`
- manual gate (Unverified until run): the drawing browser run in `requirements.md` section 6, item 11

### F8 as built (2E-2)
- The Preview Only / Edit pad link uses a small `previewInfoStore` (plain data) and a `previewHandle` (the iframe, the layout re-check); the overlay reads the frame's current document at event time.
- Placeholder images are annotated so their start tags can be edited; recorded sizes win over the placeholder's default size.
- The edit key is `edit:<path>:<hash of the selected keys>` (fixed length). Undo closes the key (2F: it ends with `#u` instead of being removed), so editing after an undo or redo starts a new entry while the entry stays marked as your edit.
- Existing styles containing quotes or `!important` are "too complex". Background selects the page's top-level elements (the body is not in the element table).
- Existing tests edited (named): the 2E-1 workbench test (elements are now annotated, never mappable) and the preview stub in `tests/sandboxUi.test.tsx` (new `setEntry`).

### F8 gate
- verify: `npm run typecheck && npx vitest run && npm run build`
- Sub-phase 2E-2 gate (build-phases.md): no edit changes anything except the in-memory practice copy; unmapped changes never reach the code; every recorded change can be undone

---

> plan_id: `P2F-JOURNAL` — Journal and Export (spec `.kiro/specs/09-journal-export/`). Active product phase: Phase 2, Sub-phase 2F. Status: draft for approval; no node is approved for modification. Depends on 2A to 2E-2 being built. PatchBay's own screens stay black-and-white wireframe with no animation, `AI_MODE=mock` only, no new dependency, no network and no AI call. The Journal and the exports only read existing state. `scripts/traceability/*` do not exist, so `verify:` commands call npm/vitest directly.

## F9 — Journal and Export
Contract: The Journal panel explains the loaded project at three reading levels (Simple, Practical, Deeper) using fixed lessons and facts PatchBay already holds: an application overview, step-by-step flow traces that stop honestly, lessons for the findings that were actually found, and 12 concept cards. Three downloads leave PatchBay as local files only: a git-style patch of the approved applied changes (combined per file, verified, with honest exclusions), a log summary (Markdown and JSON), and a Journal copy (Markdown). The only new saved item is the reading level. No AI, no network, no push to GitHub, no repository change. The sub-phase ends with the full Phase 2 regression test.

### F9.1 — Limits, lesson rules, concept lessons
- Inputs: none
- Outputs: `JOURNAL_LIMITS`; the playbook schema, the one playbook file with the 12 concept cards, and the lookups `cardById`, `cardsForSkill`, `cardsByTag`, `searchCards`; `checkLessonText`
- Invariants: all cards live in one structured file with a version, tags, keywords, and a one-line summary; a strict schema and the same tests validate every card, so new cards (including the reserved `edge_case` kind) are easy to add safely; every card has three levels that meet the Simple, Practical, and Deeper writing rules; no jargon at Simple; no command, URL, code snippet, or banned phrase; every related id exists; the lookups let Phase 3 read matching cards directly with no database; data only
- Files: `src/config/journalLimits.ts`, `src/skillbook/playbookSchema.ts`, `src/skillbook/playbook.ts`, `src/skillbook/playbookLookup.ts`, `src/skillbook/index.ts`, `src/journal/lessonRules.ts`, `tests/lessonRules.test.ts`, `tests/playbook.test.ts`
- Depends on: F5.1, F6.1
- verify: `npm run typecheck && npx vitest run tests/lessonRules.test.ts tests/playbook.test.ts tests/skillbook.test.ts tests/scanSkills.test.ts`

### F9.2 — Check cards and the sorting card
- Inputs: the 17 scan skills
- Outputs: 17 check cards and one sorting card in the playbook, at three levels
- Invariants: exactly one lesson per scan skill; the secret lesson never shows an example secret; the layout lesson says the finding was measured; no claim of security, no score
- Files: `src/skillbook/playbook.ts`, `tests/playbook.test.ts`
- Depends on: F9.1
- verify: `npm run typecheck && npx vitest run tests/playbook.test.ts tests/lessonRules.test.ts`

### F9.3 — Package facts and the overview
- Inputs: loaded files and existing results
- Outputs: `OverviewFacts`; the overview parts at each level
- Invariants: only `package.json` names are read (never script commands or versions); every sentence comes from a template; Inferred facts are worded "probably" only at Practical and Deeper; facts are redacted and counted; the overview says it describes only the files PatchBay read; pure
- Files: `src/journal/packageFacts.ts`, `src/journal/overview.ts`, `tests/packageFacts.test.ts`, `tests/overview.test.ts`
- Depends on: F9.1, F5.6, F6.5, F7.4
- verify: `npm run typecheck && npx vitest run tests/packageFacts.test.ts tests/overview.test.ts`

### F9.4 — Flow traces
- Inputs: the 2C connections and the inventory
- Outputs: page, request, route, and setting flows with honest stops
- Invariants: a step is always a real connection with its certainty word; every stop uses a fixed sentence; bounded and deterministic; cycles do not loop; setting values are never shown
- Files: `src/journal/flows.ts`, `tests/flows.test.ts`
- Depends on: F9.1, F5.5
- verify: `npm run typecheck && npx vitest run tests/flows.test.ts`

### F9.5 — Journal model and Journal export
- Inputs: the overview facts, flows, findings (text and measured), Needs Review files, the level
- Outputs: `JournalModel`; the Journal Markdown
- Invariants: lessons only for findings that exist; at most 5 instances each with a "more" count; secrets named by kind only; no snippets; the same inputs give the same model object; builds in under 500 ms for 2,000 files; the export is cut at a section boundary above 200 KB
- Files: `src/journal/journalModel.ts`, `src/export/journalExport.ts`, `tests/journalModel.test.ts`, `tests/journalExport.test.ts`
- Depends on: F9.2, F9.3, F9.4
- verify: `npm run typecheck && npx vitest run tests/journalModel.test.ts tests/journalExport.test.ts`

### F9.6 — Multi-hunk diff and the patch export
- Inputs: loaded originals, effective content, applied History entries
- Outputs: unified diffs with several hunks; the patch plan; the patch text
- Invariants: every diff applies with two independent appliers and reverses exactly; each file is verified before it is offered; files with partial content, special-character paths, no net change, a failed self-check, a likely secret, or past the size limit are excluded with fixed reasons; only applied entries are exported, never Preview Only or undone changes; files with practice changes are unchecked by default; nothing is mutated
- Files: `src/export/diffLines.ts`, `src/export/unifiedDiff.ts`, `src/export/patchExport.ts`, `tests/diffLines.test.ts`, `tests/unifiedDiff.test.ts`, `tests/patchExport.test.ts`
- Depends on: F4.1, F8.2, F8.4
- verify: `npm run typecheck && npx vitest run tests/diffLines.test.ts tests/unifiedDiff.test.ts tests/patchExport.test.ts tests/diffApply.test.ts`

### F9.7 — Log export, names, download helper, export actions
- Inputs: the session log, History, counts, a clock
- Outputs: log Markdown and JSON; file names; a safe download helper; export Log entries
- Invariants: every string redacted with a note; no snippet, diff, value, or file content; downloads are `text/plain` Blobs with no navigation and the URL released; a failed download writes no Log entry; Log entries hold counts and the level only
- Files: `src/export/logExport.ts`, `src/export/exportName.ts`, `src/export/download.ts`, `src/store/exportActions.ts`, `tests/logExport.test.ts`, `tests/download.test.ts`, `tests/exportActions.test.ts`
- Depends on: F9.5
- verify: `npm run typecheck && npx vitest run tests/logExport.test.ts tests/download.test.ts tests/exportActions.test.ts`

### F9.8 — Preference and the Journal store
- Inputs: the chosen reading level; lesson focus requests
- Outputs: the saved level (`patchbay.journal.v1`); `openLesson`
- Invariants: strict record; bad or blocked storage gives Simple without error; nothing else is saved; the focus lesson is never saved; `openLesson` opens the Journal panel on Screen 3
- Files: `src/store/journalPrefs.ts`, `src/hooks/useJournal.ts`, `tests/journalPrefs.test.ts`
- Depends on: F3.1, F3.2, F4.5
- verify: `npm run typecheck && npx vitest run tests/journalPrefs.test.ts tests/layoutState.test.ts`

### F9.9 — Components
- Inputs: props only
- Outputs: the Journal panel and parts; the History export section; the Log export buttons; the export button
- Invariants: text rendered as text; the level buttons use `aria-pressed`; export buttons disabled with their reason; no Apply, Approve, Reject, Pause, Resume, or Step button added; black and white only, no transition or animation
- Files: `src/components/JournalPanel.tsx`, `src/components/LevelPicker.tsx`, `src/components/OverviewSection.tsx`, `src/components/FlowsSection.tsx`, `src/components/LessonsSection.tsx`, `src/components/ConceptsSection.tsx`, `src/components/JournalDownload.tsx`, `src/components/ExportChanges.tsx`, `src/components/LogExportButtons.tsx`, `src/components/ExportButton.tsx`, `src/styles.css`, `tests/journalUi.test.tsx`
- Depends on: F9.5, F9.6, F9.7, F9.8
- verify: `npm run typecheck && npx vitest run tests/journalUi.test.tsx`

### F9.10 — Wiring and the full Phase 2 test
- Inputs: the Studio, the panels, the finding detail
- Outputs: the Journal for the Journal button; export sections in History and Log; Learn more on findings; the end-to-end test
- Invariants: only the named placeholder and History-button assertions in existing tests change; `PlaceholderPanel.tsx` is deleted (approved) once nothing imports it; the end-to-end test shows History, practice copy, findings, and exports agree and no secret appears in any export
- Files: `src/components/StudioLayout.tsx`, `src/components/HistoryPanel.tsx`, `src/components/LogPanel.tsx`, `src/components/FindingDetail.tsx`, `src/App.tsx`, `src/components/PlaceholderPanel.tsx` (delete), `src/styles.css`, `tests/journalUi.test.tsx`, `tests/phase2Flow.test.ts`
- Depends on: F9.9, F3.5, F6.11, F7.10, F8.8
- verify: `npm run typecheck && npx vitest run && npm run build`
- manual gate (Unverified until run): the `git apply` check, the browser run, and the Phase 2 regression in `requirements.md` section 6, items 6, 14, and 15

### F9 as built (2F)
- Test files follow design section 4.1 with these names: `lessons`, `journal` (overview, flows, lessons on the samples), `lessonRules` checks are in `lessons`, `multiHunkDiff` (the existing spec-02 `unifiedDiff.test.ts` is kept unchanged), `patchSelfCheck` (the self-check with a mocked applier), plus `packageFacts`, `flows`, `journalExport` (also the model), `diffLines`, `patchExport`, `logExport` (also file names), `download`, `exportActions`, `journalPrefs`, `journalUi`, `phase2Flow`.
- A second, general test-side applier `tests/helpers/applyHunks.ts` is used, because the spec-02 helper only handles one line inserted at the top.
- The saved key is `patchbay.journal.v1` (R11.1). The sorting card id is `lesson.sorting.unsure`.
- **Open in viewer** did not exist after 2E-1, so 2F adds `requestViewer(path, line)` and `viewerTarget` to `src/edit/previewHandle.ts`; `SandboxPanel` switches to Source mode and passes `highlight` to the existing `SourceViewer` (the isolation files are unchanged). The line is marked with `>>`; the viewer does not scroll to it.
- Undo now closes the Edit pad key (`#u`) instead of removing it (`src/store/workSlice.ts`), so an undone and redone edit is still exported as **Your edits**. The 2E-2 test that asserted the key was removed now asserts the closed key and that a new edit does not merge.
- **Learn more** is on the Screen 5 finding detail (Screen 4 has no finding detail). `DomainScreen` passes it through.
- Request flow titles use the matched route target ("Request: PUT /api/profile/1" is the call; the route step names "PUT /api/profile/:id").
- The Journal download includes a "Related concepts" section for concepts linked from the lessons (R9.1) and the export time (R9.2).
- Flow strings (paths, titles, stop sentences, notes) are redacted in the model like every other fact. Patch and Journal size caps count UTF-8 bytes; the patch stops at the first file that does not fit and excludes every later one.
- The Myers trace keeps only the band of diagonals it needs per step (memory about D squared).
- No UI path can put a likely secret into History (2D and 2E-2 refuse such changes), so the patch secret exclusion is defence in depth and is proved by unit tests only.

### F9 gate
- verify: `npm run typecheck && npx vitest run && npm run build`
- Sub-phase 2F gate (build-phases.md): all earlier gates pass again, zero console errors

---

> plan_id: `P2G-SESSION` — Session Restore (spec `.kiro/specs/10-session-restore/`). Active product phase: Phase 2, Sub-phase 2G (the last sub-phase of Phase 2). Status: draft for approval; no node is approved for modification. Depends on 2A to 2F being built. PatchBay's own screens stay black-and-white wireframe with no animation, `AI_MODE=mock` only, no new dependency, no AI call, and no network use except the existing repository loading that a restore re-runs. The 2E-1 isolation files are read only. `scripts/traceability/*` do not exist, so `verify:` commands call npm/vitest directly.

## F10 — Session Restore
Contract: After a browser refresh PatchBay reloads the saved repository address through the normal Loading screen, then restores the screen and the Sandbox settings and lets the earlier sub-phases restore the layout, History, Log, paused practice run, label corrections, and reading level. A small session record (`patchbay.session.v1`) holds only the address, the screen, the Sandbox settings, and two counts. Cancel and failures keep everything and offer Retry, Resume, Reset session, and Back to Start. Back to Start deletes only the session record. Reset session (with confirmation) wipes the session, work, and corrections and keeps the preferences. A "Saved in this browser" block lists what is stored. The sub-phase ends with the Phase 2 exit tests: a refresh matrix, rapid-action tests, and a storage privacy test. Never any secret, file content, or AI text in storage.

### F10.1 — Limits, record, storage helpers, saved-data inventory
- Inputs: the studio, shell, and preview state; a storage object
- Outputs: `SessionRecordSchema`, `validateTarget`, `toIngestTarget`, `loadSession`, `saveSession`, `clearSessionRecord`, `clearAllSession`, `describeSavedData`, `buildSessionRecord`
- Invariants: strict schema with bounds and no extra or secret-like field; at most 4 KB; the record is never built while a load or restore runs or off the Studio; the mode, page, and component are saved only when the user chose them; storage helpers never throw; `clearAllSession` removes exactly the three session keys; the inventory shows sizes and fixed descriptions only
- Files: `src/config/sessionLimits.ts`, `src/store/sessionRecord.ts`, `tests/sessionRecord.test.ts`, `tests/sessionBuild.test.ts`, `tests/savedData.test.ts`
- Depends on: F3.1, F4.6
- verify: `npm run typecheck && npx vitest run tests/sessionRecord.test.ts tests/sessionBuild.test.ts tests/savedData.test.ts`

### F10.2 — Restore store and reset action
- Inputs: restore events
- Outputs: `SessionStoreState` and pure transitions; `resetSessionState`; the session Log lines
- Invariants: transitions ignore a run that is not the pending one; failed and cancelled keep the record; the reset keeps the ingestion run counter and clears every slice and the log; Log lines hold names and counts only
- Files: `src/store/sessionStore.ts`, `src/store/sessionActions.ts`, `tests/sessionStore.test.ts`
- Depends on: F10.1
- verify: `npm run typecheck && npx vitest run tests/sessionStore.test.ts tests/store.test.ts`

### F10.3 — Persistence subscriber
- Inputs: the studio, shell, and session stores
- Outputs: record writes
- Invariants: writes only when the content changed and never while a load runs, a restore is pending, or on the Start screen; never deletes; at most one write per distinct content under rapid changes; blocked storage never throws; subscriptions released
- Files: `src/store/sessionPersistence.ts`, `tests/sessionPersistence.test.ts`
- Depends on: F10.1, F10.2
- verify: `npm run typecheck && npx vitest run tests/sessionPersistence.test.ts`

### F10.4 — Controller, `ingestion.restore`, apply, Back to Start, Reset session
- Inputs: the saved record, the ingestion controller, the stores
- Outputs: automatic restore at startup, Resume, Cancel and failure handling, apply of the screen and Sandbox settings with Log lines, Back to Start, Reset session
- Invariants: starts once per page load; a failed or cancelled restore leaves the record and the other slots untouched; apply happens once, only for the matching run and repository, after the preview is initialised or after 3,000 ms; Back to Start deletes only the session record; Reset session deletes exactly three keys and keeps the preferences; no automatic retry; no network call of its own
- Files: `src/hooks/useIngestion.ts`, `src/hooks/useSessionRestore.ts`, `src/store/previewSlice.ts`, `src/store/previewActions.ts`, `src/hooks/usePreview.ts`, `tests/sessionApply.test.ts`, `tests/sessionReset.test.ts`, `tests/useIngestion.test.ts`
- Depends on: F10.1, F10.2, F10.3, F5.8, F7.8, F7.9, F8.5
- verify: `npm run typecheck && npx vitest run tests/sessionApply.test.ts tests/sessionReset.test.ts tests/useIngestion.test.ts tests/previewState.test.ts tests/previewController.test.ts`

### F10.5 — Scan on Screen 5
- Inputs: opening Screen 5
- Outputs: the 2D scan `ensure()` also runs on Screen 5
- Invariants: never on Screen 3 or during loading; no second scan when one exists or runs; only the one named 2D assertion changes
- Files: `src/components/DomainScreen.tsx`, `tests/crewUi.test.tsx`, `tests/scanController.test.ts`
- Depends on: F6.9, F6.11
- verify: `npm run typecheck && npx vitest run tests/crewUi.test.tsx tests/scanController.test.ts`

### F10.6 — Components
- Inputs: props only
- Outputs: `ResumeBanner`, `SavedDataPanel`, `ResetSessionButton` (with confirmation), `RestoreNotice`
- Invariants: text rendered as text; only Yes, reset acts; no stored value shown, only sizes and fixed descriptions; black and white only, no transition or animation; no Apply, Approve, Reject, Pause, Resume, or Step button
- Files: `src/components/ResumeBanner.tsx`, `src/components/SavedDataPanel.tsx`, `src/components/ResetSessionButton.tsx`, `src/components/RestoreNotice.tsx`, `src/styles.css`, `tests/sessionUi.test.tsx`
- Depends on: F10.1, F10.2
- verify: `npm run typecheck && npx vitest run tests/sessionUi.test.tsx`

### F10.7 — Wiring and restore integration test
- Inputs: the controller and components
- Outputs: the Start, Loading, and Studio screens with the new controls; `useSessionRestore` and persistence in `App`
- Invariants: no existing test edited beyond the one named in F10.5; Screens 4 and 5 unchanged; Back to Start and Reset session effects match the rules table; an end-to-end restore on the samples and a scoped load matches the pre-refresh state
- Files: `src/components/StartScreen.tsx`, `src/components/LoadingScene.tsx`, `src/components/StudioLayout.tsx`, `src/components/ProjectInfo.tsx`, `src/App.tsx`, `src/styles.css`, `tests/sessionUi.test.tsx`, `tests/sessionRestore.test.ts`
- Depends on: F10.4, F10.5, F10.6
- verify: `npm run typecheck && npx vitest run && npm run build`

### F10.8 — Phase 2 exit tests
- Inputs: the whole app at store level with fakes
- Outputs: the refresh matrix, the rapid-action test, and the storage privacy test
- Invariants: for each scenario the restorable state after a refresh equals the state before and the non-restorable items are absent with their Log lines; 1,000 or more random actions with periodic refreshes keep every earlier invariant and bound the writes; only the five known keys are written and no stored value holds file content, a secret, an instruction, a preview document, or a snippet; no source file changes in this task
- Files: `tests/refreshMatrix.test.ts`, `tests/phase2Rapid.test.ts`, `tests/storagePrivacy.test.ts`, `tests/helpers/sessionHarness.ts`
- Depends on: F10.7
- verify: `npm run typecheck && npx vitest run tests/refreshMatrix.test.ts tests/phase2Rapid.test.ts tests/storagePrivacy.test.ts`
- manual gate (Unverified until run): the browser refresh matrix and the Phase 2 exit evidence in `requirements.md` section 6, items 14 and 15

### F10 as built (2G)
- `ingestion.restore(target)` validates with the same schema as the record and starts a foreground load. The session controller lives in `src/hooks/useSessionRestore.ts`; the app starts the restore in a 0 ms timer after the mount settles, because React's StrictMode double effect disposes the ingestion controller once and would cancel a restore started in the first pass.
- The session controller also has `retry()` (the failure panel's Retry re-runs the same restore; the ingestion retry would start an unrelated run id).
- The persistence subscriber captures the target of the load that produced each snapshot, so a failed, cancelled, or dismissed folder reload never changes the saved scope.
- A restore whose loaded snapshot is a different repository (for example renamed on GitHub) applies nothing and writes no restore line.
- The component key is saved as `path#Name` (a safe path and an identifier) and restored only when `findComponents` still finds it in that file.
- `ResetSessionButton` uses a props-only `ResetSessionView`. Learn more and the Screen 5 scan both pass through `DomainScreen`'s `live` prop.
- Existing tests changed: only `tests/useIngestion.test.ts` (an appended `restore` block). The 2D Screen 4 assertion needed no change (effects do not run in the server-render tests); the Screen 5 start is checked by `tests/screen5Scan.test.ts` and the browser matrix.
- Known limit (2B and 2E-1 rule): while another repository's real work holds the 2B slot, Log lines alone never replace it, so a repository with no real work yet does not get its Log back after a refresh. The rapid-action test checks the Log exactly whenever the slot is the current repository's.

### F10 gate
- verify: `npm run typecheck && npx vitest run && npm run build`
- Sub-phase 2G gate (build-phases.md): refresh returns to the same screen with the same work; no secrets or file contents in storage; a failed reload shows a clear error and a reset path
- Phase 2 exit gate (build-phases.md, original): every interactive control updates state predictably; state survives a page refresh and handles rapid repeated clicks without desyncing or crashing

---

> **Phase 2 complete.** Sub-phases 2A to 2G (F3 to F10) are built, tested, reviewed, and merged into `main` (see `PHASE_2_REPORT.md`; 92 test files, 1,666 tests at the end of 2G). The user moved the active phase to **Phase 3 (Sub-phase 3A)** on 2026-11-26. F3 to F10 below are the as-built record and are not open for change except where a spec lists a deliberate change.

---

> plan_id: `P3A-LIVE-CHAT` — Live AI in AI Chat (spec `.kiro/specs/11-live-ai-chat/`). Active product phase: Phase 3, Sub-phase 3A. Status: built (L1 to L12); see `PHASE_3A_REPORT.md`. Black-and-white wireframe, no animation, `AI_MODE=mock` stays the default, no new runtime dependency, free tiers only. `scripts/traceability/*` do not exist, so `verify:` commands call npm/vitest directly.

## F11 — Live AI in AI Chat
Contract: With `AI_MODE=live`, AI Chat answers come from a free provider chain (Gemini, Groq, OpenRouter) through a Model Router, using a Context Engine that sends the smallest useful redacted context and a session cache. The AI can start safe actions and propose changes that enter the existing Approve, Reject, and Undo flow. Mock mode is unchanged. No change is applied without Approve, and only the practice copy changes.

### F11.1 — Contracts, validators, limits, provider table, mock `act` branch
- Inputs: an AI request or result, the environment names
- Outputs: the extended schemas (`act`, `skillId`, `connections`, `startLine`, `action`, `meta`), `AI_LIVE`, the provider table
- Invariants: mock output is byte-identical for every Phase 2 input; `approve`, `reject`, and `reset` can never be an action; `action` is valid only for `act` with no snippets; no key value anywhere in config
- Files: `src/types/contracts.ts`, `src/engine/aiValidate.ts`, `src/engine/mockAssistant.ts`, `src/config/aiLive.ts`, `src/config/aiProviders.ts`, `src/config/budgets-proxy.ts`, `tests/aiContracts.test.ts`, `tests/aiValidate.test.ts`, `tests/mockAssistant.test.ts`, `tests/aiLiveConfig.test.ts`, `tests/aiProviderConfig.test.ts`
- Depends on: F2.1, F2.3
- verify: `npm run typecheck && npx vitest run tests/aiContracts.test.ts tests/aiValidate.test.ts tests/mockAssistant.test.ts tests/aiLiveConfig.test.ts tests/aiProviderConfig.test.ts`

### F11.2 — Card picker and prompt builder
- Inputs: a request, the playbook, a tier
- Outputs: at most 2 cards; a prompt string
- Invariants: cards are chosen on the server only; the prompt never exceeds 12,000 characters; question and snippets stay in their data sections; no secret reaches the prompt
- Files: `src/engine/live/cardPicker.ts`, `src/engine/live/promptBuilder.ts`, `tests/cardPicker.test.ts`, `tests/promptBuilder.test.ts`
- Depends on: F11.1, F9.1
- verify: `npm run typecheck && npx vitest run tests/cardPicker.test.ts tests/promptBuilder.test.ts`

### F11.3 — Answer parser, edits to diff, provider adapters
- Inputs: model text; a prompt; a key and model
- Outputs: a validated `AIResponse` or `bad_answer`; a provider result with an outcome word
- Invariants: the model never writes diff headers; a diff applies to the snippet and reverses exactly; the key is only in a header; fixed endpoints; no provider body in any message
- Files: `src/engine/live/answerParser.ts`, `src/engine/live/providers.ts`, `tests/answerParser.test.ts`, `tests/liveProviders.test.ts`, `tests/helpers/fakeProviders.ts`
- Depends on: F11.1, F11.2
- verify: `npm run typecheck && npx vitest run tests/answerParser.test.ts tests/liveProviders.test.ts`

### F11.4 — Model Router and live assistant
- Inputs: a request, the providers' settings, a clock, a signal
- Outputs: an `AIResult` with `meta`, or a coded failure
- Invariants: fixed order; 429 skips the provider for the request; no same-model retry; 15 s per attempt and 25 s total; heavy falls to light only after all heavy fail and sets `lighter`
- Files: `src/engine/live/modelRouter.ts`, `src/engine/live/liveAssistant.ts`, `tests/modelRouter.test.ts`, `tests/liveAssistant.test.ts`
- Depends on: F11.1, F11.2, F11.3
- verify: `npm run typecheck && npx vitest run tests/modelRouter.test.ts tests/liveAssistant.test.ts`

### F11.5 — `/api/assistant` live mode and status
- Inputs: HTTP request, environment
- Outputs: `200` result, `GET` status, or a coded error
- Invariants: mock path unchanged and reads only `AI_MODE`; live with no provider is `503 unsupported` and never a mock answer; the status returns no key or model; logs hold codes only
- Files: `api/assistant.ts`, `vite.config.ts`, `.env.example`, `README.md`, `tests/assistantApi.test.ts`, `tests/assistantApiLive.test.ts`
- Depends on: F11.4, F2.4
- verify: `npm run typecheck && npx vitest run tests/assistantApi.test.ts tests/assistantApiLive.test.ts`

### F11.6 — Context Engine
- Inputs: a snapshot, chosen paths, a finding, the contents flag, the connection analysis
- Outputs: paths, snippets, up to 3 connection facts, a skill id, notes
- Invariants: no snippet unless the contents box is ticked; whole file only when at most 2 KB; connection facts never hold source text; redacted
- Files: `src/engine/contextEngine.ts`, `tests/contextEngine.test.ts`
- Depends on: F11.1, F5.5
- verify: `npm run typecheck && npx vitest run tests/contextEngine.test.ts`

### F11.7 — Session cache
- Inputs: a request and a live result
- Outputs: a stored or reused result
- Invariants: key includes every snippet fingerprint; failures, actions, and mock results are never stored; at most 30 entries and 256 KB; memory only
- Files: `src/engine/aiCache.ts`, `tests/aiCache.test.ts`
- Depends on: F11.1, F11.6
- verify: `npm run typecheck && npx vitest run tests/aiCache.test.ts`

### F11.8 — Client service, status, consent, controller, Log lines
- Inputs: form values, the store, the status endpoint
- Outputs: requests, results, slice changes, Log lines
- Invariants: a cache hit makes no network call; the notice gates the first live request; no question, snippet, or answer text in the Log or slice; command words never reach the AI
- Files: `src/engine/aiAssistant.ts`, `src/engine/aiStatus.ts`, `src/hooks/useAssistant.ts`, `src/store/aiSlice.ts`, `src/store/aiActions.ts`, `tests/aiAssistant.test.ts`, `tests/aiStatus.test.ts`, `tests/useAssistant.test.ts`, `tests/aiState.test.ts`
- Depends on: F11.5, F11.6, F11.7, F2.5, F2.6
- verify: `npm run typecheck && npx vitest run tests/aiAssistant.test.ts tests/aiStatus.test.ts tests/useAssistant.test.ts tests/aiState.test.ts tests/store.test.ts`

### F11.9 — Action policy, AI proposals into Approve, attempt cap
- Inputs: an AI result, the store state
- Outputs: a harness command, or a queued proposal, or a plain reason
- Invariants: an action can never approve, reject, or reset and never runs when snippets were sent; a queued AI change applies only after Approve, only to the practice copy, with a hash round-trip; at most 3 AI proposals per finding; a waiting AI proposal is never saved
- Files: `src/engine/aiActionPolicy.ts`, `src/engine/aiProposal.ts`, `src/store/aiProposalActions.ts`, `src/store/workSlice.ts`, `src/store/workActions.ts`, `tests/aiActionPolicy.test.ts`, `tests/aiProposal.test.ts`, `tests/aiProposalFlow.test.ts`
- Depends on: F11.1, F11.8, F4.4, F4.5
- verify: `npm run typecheck && npx vitest run tests/aiActionPolicy.test.ts tests/aiProposal.test.ts tests/aiProposalFlow.test.ts tests/workState.test.ts tests/workStorage.test.ts`

### F11.10 — The UI
- Inputs: the store, the controller
- Outputs: banner, notice, finding list, answers, proposal card
- Invariants: wireframe only; the existing mock line is unchanged; no Approve on a display-only patch; all AI text is React text; buttons at least 44 px
- Files: `src/engine/aiNotes.ts`, `src/components/AIStatusBanner.tsx`, `src/components/AINotice.tsx`, `src/components/FindingFocus.tsx`, `src/components/AIAssistantPanel.tsx`, `src/components/AIResponseView.tsx`, `src/components/ProposalCard.tsx`, `src/components/StudioLayout.tsx`, `src/App.tsx`, `src/styles.css`, `tests/aiNotes.test.ts`, `tests/aiPanelLive.test.tsx`, `tests/aiResponseView.test.tsx`
- Depends on: F11.8, F11.9, F2.7, F4.8
- verify: `npm run typecheck && npx vitest run && npm run build`

### F11.11 — Privacy, injection, static, and exit-gate tests
- Inputs: the whole app at store level with fakes
- Outputs: the proofs
- Invariants: sentinels never leave the server or enter the Log, storage, cache, or errors; injection changes nothing; the three Phase 3 exit-gate items pass with fake providers
- Files: `tests/aiPrivacy.test.ts`, `tests/aiInjection.test.ts`, `tests/aiStatic.test.ts`, `tests/phase3aGate.test.ts`, `tests/helpers/aiHarness.ts`
- Depends on: F11.1 to F11.10
- verify: `npm run typecheck && npx vitest run tests/aiPrivacy.test.ts tests/aiInjection.test.ts tests/aiStatic.test.ts tests/phase3aGate.test.ts`

### F11 gate
- verify: `npm run typecheck && npx vitest run && npm run build`
- Phase 3 exit gate (build-phases.md), with fake providers: a deliberate bug is found, a valid patch is proposed and verified; the fix attempts halt at 3; a 429 on the primary falls back to the backup
- manual gate (Unverified until run): the browser run with a fake provider server, and your own real-key check (design section 14)

### F11 as built (3A)
- Defaults are Gemini `gemini-3.1-flash-lite` and `gemini-3.6-flash`, Groq `openai/gpt-oss-20b` and `openai/gpt-oss-120b`, OpenRouter `openrouter/free` for both tiers (verified against the providers' pages on 2026-11-26; real-key use is **Unverified**). Per attempt 15 s, whole request 25 s, browser wait 28 s (raised from 7 / 14 / 15 after a real heavy Gemini request timed out).
- A `plan` answer with no selected file becomes a `clarification` (design 9.2 said "fewer than 2 files"; a plan for one file is accepted).
- Stop rejects a waiting AI change even with no run (R9.7), but an AI-requested `stop` is refused while any change waits (review fix). `undo` and `redo` were removed from the AI's action list after review (user decision): only the user can change History.
- The AI proposal's History title is the fixed text "AI-proposed change to <path>" so no AI text is saved. The byline and the model's summary are shown only.
- Review fixes after the independent review: snippets are cut from the practice copy; the saved answers end on Approve, Undo, Redo, and any practice-copy change; file names sit inside a data block; a "Do something" request carries no connection facts; a held request is dropped when the AI panel is hidden; Send waits for the mode check; mock answers are never handed on.
- Existing tests changed (design 4.3): `assistantApi`, `aiContracts`, `aiValidate`, `mockAssistant`, `aiAssistant`, `aiState`, `useAssistant`, `aiResponseView`, `harnessUi` (appended blocks, plus the 405 and 501 assertions in `assistantApi`).
- Static test: provider host names appear only in `src/config/aiProviders.ts`; key variable names also appear in `liveAssistant.ts` and `aiNotes.ts` (setup text).
- After the first real-key run (a Gemini answer was refused with "gave an answer PatchBay could not use"): output caps raised to 1,500 (light) and 3,000 (heavy) because reasoning models count thinking tokens; a cut-off answer (`MAX_TOKENS` or `length`) is reported as such; every refusal now carries a fixed code word (for example `wrong_shape`), shown in plain words in the error and as `trace=` in the server log; unknown extra fields in a model answer are ignored (never copied); the one selected file may be written `./x`, `/x`, or `a/x`; a null `new_text` means delete the lines.

---

> plan_id: `P3B1-CHECKS-LINTER` — Code checks, Visual Linter, and sandbox compatibility (Phase 3, step 3B-1; spec `.kiro/specs/12-code-checks-visual-linter/`; overall plan `PHASE_3B_IMPLEMENTATION_PLAN.md`). Status: draft for approval; no node is approved for modification. Black-and-white wireframe, no animation, `AI_MODE=mock` stays the default, **no AI request in 3B-1**, one new runtime dependency (`acorn`, approved), free tiers only. `scripts/traceability/*` do not exist, so `verify:` commands call npm/vitest directly.
> Planned, not yet specified: `P3B2-LIBRARY-MAP` (spec 13, nodes F13.x: Knowledge Library, Repo Map, 10 visual templates) and `P3B3-AUTONOMOUS-RUN` (spec 14, nodes F14.x: Crew Run v2, Review and Autopilot, wait-and-resume, Undo this whole run). The old draft `P3B-LIVE-JOURNAL-CREW` (AI explanations in the Journal and narration) is replaced and not part of 3B.

## F12 — Code checks, Visual Linter, and sandbox compatibility
Contract: PatchBay reads JavaScript (with `acorn`), HTML, and CSS and reports real mistakes with the exact place, offers a narrow candidate-and-verify fix, measures the rendered preview at 375, 768, and 1024 px with a confidence on every result, fixes objective visual problems with fixed zero-AI recipes that are re-measured and undone automatically when they don't help, and lets real pages look styled (CDN styles and fonts, small local pictures, and outside `https:` pictures in Look-only mode; CDN scripts, a storage stand-in, and scripts after content in Run-scripts mode). Image bytes are shown only in the Sandbox and never reach an AI. It never runs imported code in PatchBay's page and makes no AI request. Nothing changes without the existing Approve or an explicit recipe button, and only the practice copy changes.

### F12.1 — Dependency, limits, host lists, skills, lesson cards, `Finding` fields
- Inputs: the vision, requirements R1 to R13
- Outputs: `acorn` dependency; `checkLimits.ts`; `previewHosts.ts`; 12 scan skills and 12 lesson cards; optional `confidence` and `measure` on `Finding`
- Invariants: runtime dependencies are exactly `acorn`, `react`, `react-dom`, `zod`; host names exist only in `previewHosts.ts`; one `lesson.<id>` card per skill; text is plain English; limits are provisional
- Files: `package.json`, `package-lock.json`, `src/config/checkLimits.ts`, `src/config/previewHosts.ts`, `src/config/previewLimits.ts`, `src/skillbook/scanSkills.ts`, `src/skillbook/playbook.ts`, `src/engine/scanFindingTypes.ts`, `tests/checkLimits.test.ts`, `tests/aiStatic.test.ts`, `tests/scanSkills.test.ts`, `tests/lessons.test.ts`
- Depends on: F6.1, F9.1, F7.1
- verify: `npm run typecheck && npx vitest run tests/checkLimits.test.ts tests/aiStatic.test.ts tests/scanSkills.test.ts tests/lessons.test.ts`

### F12.2 — JavaScript syntax check, inline scripts, balance check
- Inputs: file path and text
- Outputs: raw findings with line and column; "could not check" when the loader fails
- Invariants: no `eval` or `new Function`; module then script; inline scripts offset to file lines; template syntax skipped; "may not match", never "valid"; names copied only when safe
- Files: `src/engine/checks/acornLoader.ts`, `src/engine/checks/jsSyntax.ts`, `src/engine/checks/inlineScripts.ts`, `src/engine/checks/balance.ts`, `tests/acornLoader.test.ts`, `tests/jsSyntax.test.ts`, `tests/inlineScripts.test.ts`, `tests/balance.test.ts`, `tests/helpers/lintFixtures.ts`
- Depends on: F12.1
- verify: `npm run typecheck && npx vitest run tests/acornLoader.test.ts tests/jsSyntax.test.ts tests/inlineScripts.test.ts tests/balance.test.ts`

### F12.3 — HTML structure check and CSS check
- Inputs: file path and text, an optional CSS probe
- Outputs: raw findings (tags, repeated ids, missing attributes, braces, "Possible invalid CSS")
- Invariants: optional closing tags never reported; template files skipped; no probe means "not checked", never "fine"; the probe type has no network or document access
- Files: `src/engine/checks/htmlStructure.ts`, `src/engine/checks/cssCheck.ts`, `src/engine/checks/cssProbe.ts`, `tests/htmlStructure.test.ts`, `tests/cssCheck.test.ts`, `tests/helpers/fakeCssProbe.ts`
- Depends on: F12.1, F7.2
- verify: `npm run typecheck && npx vitest run tests/htmlStructure.test.ts tests/cssCheck.test.ts`

### F12.4 — Wire the code checks into the scan; browser CSS probe; coverage; samples
- Inputs: loaded files, the analysis, the probe
- Outputs: new findings in the scan result; coverage counts for not-checked files
- Invariants: checks run by extension whatever the label; a loader or probe failure is shown as not checked; the three bundled samples show no unexplained new finding; `CSSStyleSheet` appears only in `cssProbeBrowser.ts`
- Files: `src/engine/checks/index.ts`, `src/engine/checks/cssProbeBrowser.ts`, `src/engine/scanProject.ts`, `src/engine/scanView.ts`, `src/main.tsx`, `tests/codeChecksScan.test.ts`, `tests/scanProject.test.ts`, `tests/scanSamples.test.ts`, `tests/scanController.test.ts`, `tests/screen5Scan.test.ts`
- Depends on: F12.2, F12.3, F6.5
- verify: `npm run typecheck && npx vitest run tests/codeChecksScan.test.ts tests/scanProject.test.ts tests/scanSamples.test.ts tests/scanController.test.ts tests/screen5Scan.test.ts`

### F12.5 — Candidate-and-verify syntax fix
- Inputs: a finding and the file text
- Outputs: a small diff through the existing Approve path, or a plain refusal
- Invariants: exactly one passing candidate; at most 8 characters; no fix at the end of a file; no fix on a secret line; diff at most 2,000 characters; reverses exactly; a later mistake of the same skill is not damage
- Files: `src/engine/checks/syntaxFix.ts`, `src/engine/scanFix.ts`, `tests/syntaxFix.test.ts`, `tests/scanFix.test.ts`, `tests/syntaxFixFlow.test.ts`
- Depends on: F12.2, F12.3, F12.4, F6.3, F4.4
- verify: `npm run typecheck && npx vitest run tests/syntaxFix.test.ts tests/scanFix.test.ts tests/syntaxFixFlow.test.ts tests/workActions.test.ts`

### F12.6 — Look-only sandbox: host matching, CSP, outside styles, blocked list
- Inputs: the page source, the host lists
- Outputs: the preview document with allowed outside style links; the CSP; the blocked-resources list
- Invariants: exact `https:` host match only; `img-src` stays `data:` until F12.9; no script in Look-only mode; sandbox flags and `referrerPolicy` unchanged; `@import` and non-data `url()` in the page's own CSS stay removed
- Files: `src/preview/hostMatch.ts`, `src/preview/blockedReport.ts`, `src/preview/previewFlags.ts`, `src/preview/previewDocument.ts`, `src/components/BlockedList.tsx`, `tests/hostMatch.test.ts`, `tests/previewHosts.test.ts`, `tests/blockedReport.test.ts`, `tests/previewDocument.test.ts`, `tests/previewHostile.test.ts`, `tests/sandboxUi.test.tsx`
- Depends on: F12.1, F7.3
- verify: `npm run typecheck && npx vitest run tests/hostMatch.test.ts tests/previewHosts.test.ts tests/blockedReport.test.ts tests/previewDocument.test.ts tests/previewHostile.test.ts tests/sandboxUi.test.tsx`

### F12.7 — Run-scripts sandbox: script order, CDN scripts, storage stand-in
- Inputs: the page source, the script host list
- Outputs: the Run-scripts document with ordered scripts and the storage stand-in
- Invariants: opaque origin (no `allow-same-origin`) with scripts; `connect-src 'none'`; inspector, stand-in, content, then project scripts; module scripts with `import` or `export` listed as blocked; the stand-in text is a fixed constant
- Files: `src/preview/previewDocument.ts`, `src/preview/previewFlags.ts`, `src/preview/storageShim.ts`, `tests/storageShim.test.ts`, `tests/scriptOrder.test.ts`, `tests/previewDocument.test.ts`, `tests/previewHostile.test.ts`, `tests/previewHosts.test.ts`
- Depends on: F12.6, F7.3, F7.6
- verify: `npm run typecheck && npx vitest run tests/storageShim.test.ts tests/scriptOrder.test.ts tests/previewDocument.test.ts tests/previewHostile.test.ts tests/previewHosts.test.ts`

### F12.8 — Image loader: contracts, caps, signature check, reference finder, loading pass, coverage
- Inputs: loaded HTML and CSS text, the tree sizes, the raw host
- Outputs: an optional `media` list in the snapshot; four policy reason codes; coverage numbers for pictures
- Invariants: types are png, jpg, jpeg, webp, gif, ico only; at most 150 KB per image, 1 MB in all, 30 images; an over-size image is never downloaded; the signature must match the type; only referenced, in-scope images load; bytes live only in `media` and never reach files, scan, Journal, AI, exports, Log, storage, or errors; snapshots without `media` still validate
- Files: `src/types/contracts.ts`, `src/config/budgets.ts`, `src/engine/imageSniff.ts`, `src/engine/mediaRefs.ts`, `src/engine/mediaLoader.ts`, `src/engine/githubSource.ts`, `src/engine/ingestPipeline.ts`, `src/engine/fileSelector.ts`, `src/components/CoveragePanel.tsx`, `tests/imageSniff.test.ts`, `tests/mediaRefs.test.ts`, `tests/mediaLoader.test.ts`, `tests/contracts.test.ts`, `tests/githubSource.test.ts`, `tests/ingestPipeline.test.ts`, `tests/repoApi.test.ts`, `tests/helpers/tinyImages.ts`
- Depends on: F12.1, F1.1, F1.3, F1.4
- verify: `npm run typecheck && npx vitest run tests/imageSniff.test.ts tests/mediaRefs.test.ts tests/mediaLoader.test.ts tests/contracts.test.ts tests/githubSource.test.ts tests/ingestPipeline.test.ts tests/repoApi.test.ts`

### F12.9 — Images in the preview: local embed, outside `https:` images, `img-src`, document limits
- Inputs: the snapshot `media` list, the page source
- Outputs: pictures shown in the Sandbox; labelled placeholders for the rest
- Invariants: local pictures only as `data:` addresses after a signature re-check; outside pictures only for `https:` addresses with no user name, port, IP address, local-looking name, or `srcset`; `img-src` is exactly `data: https:`; no other CSP directive changes; embedded pictures at most 2 MB per document counting repeats; document limit 3 MB; sandbox flags and `referrerPolicy` unchanged
- Files: `src/preview/previewDocument.ts`, `src/preview/previewFlags.ts`, `src/preview/hostMatch.ts`, `src/preview/blockedReport.ts`, `src/components/SandboxPanel.tsx`, `src/components/BlockedList.tsx`, `tests/previewImages.test.ts`, `tests/imageHost.test.ts`, `tests/previewDocument.test.ts`, `tests/previewHostile.test.ts`, `tests/previewHosts.test.ts`, `tests/sandboxUi.test.tsx`
- Depends on: F12.6, F12.7, F12.8, F7.3
- verify: `npm run typecheck && npx vitest run tests/previewImages.test.ts tests/imageHost.test.ts tests/previewDocument.test.ts tests/previewHostile.test.ts tests/previewHosts.test.ts tests/sandboxUi.test.tsx`

### F12.10 — Colours, the pure Visual Linter, real picture measuring, picture-size check, findings
- Inputs: plain-data measurements, page elements, source text
- Outputs: measured findings with confidence and number; "can't measure" counts
- Invariants: overlap never `high` and skips hidden, `fixed`, `sticky`, `absolute`, and parent-child pairs; contrast only on solid backgrounds; tap and small-text checks only up to 768 px; findings hold fixed words and numbers only; caps 25 per kind and 100 in all
- Files: `src/preview/colors.ts`, `src/preview/linter.ts`, `src/preview/linterFindings.ts`, `src/preview/mediaSize.ts`, `src/preview/layoutCheck.ts`, `tests/colors.test.ts`, `tests/linter.test.ts`, `tests/linterOverlap.test.ts`, `tests/linterFindings.test.ts`, `tests/mediaSize.test.ts`, `tests/previewModules.test.ts`
- Depends on: F12.1, F7.7
- verify: `npm run typecheck && npx vitest run tests/colors.test.ts tests/linter.test.ts tests/linterOverlap.test.ts tests/linterFindings.test.ts tests/mediaSize.test.ts tests/previewModules.test.ts`

### F12.11 — Browser measurement reader, Full check, store, summary UI
- Inputs: the live preview frame
- Outputs: the extended measurements; the three-width Full check; the summary, blocked list, and labels in the panels
- Invariants: the reader returns plain data and holds no thresholds; waits for fonts at most 1,500 ms; restores the frame width in `finally`; findings are never saved; "static render (scripts off)" is always shown with measured results; no "no problems" line for an unfinished check
- Files: `src/preview/previewDom.ts`, `src/hooks/usePreview.ts`, `src/store/previewSlice.ts`, `src/store/previewActions.ts`, `src/components/LintSummary.tsx`, `src/components/SandboxPanel.tsx`, `src/components/EditPanel.tsx`, `src/components/FindingDetail.tsx`, `src/components/FindingsTable.tsx`, `src/styles.css`, `tests/previewController.test.ts`, `tests/lintSummaryUi.test.tsx`, `tests/sandboxUi.test.tsx`
- Depends on: F12.6, F12.9, F12.10, F7.9
- verify: `npm run typecheck && npx vitest run tests/previewController.test.ts tests/lintSummaryUi.test.tsx tests/sandboxUi.test.tsx tests/editController.test.ts && npm run build`

### F12.12 — Recipes with re-measure and automatic undo
- Inputs: a measured finding, the element table, the practice copy
- Outputs: a History change kept only when verified, or undone with a plain reason
- Invariants: only mapped plain `.html` elements; fixed validated declarations; kept only if the target is gone at all three widths and nothing new appeared; undone on regression, timeout, stop, or changed page; never undoes another History entry; Log lines hold numbers only; nothing applies until the button is pressed
- Files: `src/preview/recipes.ts`, `src/edit/styleModel.ts`, `src/hooks/useRecipe.ts`, `src/store/previewSlice.ts`, `src/store/previewActions.ts`, `src/components/EditPanel.tsx`, `src/components/SandboxPanel.tsx`, `tests/recipes.test.ts`, `tests/recipeController.test.ts`, `tests/styleModel.test.ts`, `tests/editPad.test.ts`
- Depends on: F12.10, F12.11, F8.1, F8.2, F4.4
- verify: `npm run typecheck && npx vitest run tests/recipes.test.ts tests/recipeController.test.ts tests/styleModel.test.ts tests/editPad.test.ts tests/workState.test.ts`

### F12.13 — Privacy, static, hostile-input, and exit-gate tests
- Inputs: the whole 3B-1 feature at store level with fakes
- Outputs: the proofs
- Invariants: sentinels (including bytes inside images) never reach the Log, storage, errors, findings, the blocked list, or any AI request; no `eval`, network call, or `engine/live` import in checks or preview code; hostile inputs finish within limits; the three gate scenarios pass
- Files: `tests/checksPrivacy.test.ts`, `tests/checksStatic.test.ts`, `tests/checksHostile.test.ts`, `tests/imagePrivacy.test.ts`, `tests/phase3b1Gate.test.ts`, `tests/helpers/lintHarness.ts`
- Depends on: F12.1 to F12.12
- verify: `npm run typecheck && npx vitest run tests/checksPrivacy.test.ts tests/checksStatic.test.ts tests/checksHostile.test.ts tests/imagePrivacy.test.ts tests/phase3b1Gate.test.ts`

### F12 gate
- verify: `npm run typecheck && npx vitest run && npm run build && npm audit`
- 3B-1 gate (build-phases.md, 3B block): all Phase 2 and 3A tests pass again; the same privacy rules hold; the three bundled samples show no unexplained new finding; every recipe is kept only when re-measured clean
- manual gate (Unverified until run): the headless-browser run (design 11), the mutation checks (design 12), and the independent review; real CDN hosts are **Unverified** (the browser run uses stand-ins)

### F12 as built (3B-1)
Deviations from the spec text (details in `PHASE_3B1_REPORT.md`):
- Baseline was 113 files / 2,119 tests (follow-up tests were added after the 3A report said 2,105).
- Skipped code checks are reported in a new optional `coverage.codeNotChecked` (by reason), not in `couldNotCheck`, so existing coverage tests and `partial` are unchanged. Reasons include `jsx` (React code in a `.js` file).
- JavaScript auto-fix is stricter than "first error gone": a candidate must make the WHOLE file parse cleanly; end-of-file errors are never auto-fixed.
- Skill ids use `scan.frontend.*`. 29 skills, 42 cards.
- Findings carry `measure.info.{tag,col}`; recipes pick the element by tag and column (several elements can start on one line). Overflow findings gained `confidence: 'high'`.
- "Check at all widths" label kept (existing test); `blockedExternal` kept; extra block reasons `local_missing` and `picture_*`.
- One decision point for "another change was made" in the recipe controller (`undo()` refuses with a plain message).
- The referrer wording is exact: "PatchBay's address is not sent as a referrer"; a font requested by an allowed style sheet carries that style sheet's host.
- Two layers (IPv4 rule, last-label letters rule) both reject numeric hosts; mutation checks remove both together.
- Independent review fixes: JSX in `.js` is "not checked", `}` no longer starts a regex guess, linked pictures measure the nearest boxed ancestor, CSS line numbers after a cut-short string.

## F14 — Autonomous Crew Run v2
Contract: A Crew run measures the Sandbox, optionally runs an AI Deep Audit (live AI only, exact-quote guard, results labelled "Possible (AI)"), builds a frozen queue from the findings, and works through it while the page is open: free code fixes first, then free visual recipes, then single-file AI fixes (static, visual, and AI-found findings). Review is the default (every change waits for Approve or Apply); one Autopilot switch per run lets the app apply a change after its own safety checks, re-check it (re-scan, and re-measure at 375, 768, and 1024 px) and undo it automatically if the re-check fails; AI-found bugs are never auto-applied. "Undo this run" reverts every change of the run, newest first, or changes nothing. When every free AI provider is busy the run waits and resumes from saved clock times; a daily limit stops it safely as `paused_quota`. `api/assistant.ts` passes the provider's wait time (a number of seconds and `minute|day|unknown`, never provider text). A tiny bookmark (ids and numbers only) lets a refresh be followed by "Resume run". The AI never approves, rejects, undoes, resets, or changes the run mode. No AI text, quote, key, or file text is stored or logged. Only the practice copy changes. No new dependency; one new storage key (`patchbay.run.v1`).

### F14.1 — Limits, history 120, diffs 4,000, saved-data cap 768 KiB, `runId`
- Inputs: requirements R1, R6, R19
- Outputs: `crewRunLimits.ts`, `auditLimits.ts`; History 120; `maxDiffChars` and `AI_LIVE.maxProposalDiffChars` 4,000; `maxSavedBytes` 768 KiB; optional `runId` on History entries
- Invariants: limits provisional in one place; free-fix caps stay 2,000; old records without `runId` load; the worst case (120 x 4,000 escaped) saves, loads, and replays; a too-big record is skipped and the old one stays
- Files: `src/config/crewRunLimits.ts`, `src/config/auditLimits.ts`, `src/config/workLimits.ts`, `src/config/aiLive.ts`, `src/store/workSlice.ts`, `src/store/workStorage.ts`, `tests/crewRunLimits.test.ts`, `tests/auditLimits.test.ts`, `tests/workStorage.test.ts`, `tests/workState.test.ts`, `tests/sessionRestore.test.ts`, `tests/aiLiveConfig.test.ts`, `tests/commands.test.ts`, `tests/aiStatic.test.ts`
- Depends on: F12 (3B-1), F10
- verify: `npm run typecheck && npx vitest run tests/crewRunLimits.test.ts tests/auditLimits.test.ts tests/workStorage.test.ts tests/workState.test.ts tests/sessionRestore.test.ts tests/aiLiveConfig.test.ts tests/commands.test.ts tests/aiStatic.test.ts tests/scanFix.test.ts tests/checkLimits.test.ts`

### F14.2 — 429 wait-time passthrough
- Inputs: requirement R11
- Outputs: `retryAfterSeconds` and `limit` on the 429 answer, the `Retry-After` header, and on `AssistantError`
- Invariants: only a clamped integer and a three-value word leave the adapter; provider text never reaches response, Log, or storage; shortest wait; `day` only if all say day; older answers work; keys stay server-side
- Files: `src/engine/live/providers.ts`, `src/engine/live/modelRouter.ts`, `src/engine/live/liveAssistant.ts`, `api/assistant.ts`, `src/types/contracts.ts`, `src/engine/aiAssistant.ts`, `src/store/aiActions.ts`, `src/store/aiSlice.ts`, `tests/waitPassthrough.test.ts`, `tests/liveProviders.test.ts`, `tests/liveAssistant.test.ts`, `tests/assistantApiLive.test.ts`, `tests/contracts.test.ts`, `tests/aiPrivacy.test.ts`
- Depends on: F11
- verify: `npm run typecheck && npx vitest run tests/waitPassthrough.test.ts tests/liveProviders.test.ts tests/liveAssistant.test.ts tests/assistantApiLive.test.ts tests/contracts.test.ts tests/aiPrivacy.test.ts tests/aiStatic.test.ts`

### F14.3 — Audit contracts and the server quote guard
- Inputs: requirement R16, design 11
- Outputs: `audit` task (light tier); `audit_findings` response; optional `measured` request field; server-side quote check; mock answer
- Invariants: a finding survives only if its path is the requested one, its line is inside the window, and its quote (8 to 200 characters, not punctuation, not redacted) is in that line; no existing task or response changes behaviour
- Files: `src/types/contracts.ts`, `src/engine/aiValidate.ts`, `src/engine/live/answerParser.ts`, `src/engine/live/promptBuilder.ts`, `src/engine/live/modelRouter.ts`, `src/engine/live/liveAssistant.ts`, `src/engine/mockAssistant.ts`, `src/engine/contextEngine.ts`, `src/engine/aiAssistant.ts`, `src/components/AIResponseView.tsx`, `tests/auditGuard.test.ts`, `tests/contracts.test.ts`, `tests/aiContracts.test.ts`, `tests/aiValidate.test.ts`, `tests/answerParser.test.ts`, `tests/promptBuilder.test.ts`, `tests/modelRouter.test.ts`, `tests/mockAssistant.test.ts`, `tests/aiResponseView.test.tsx`
- Depends on: F14.1, F11
- verify: `npm run typecheck && npx vitest run tests/auditGuard.test.ts tests/contracts.test.ts tests/aiContracts.test.ts tests/aiValidate.test.ts tests/answerParser.test.ts tests/promptBuilder.test.ts tests/modelRouter.test.ts tests/mockAssistant.test.ts tests/aiResponseView.test.tsx tests/aiStatic.test.ts tests/aiInjection.test.ts`

### F14.4 — Audit engine
- Inputs: requirement R16
- Outputs: file ranking, window request builder, browser quote check, AI-found findings (`Possible (AI)`), skill `scan.ai.possible-bug` and one lesson card
- Invariants: deterministic ranking; at most 12 chunks; one file and at most 100 lines and 6 KiB per request; redacted; area from PatchBay's rule, not the AI; AI text for display only, memory only
- Files: `src/engine/audit/auditRank.ts`, `src/engine/audit/auditRequest.ts`, `src/engine/audit/auditVerify.ts`, `src/engine/scanFindingTypes.ts`, `src/skillbook/scanSkills.ts`, `src/skillbook/playbook.ts`, `src/engine/scanView.ts`, `tests/helpers/auditFixtures.ts`, `tests/auditRank.test.ts`, `tests/auditRequest.test.ts`, `tests/auditVerify.test.ts`, `tests/scanSkills.test.ts`, `tests/lessons.test.ts`
- Depends on: F14.3, F6
- verify: `npm run typecheck && npx vitest run tests/auditRank.test.ts tests/auditRequest.test.ts tests/auditVerify.test.ts tests/scanSkills.test.ts tests/lessons.test.ts tests/scanView.test.ts tests/aiStatic.test.ts`

### F14.5 — Queue builder and run state
- Inputs: requirement R1
- Outputs: ordered frozen queue (fix, recipe, ai) with guided list, caps, skip reasons; in-memory run state and summary
- Invariants: pure and deterministic; caps 60 items, 15 AI items, 35 AI requests; mock mode and missing consent skip `ai` items; notes are fixed phrases only; never stored
- Files: `src/engine/crewQueue.ts`, `src/store/crewRunState.ts`, `src/engine/practiceScript.ts`, `src/engine/crewScript.ts`, `tests/helpers/runFixtures.ts`, `tests/crewQueue.test.ts`, `tests/crewRunState.test.ts`, `tests/crewRun.test.ts`
- Depends on: F14.1, F14.4, F6
- verify: `npm run typecheck && npx vitest run tests/crewQueue.test.ts tests/crewRunState.test.ts tests/crewRun.test.ts`

### F14.6 — Run-level undo
- Inputs: requirement R6
- Outputs: `undo run` command, all-or-nothing undo, run-aware merge rule
- Invariants: simulation before any change; tail check; exact refusal reasons; never an AI action; Redo works one at a time afterward
- Files: `src/store/runUndo.ts`, `src/store/workActions.ts`, `src/store/workSlice.ts`, `src/engine/commands.ts`, `tests/runUndo.test.ts`, `tests/workActions.test.ts`, `tests/commands.test.ts`, `tests/aiActionPolicy.test.ts`
- Depends on: F14.1, F4
- verify: `npm run typecheck && npx vitest run tests/runUndo.test.ts tests/workActions.test.ts tests/commands.test.ts tests/aiActionPolicy.test.ts tests/workState.test.ts`

### F14.7 — Keep-or-undo decision and Autopilot apply
- Inputs: requirements R5, R8
- Outputs: `decideKeep`; `autoApply` through the real Approve path; automatic undo; run cap switches to Review
- Invariants: kept only if target gone, no skill count up, no new visual key, no worse width; undo only the newest entry, else stop; AI-found bugs never auto-applied; wording "no longer found", never "fixed"
- Files: `src/engine/runVerify.ts`, `src/store/workActions.ts`, `src/store/crewRunState.ts`, `tests/runVerify.test.ts`, `tests/autoApply.test.ts`, `tests/workActions.test.ts`
- Depends on: F14.5, F14.6, F12.12
- verify: `npm run typecheck && npx vitest run tests/runVerify.test.ts tests/autoApply.test.ts tests/workActions.test.ts`

### F14.8 — Run controller: auto-measure, fix stage, Review, Stop
- Inputs: requirements R2, R4, R12, R18
- Outputs: `createCrewRunController`, `useCrewRun`; Sandbox hooks `checkAll`, `ensureMeasurable`, `canMeasureNow`; auto-measure at Start
- Invariants: Review changes nothing without Approve or Apply; Autopilot never default; auto-measure never turns scripts on and never runs while a check runs; Stop leaves no half-applied change; dispose removes every timer and subscription
- Files: `src/hooks/useCrewRun.ts`, `src/edit/previewHandle.ts`, `src/components/SandboxPanel.tsx`, `src/store/workActions.ts`, `src/engine/scanView.ts`, `tests/helpers/clockHarness.ts`, `tests/crewRunController.test.ts`, `tests/crewAutoMeasure.test.ts`, `tests/sandboxUi.test.tsx`, `tests/harnessController.test.ts`
- Depends on: F14.5, F14.7, F4, F12.11
- verify: `npm run typecheck && npx vitest run tests/crewRunController.test.ts tests/crewAutoMeasure.test.ts tests/crewRun.test.ts tests/harnessController.test.ts tests/sandboxUi.test.tsx tests/previewController.test.ts`

### F14.9 — Recipe stage and AI stage
- Inputs: requirements R3, R7
- Outputs: recipe items with start conditions; AI fixes for static, visual, and AI-found findings with `queueOwned` requests and the `measured` line
- Invariants: `queueOwned` exists only in the controller; the AI never approves or sets the mode; a rate limit is not a try; 3 tries per finding; normal AI Chat still refuses during a run; no AI text stored
- Files: `src/hooks/useCrewRun.ts`, `src/hooks/useRecipe.ts`, `src/hooks/useAssistant.ts`, `src/hooks/useAIHandoff.ts`, `src/engine/aiProposal.ts`, `src/store/aiProposalActions.ts`, `src/engine/visualMeasured.ts`, `src/engine/contextEngine.ts`, `tests/crewRecipeStage.test.ts`, `tests/crewAiStage.test.ts`, `tests/visualMeasured.test.ts`, `tests/aiProposal.test.ts`, `tests/aiProposalFlow.test.ts`, `tests/recipeController.test.ts`, `tests/aiActionPolicy.test.ts`
- Depends on: F14.8, F14.2, F14.3, F11, F12.12
- verify: `npm run typecheck && npx vitest run tests/crewRecipeStage.test.ts tests/crewAiStage.test.ts tests/visualMeasured.test.ts tests/aiProposal.test.ts tests/aiProposalFlow.test.ts tests/recipeController.test.ts tests/aiActionPolicy.test.ts tests/contextEngine.test.ts`

### F14.10 — Audit stage, wait and resume, quota
- Inputs: requirements R9, R10, R16
- Outputs: the audit stage; `planWait`; waiting status with `resumeAt`; `paused_quota`; Continue
- Invariants: audit needs live mode, consent, and the tick; min wait 5 s; over 300 s or `day` is quota; 3 waits per item; 900 s per run; resume decided by the clock; `visibilitychange` handled; every run terminates
- Files: `src/engine/waitPlan.ts`, `src/hooks/useCrewRun.ts`, `src/store/crewRunState.ts`, `tests/waitPlan.test.ts`, `tests/crewWait.test.ts`, `tests/crewAudit.test.ts`, `tests/crewRunController.test.ts`
- Depends on: F14.2, F14.4, F14.9
- verify: `npm run typecheck && npx vitest run tests/waitPlan.test.ts tests/crewWait.test.ts tests/crewAudit.test.ts tests/crewRunController.test.ts`

### F14.11 — Run bookmark and Resume run
- Inputs: requirements R12, R17
- Outputs: `patchbay.run.v1` bookmark (<= 16 KiB); `validateBookmark`; Resume run; sixth saved row; Reset removes it
- Invariants: ids and numbers only: never file text, a quote, AI text, or Autopilot; refused when the repository, applied count, or newest hash differs; nothing starts by itself; the only new storage key
- Files: `src/store/runStorage.ts`, `src/hooks/useRunResume.ts`, `src/hooks/useCrewRun.ts`, `src/store/sessionRecord.ts`, `src/hooks/useSessionRestore.ts`, `src/components/SavedDataPanel.tsx`, `tests/runStorage.test.ts`, `tests/runResume.test.ts`, `tests/storagePrivacy.test.ts`, `tests/savedData.test.ts`, `tests/sessionRecord.test.ts`, `tests/sessionReset.test.ts`, `tests/sessionUi.test.tsx`, `tests/aiStatic.test.ts`
- Depends on: F14.8, F14.10, F10
- verify: `npm run typecheck && npx vitest run tests/runStorage.test.ts tests/runResume.test.ts tests/storagePrivacy.test.ts tests/savedData.test.ts tests/sessionRecord.test.ts tests/sessionReset.test.ts tests/sessionUi.test.tsx tests/aiStatic.test.ts tests/sessionRestore.test.ts`

### F14.12 — Run panel and summary
- Inputs: requirement R13
- Outputs: Run panel, summary, Autopilot confirm, Deep Audit tick, countdown, Resume run, labels
- Invariants: wireframe `#000`/`#fff`, no motion; every state has text; only fixed phrases, paths, numbers, and the labelled AI title and note are shown
- Files: `src/components/CrewRunPanel.tsx`, `src/components/CrewRunSummary.tsx`, `src/components/SkeletonCrewScreen.tsx`, `src/components/StopBar.tsx`, `src/components/ChangesMade.tsx`, `src/components/HistoryPanel.tsx`, `src/components/CrewNarration.tsx`, `src/components/FindingDetail.tsx`, `src/styles.css`, `tests/crewRunUi.test.tsx`, `tests/crewUi.test.tsx`
- Depends on: F14.8 to F14.11
- verify: `npm run typecheck && npx vitest run tests/crewRunUi.test.tsx tests/crewUi.test.tsx tests/sandboxUi.test.tsx tests/findingDetail.test.tsx`

### F14.13 — Privacy, static, hostile, and gate tests
- Inputs: requirements R14, R15, section 6
- Outputs: sentinel, static, hostile-input, and exit-gate tests with a fake provider server
- Invariants: key, AI answer, quote, explanation, question, file text, and provider error text never reach Log, History (except diffs), storage, bookmark, errors, summary, or exports; exactly one new storage key; browser code never imports the live engine
- Files: `tests/crewPrivacy.test.ts`, `tests/crewStatic.test.ts`, `tests/crewHostile.test.ts`, `tests/phase3b3Gate.test.ts`, `tests/helpers/fakeProviderServer.ts`
- Depends on: F14.1 to F14.12
- verify: `npm run typecheck && npx vitest run tests/crewPrivacy.test.ts tests/crewStatic.test.ts tests/crewHostile.test.ts tests/phase3b3Gate.test.ts`

### F14 gate
- verify: `npm run typecheck && npx vitest run && npm run build && npm audit`
- 3B-3 gate (requirements section 6): all earlier tests pass again; queue order, Deep Audit guard, Review, Autopilot keep and undo (including a worse width), Undo this run, wait and resume, `paused_quota`, the 3-attempt cap, the 429 passthrough, the bookmark, auto-measure, and the 120 x 4,000 storage case pass their tests; the privacy and static tests pass
- manual gate (Unverified until run): the real-browser run with fake providers, the 60 mutation checks (design 12), the independent review; real provider headers, real daily quotas, real AI audit quality, sleeping tabs on real devices, and phones are **Unverified**

### F14 as built (3B-3)
Deviations from the spec text (details in `PHASE_3B3_REPORT.md`):
- Baseline 149 files / 2,491 tests; final 182 files / 3,608 tests. 71 mutation rows (60 designed, 2 extra, 9 for review fixes) all killed on the final pass.
- **A5/A8:** the queue run is a normal `Run` of kind `crew` flagged `driver: 'queue'`; the step timer never advances it. Typed or AI `start crew` goes to the same controller in Review mode with no code-lines consent. The Edit panel is closed while a queue run is active.
- **A9:** recipe stage calls `checkAll()` once more if no current three-width check exists (a change discards it). `queueOwned` is a code-level option of `SendInput` only. `prebuilt` (audit) requests are honoured only with `queueOwned`.
- **A10:** quota during the audit lets the free stages run and pauses at the first AI item; Continue resets the wait budget.
- **A11/review:** bookmark cap 16 KiB (60 ids exceeded 4 KiB). **Resume does not reuse saved consent**; the tick is the Run panel's own and is off after a refresh (R17 changed after review). AI-found ids are not in the bookmark.
- **A12:** the run panel has its own consent tick ("Let the AI read code lines") and a Deep Audit tick. Two start buttons exist on the Skeleton screen (the older one routes to the same controller).
- **Gate (browser run) found five real bugs**, all fixed with regression tests: AI sends refused because `send` returned `null`; the first-live-request notice invisible on the Skeleton screen; a visual AI item skipped after a one-width check; Autopilot re-measure ran before the patched page rendered; a long path made the narration scroll sideways at 375 px.
- **Independent review: nine fixes** (Review wording for visual and AI-found items, AI-found lifecycle and re-verify, exact target line in `decideKeep`, Resume consent, Stop during re-measure, Undo while paused, replaced vs declined notice, bookmark ids, secret files in the audit).
- Worst case for the saved record: 120 diffs of 4,000 characters fit (realistic escaping); a fully escaped adversarial record is skipped with the Log note and the old record stays.
- Unverified: real provider headers and quotas, real AI audit quality, the 20-change cap in a browser (needs 20+ findings), sleeping tabs on real devices, phones, non-Chromium browsers.

## F13 — Knowledge Library, Repo Map, and Visual Templates
> plan_id: `P3B2-LIBRARY-MAP` — Phase 3, step 3B-2; spec `.kiro/specs/13-knowledge-library-repo-map-templates/`; overall plan `PHASE_3B_IMPLEMENTATION_PLAN.md`. Status: spec updated 2026-11-29; batch "Go" for W1 to W8 given by the user the same day. Black-and-white wireframe, no animation, `AI_MODE=mock` stays the default, no new runtime dependency, no new storage key. (The stale "Planned, not yet specified" line under F11 is left as history; F13 is now specified and F14 is built.)

Contract: PatchBay holds a starter set of 47 written fix recipes in language-split JSON packs (html, css, javascript, servers, python; project type, pattern, bug, fix; each locked to its file languages and gated by trigger rules; packs loaded lazily in the browser) that are looked up with 0 AI tokens, shown next to a finding, and added (at most 2) to AI requests (including Deep Audit, never `act`) by the server; builds a plain-text Repo Map (at most 3,000 characters: files, links between them, routes, function, class, and component names in JavaScript and Python; never source lines or values) from the practice copy and sends it only when the code-lines consent is on; and holds 10 visual templates as data (every colour pair passes the 4.5:1 contrast rule) that the crew run can apply, through the AI and the normal patch path, as one optional last "Design upgrade" item that the 3B-1 Visual Linter re-measures at 375, 768, and 1024 px and that is undone automatically if any kind of problem gets worse. The AI never chooses library or template text, never approves, and never changes the run mode. No library, map, template, AI, or file text is stored or logged.

### F13.1 — Limits, contract fields, validators, cache key
- Inputs: requirements R6.1, R6.6, R9.5, R10
- Outputs: `knowledgeLimits.ts`; optional `repoMap` and `templateId` on `AIRequest`; validator rules; cache key parts only when present
- Invariants: keys without the new fields are byte-identical to before; `repoMap` only for `explain`, `review_finding`, `suggest_change`, starts with `REPO MAP v1`, no secret, no `<data`; `templateId` only for `suggest_change` with one path and a known id; limits provisional in one file
- Files: `src/config/knowledgeLimits.ts`, `src/types/contracts.ts`, `src/engine/aiValidate.ts`, `src/engine/aiCache.ts`, `src/engine/aiAssistant.ts`, `tests/knowledgeLimits.test.ts`, `tests/contracts.test.ts`, `tests/aiContracts.test.ts`, `tests/aiValidate.test.ts`, `tests/aiCache.test.ts`, `tests/aiStatic.test.ts`
- Depends on: F11.1, F14.3
- verify: `npm run typecheck && npx vitest run tests/knowledgeLimits.test.ts tests/contracts.test.ts tests/aiContracts.test.ts tests/aiValidate.test.ts tests/aiCache.test.ts tests/aiStatic.test.ts`

### F13.2 — The Knowledge Library: JSON packs, schema, language lock, triggers, lazy loading, validation, lookup
- Inputs: requirements R1, R2
- Outputs: five JSON packs with 47 starter entries (Python pack of 14); strict schema with `languages` (the lock) and `triggers`; `renderEntry` (at most 600 characters); `loadPacks` and `packsForPaths` (lazy, client); `libraryServer` (all packs, server); `pickEntries`; the validation test that checks every pack file found in the folder
- Invariants: unique ids across packs; no duplicates; every skill id exists; pack and lock consistency; at most 2 picked, deterministic, score order skill tie then patterns then keywords; patterns are literal text; fail closed with no path; no `<data`, no secret-looking text; plain English; no network, no clock, no randomness; a pack for an absent language is never loaded
- Files: `src/skillbook/library/librarySchema.ts`, `libraryPacks.ts`, `loadPacks.ts`, `libraryServer.ts`, `renderEntry.ts`, `libraryLookup.ts`, `index.ts`, `packs/*.json`, `packs/index.ts`, `src/hooks/useLibraryPacks.ts`, `src/skillbook/index.ts`, `tests/libraryValidation.test.ts`, `tests/libraryStarter.test.ts`, `tests/libraryLock.test.ts`, `tests/libraryLoad.test.ts`, `tests/libraryLookup.test.ts`, `tests/helpers/knowledgeFixtures.ts`
- Depends on: F13.1, F9.1, F6.1
- verify: `npm run typecheck && npx vitest run tests/libraryValidation.test.ts tests/libraryStarter.test.ts tests/libraryLock.test.ts tests/libraryLoad.test.ts tests/libraryLookup.test.ts tests/scanSkills.test.ts tests/lessons.test.ts`

### F13.3 — Library in AI requests and the "Known recipe (no AI)" fold
- Inputs: requirements R3, R4
- Outputs: `LIBRARY` data block for `explain`, `review_finding`, `suggest_change`, `audit`; one rule sentence; new cut order; `LibraryRecipe` fold in the finding detail
- Invariants: the server reads recipes from its own data; the browser sends none; none for `act`; an audit request gets recipes only through its own code window; `neutral()` applied; mock answers unchanged; the fold sends no request and shows only for a tied skill
- Files: `src/engine/live/liveAssistant.ts`, `src/engine/live/promptBuilder.ts`, `src/components/LibraryRecipe.tsx`, `src/components/FindingDetail.tsx`, `tests/libraryPrompt.test.ts`, `tests/libraryRecipeUi.test.tsx`, `tests/promptBuilder.test.ts`, `tests/liveAssistant.test.ts`, `tests/mockAssistant.test.ts`
- Depends on: F13.2, F11.2, F11.4
- verify: `npm run typecheck && npx vitest run tests/libraryPrompt.test.ts tests/libraryRecipeUi.test.tsx tests/promptBuilder.test.ts tests/liveAssistant.test.ts tests/mockAssistant.test.ts tests/aiInjection.test.ts tests/aiStatic.test.ts`

### F13.4 — Name reader and Repo Map builder
- Inputs: requirement R5
- Outputs: `readNames` (JavaScript family, Python top-level `def` and `class`, HTML, CSS); `buildRepoMap` (at most 40 files and 3,000 characters; focus files and neighbours first; `... and N more files`)
- Invariants: pure, linear, deterministic; names from masked code only; at most 8 names; paths, route addresses, and identifiers only; secret-looking names dropped; unread files marked; Python lists top-level names only; never stored
- Files: `src/engine/repoMap/readNames.ts`, `buildRepoMap.ts`, `index.ts`, `tests/readNames.test.ts`, `tests/repoMap.test.ts`, `tests/repoMapSamples.test.ts`, `tests/knowledgeHostile.test.ts`, `tests/helpers/knowledgeFixtures.ts`
- Depends on: F13.1, F5.2, F5.5
- verify: `npm run typecheck && npx vitest run tests/readNames.test.ts tests/repoMap.test.ts tests/repoMapSamples.test.ts tests/knowledgeHostile.test.ts tests/connectionMap.test.ts`

### F13.5 — Repo Map in AI requests
- Inputs: requirement R6
- Outputs: lazy map builder in the context engine; `REPO MAP` data block; line-wise cut; user-facing notes
- Invariants: built only with the code-lines consent (a Deep Audit chunk request gets a map with its file as focus); from the practice copy; never for `act`; not built without a scan; cut by whole lines from the end, keeping the first line and focus lines; `neutral()` applied; the crew AI stage gets it through the same send path
- Files: `src/engine/contextEngine.ts`, `src/hooks/useAssistant.ts`, `src/engine/live/promptBuilder.ts`, `src/engine/aiAssistant.ts`, `src/engine/audit/auditRequest.ts`, `src/hooks/crewAuditStage.ts`, `src/hooks/useCrewRun.ts`, `tests/repoMapPrompt.test.ts`, `tests/contextEngine.test.ts`, `tests/promptBuilder.test.ts`, `tests/useAssistant.test.ts`, `tests/auditRequest.test.ts`, `tests/crewAudit.test.ts`
- Depends on: F13.1, F13.4, F11.6
- verify: `npm run typecheck && npx vitest run tests/repoMapPrompt.test.ts tests/contextEngine.test.ts tests/promptBuilder.test.ts tests/useAssistant.test.ts tests/crewAiStage.test.ts tests/auditRequest.test.ts tests/crewAudit.test.ts tests/aiPrivacy.test.ts`

### F13.6 — The 10 templates: schema, data, CSS builder, contrast
- Inputs: requirements R7, R8
- Outputs: 10 templates (5 modern, 5 classic); fixed system font table; `templateCss` (at most 1,800 characters and 30 lines)
- Invariants: strict schema; every contrast pair passes with the real `contrastRatio` (text 4.5, muted 4.5, onPrimary 4.5, text on both gradient ends and their average 4.5, primary and accent on bg 3, button height at least 44); the CSS contains no quote, backslash, angle bracket, `url(`, `@import`, or `expression(`; no template value reaches PatchBay's own CSS; no downloaded font
- Files: `src/skillbook/templates/templateSchema.ts`, `templates.ts`, `fonts.ts`, `templateCss.ts`, `index.ts`, `tests/templateData.test.ts`, `tests/templateContrast.test.ts`, `tests/templateCss.test.ts`
- Depends on: F13.1, F12.10 (`colors.ts`)
- verify: `npm run typecheck && npx vitest run tests/templateData.test.ts tests/templateContrast.test.ts tests/templateCss.test.ts tests/colors.test.ts tests/cssCheck.test.ts`

### F13.7 — Design upgrade item in the crew run
- Inputs: requirement R9, design 6
- Outputs: `designTarget`; skill `scan.frontend.design-upgrade` and one lesson card; origin `design` and one extra last AI item; a second request path with `templateId`; `TEMPLATE` data block; keep-or-undo rule for a design item; bookmark id rule; select in the Run panel
- Invariants: last in the queue; counts toward the 15 AI items and 35 requests and is cut first; skipped in mock and without consent; Review waits for Approve; Autopilot keeps it only if no problem kind is higher at any of the three widths and the re-scan is clean; unmeasurable is never auto-kept; the 3-try cap holds and a rate limit is not a try; Undo this run removes it; one file only; the server (not the browser) supplies template text; hex colours shown as text only
- Files: `src/engine/designTarget.ts`, `src/skillbook/scanSkills.ts`, `src/skillbook/playbook.ts`, `src/engine/crewQueue.ts`, `src/hooks/crewAiStage.ts`, `src/engine/runVerify.ts`, `src/hooks/useCrewRun.ts`, `src/store/crewRunState.ts`, `src/store/runStorage.ts`, `src/engine/live/promptBuilder.ts`, `src/engine/live/liveAssistant.ts`, `src/hooks/useAssistant.ts`, `src/components/DesignUpgradePick.tsx`, `src/components/CrewRunPanel.tsx`, `src/styles.css`, `tests/designTarget.test.ts`, `tests/designQueue.test.ts`, `tests/designRun.test.ts`, `tests/crewQueue.test.ts`, `tests/runVerify.test.ts`, `tests/runStorage.test.ts`, `tests/scanSkills.test.ts`, `tests/lessons.test.ts`, `tests/crewRunUi.test.tsx`
- Depends on: F13.3, F13.5, F13.6, F14.5, F14.7, F14.9, F14.11
- verify: `npm run typecheck && npx vitest run tests/designTarget.test.ts tests/designQueue.test.ts tests/designRun.test.ts tests/crewQueue.test.ts tests/runVerify.test.ts tests/runStorage.test.ts tests/crewRunUi.test.tsx tests/crewRun.test.ts tests/crewAiStage.test.ts tests/runUndo.test.ts tests/scanSkills.test.ts tests/lessons.test.ts`

### F13.8 — Privacy, static, hostile, and exit-gate tests; mutation checks; browser run; review; docs
- Inputs: requirements R11, R12, R13, section 5
- Outputs: sentinel privacy tests; static tests (no new storage key, no new dependency, no network call, live engine out of the browser bundle, no template value in PatchBay CSS); hostile-input tests; `phase3b2Gate.test.ts`; about 41 mutation checks; real-browser run; independent review; README section; "F13 as built"; `PHASE_3B2_REPORT.md`
- Invariants: no weakened assertion; every mutant killed or the redundant code removed; unverified items named in the report
- Files: `tests/knowledgePrivacy.test.ts`, `tests/knowledgeStatic.test.ts`, `tests/knowledgeHostile.test.ts`, `tests/phase3b2Gate.test.ts`, `tests/helpers/knowledgeFixtures.ts`, `README.md`, `traceability/PLAN.md`, `PHASE_3B2_REPORT.md` (review fixes may touch any file in scope of F13.1 to F13.7)
- Depends on: F13.1 to F13.7
- verify: `npm run typecheck && npx vitest run && npm run build && npm audit`

### F13 gate
- verify: `npm run typecheck && npx vitest run && npm run build && npm audit`
- 3B-2 gate (requirements section 5): all earlier tests pass again; schema and contrast tests pass; library entries reach only the right requests; the map is capped, deterministic, consent-gated and holds no source lines or values; the design item is last, measured, kept only when nothing gets worse, and removed by Undo this run; privacy and static tests pass
- manual gate (Unverified until run): the headless-browser run (design 10), the about 41 mutation checks (design 11), and the independent review; real AI answer quality with recipes, maps, and templates, real provider limits, and phones are **Unverified**

### F13 as built (3B-2)
Deviations from the spec text (details in `PHASE_3B2_REPORT.md`):
- **F13.2:** `projectType` and `pattern` are plain words (no code change for a new one); 47 starter recipes (the spec said 28 first, then 40 to 50 after the 2026-11-29 update); pack and lock rules in one table (`libraryPacks.ts`). `pickEntries` also takes `windows` (each code window carries its own path) so the lock applies per file (review fix 6).
- **F13.3:** `libraryPicker.ts` (live engine only) chooses recipes; `libraryServer.ts` holds the static imports. For `audit` only the code window triggers a recipe.
- **F13.5:** the audit cut order differs from other tasks (outline, then recipes, then the window), because a full window, a full outline, and two recipes are about 100 characters over the 12,000-character prompt cap. `repoMapBuilderFor` remembers up to 16 maps per project state (review fix 8).
- **F13.6:** template CSS styles links, buttons, and form fields only when they have no `class` (found in the real-browser run: a classed white button plus the template's white text made a contrast problem and Autopilot undid it). The gradient is on `header:not([class])` (there is no `.pb-hero` class).
- **F13.7:** the Design upgrade is a normal queue item (`design:<template id>`, origin `measured`, skill `scan.frontend.design-upgrade`, not in the scan skill list) with a stand-in finding built from the item and the current practice copy; `findCrewFinding` makes it. `designPatch.ts` refuses any template patch that changes more than style (review fix 1). `decideKeep` also compares measured sizes for a Design upgrade (review fix 2). Vendor stylesheets are never the target (review fix 3). The queue row says "Design upgrade" instead of "AI fix / Measured". The F14-only files carry the 3B-2 note inside their F14 tag (parenthetical) so the 3B-3 static tests that count F14-only files still hold.
- **F13.8:** 72 mutation rows (4 of them combined, where two redundant layers are removed together) all killed on the final code; 70 browser checks in headless Chromium (live 65, mock 5), all passed.
- Known limits: real AI answer quality with recipes, maps, and templates is Unverified (fakes only); the map's names come from a pattern scan, not a parser; a template cannot fix colours set by classes you wrote.

## F16 — Studio Screen 3 Halloween (Phase 4)
plan_id: `P4-S3` (spec `.kiro/specs/16-studio-screen3-halloween/`). Status: draft for approval; no F16 node is approved for modification.
Contract: Redesign Screen 3 to the Halloween reference (lava oval bar, ground layer, cursor-following skeleton, round icon toolbar), lock the page, add hover help, a bare live Sandbox with Compare, Lasso shape editing with no AI, one merged Project section, and a Settings window. Front end only.
Shared invariants: no new runtime dependency; no new network call; no change to `api/*`, the AI adapter, the crew run loop, or `contracts.ts`; no emoji; every icon is inline SVG; page never scrolls (only pop-ups and the previewed app's own iframe); every lazy part has a loading state and an error boundary.

### F16.1 — Foundations: tokens, icons, hover help, pop-ups, lazy wrapper
- Inputs: design 3.1 to 3.3, 3.14
- Outputs: `screen3.css`, icon set, `IconButton`, `HoverHint` (2 s), `PopupWindow`, `AnchoredMenu`, `LazyPart`
- Invariants: one hint timer, cleared on unmount; pop-ups scroll inside only; every icon button has `aria-label`; contrast checked
- Files: `src/styles/screen3.css`, `src/main.tsx`, `src/components/screen3/{icons,IconButton,HoverHint,PopupWindow,AnchoredMenu,LazyPart}.tsx`, `tests/screen3Foundations.test.tsx`
- Depends on: F3.5
- verify: `npx vitest run tests/screen3Foundations.test.tsx && npm run typecheck`

### F16.2 — Lava bar with Start and Stop
- Inputs: lava asset, `HarnessActions`
- Outputs: top oval bar with `lava-header.gif`; two icon buttons only: Project (opens the merged section) and one Start/Stop toggle with a progress ring
- Invariants: pauses when the tab is hidden; poster only for reduced motion; GIF fallback if video fails
- Files: `src/components/screen3/{LavaBar,StartStopToggle}.tsx`, `public/asset/screen3/lava-header.gif`, `tests/lavaBar.test.tsx`
- Depends on: F16.1, F4.9
- verify: `npx vitest run tests/lavaBar.test.tsx && npm run typecheck`

### F16.3 — Ground layer and cursor-following skeleton
- Inputs: `public/asset/screen3/pumpkin-ground.png`, `public/asset/screen3/Skeleton_Warrior.glb`, shared renderer
- Outputs: click-through ground layer; lazy skeleton (bent-leg pose by bone rotation, no animation file) that follows the cursor with glowing eyes lighting its body
- Invariants: both have `pointer-events: none`; one renderer lease; resources disposed on unmount; failure renders nothing
- Files: `src/components/screen3/{GroundLayer,SkeletonGuard}.tsx`, `src/three/studioSkeleton.ts`, `src/three/scenePrep.ts`, `tests/groundSkeleton.test.tsx`
- Depends on: F16.1, F1.7
- verify: `npx vitest run tests/groundSkeleton.test.tsx && npm run typecheck`

### F16.4 — New shell, toolbar, page lock, label removal
- Inputs: design 2 and 3.7
- Outputs: round icon toolbar (Settings gear, Edit palette, History clock, Save download, AI Chat smiley bot, Log notebook, Journal book, Skeleton Crew skeleton), tab strip, divider handle, body lock class; removed main-screen labels
- Invariants: old saved layouts load; AI panel never unmounts; `Back to Start` and `Reset session` leave the main view
- Files: `src/components/{StudioLayout,StudioToolbar,PanelFrame,StopBar}.tsx`, `src/store/{layoutSlice,layoutStorage}.ts`, `src/styles/screen3.css`, listed tests
- Depends on: F16.1 to F16.3, F3.1 to F3.5
- verify: `npx vitest run tests/studioLayout.test.tsx tests/layoutState.test.ts tests/layoutStorage.test.ts tests/sessionUi.test.tsx tests/harnessUi.test.tsx && npm run typecheck && npm run build`

### F16.5 — Bare live Sandbox stage
- Inputs: `SandboxPanel`, design 3.8
- Outputs: stage with the app only; `sandboxUiStore`; moved controls in pop-ups
- Invariants: preview logic, `previewHandle`, `previewInfoStore`, and `crewHooks` unchanged; edits update the view in the same render
- Files: `src/components/SandboxPanel.tsx`, `src/store/sandboxUiStore.ts`, `src/components/screen3/SandboxMenus.tsx`, `tests/sandboxStage.test.tsx`, listed tests
- Depends on: F16.4, F7.9, F8.8, F14.8
- verify: `npx vitest run tests/sandboxStage.test.tsx tests/preview*.test.ts* tests/crewRun*.test.ts* && npm run typecheck`

### F16.6 — Compare
- Inputs: `practiceContent`, applied history
- Outputs: side-by-side and switch views of earlier and current
- Invariants: second frame exists only while open; scroll sync never loops
- Files: `src/components/screen3/CompareView.tsx`, `tests/compare.test.tsx`
- Depends on: F16.5
- verify: `npx vitest run tests/compare.test.tsx && npm run typecheck`

### F16.7 — Font rule and shape model (no AI)
- Inputs: `styleModel`, lasso path
- Outputs: `fontFamily` validator; presets and free outline as `StyleDeclaration[]`
- Invariants: pure code; hostile strings never reach a declaration; clip-path limited to 3 to 40 points in 0 to 100 percent
- Files: `src/edit/styleModel.ts`, `src/edit/shapeModel.ts`, `tests/fontFamily.test.ts`, `tests/shapeModel.test.ts`
- Depends on: F8.7
- verify: `npx vitest run tests/fontFamily.test.ts tests/shapeModel.test.ts && npm run typecheck`

### F16.8 — Edit dock, small pop-up menus, Lasso pull-out
- Inputs: `EditPads`, `EditOverlay`, F16.7
- Outputs: icon dock; small menus beside each tool; Fonts menu; lifted lasso selection with shape chips
- Invariants: same commit path, History entry, undo and redo, Preview Only fallback; no AI call
- Files: `src/components/screen3/EditDock.tsx`, `src/components/{EditPads,EditPanel,EditOverlay}.tsx`, `tests/editDock.test.tsx`, listed tests
- Depends on: F16.5, F16.7
- verify: `npx vitest run tests/editDock.test.tsx tests/editPad*.test.ts* && npm run typecheck`

### F16.9 — Project model (files, missed files, repository facts)
- Inputs: `RepoSnapshot`, `AnalysisResult`, corrections
- Outputs: `buildProjectView` with files, missed (folder and reason), totals, facts with sources
- Invariants: every inventory entry once; every fact has a real source path; totals equal `RepoCoverage`
- Files: `src/project/projectModel.ts`, `tests/projectModel.test.ts`
- Depends on: F5, F1.1
- verify: `npx vitest run tests/projectModel.test.ts && npm run typecheck`

### F16.10 — Project panel (Inventory + Coverage + Understanding)
- Inputs: F16.9
- Outputs: one lazy panel, opened from the Project icon in the lava bar, with Files, Missed, Understanding views and a file detail pop-up
- Invariants: old three blocks not rendered on Screen 3; understanding flow unchanged; loading, empty, and error states
- Files: `src/components/screen3/ProjectPanel.tsx`, `src/components/StudioLayout.tsx`, `tests/projectPanel.test.tsx`
- Depends on: F16.9, F16.4
- verify: `npx vitest run tests/projectPanel.test.tsx tests/understanding*.test.ts* && npm run typecheck`

### F16.11 — Zip writer and binary download
- Inputs: file texts and pictures in memory
- Outputs: store-method zip with CRC-32; `downloadBytes`
- Invariants: no dependency; budgets respected; object URL released
- Files: `src/export/zipWriter.ts`, `src/export/download.ts`, `tests/zipWriter.test.ts`
- Depends on: F9.7
- verify: `npx vitest run tests/zipWriter.test.ts tests/download*.test.ts && npm run typecheck`

### F16.12 — Settings: Generalized and Studio
- Inputs: session actions, harness, F16.9, F16.11
- Outputs: window with repository name, Save, Save and Stop (confirm, stop, save, zip), Reset Session (save or not, then Screen 1), Back to Start (keeps saved work)
- Invariants: zip states what could not be included; reset clears everything; Back to Start does not delete resumable work
- Files: `src/components/screen3/SettingsWindow.tsx`, `src/hooks/useSessionRestore.ts`, `src/components/StudioLayout.tsx`, `tests/settingsWindow.test.tsx`, listed tests
- Depends on: F16.4, F16.9, F16.11, F10
- verify: `npx vitest run tests/settingsWindow.test.tsx tests/sessionReset.test.ts tests/sessionRestore.test.ts tests/sessionUi.test.tsx && npm run typecheck`

### F16.13 — Settings: Sandbox (device views, Code and Code Files)
- Inputs: `preview.setWidth`, Project model, diffs
- Outputs: Phone, Tablet, Laptop icon buttons; code tree and viewer with dotted branches for uncommitted changes
- Invariants: large files page; changed files show dotted branch; unchanged files show none
- Files: `src/components/screen3/{SettingsWindow,CodeFilesWindow}.tsx`, `tests/deviceViews.test.tsx`, `tests/codeFilesWindow.test.tsx`
- Depends on: F16.5, F16.9, F16.12
- verify: `npx vitest run tests/deviceViews.test.tsx tests/codeFilesWindow.test.tsx && npm run typecheck`

### F16 gate
- verify: `npm test && npm run typecheck && npm run build`
- gate: Phase 2 and Phase 3 suites pass again; no page scroll or horizontal overflow at laptop, narrow, and phone sizes; zero console errors in a browser run; hints appear after 2 to 3 s; ground layer passes clicks; skeleton follows the cursor and its body is lit; lava loops; every R1 to R10 item works end to end on a sample repository
- manual gate (Unverified until run): the visual match to the reference, the glow tuning, the lava look in a wide bar, local fonts permission flow, and the independent review

### F16 as built (Phase 4 Screen 3)
Status: implemented on `feat/phase4-screen3-studio` (tasks V1 to V14). Gate run: `npm test` 221 files / 9,414 tests pass, `tsc --noEmit` clean, `vite build` passes, `npm audit` 0 vulnerabilities, headless Chromium run with 0 console errors.
Deviations from the spec text:
- **F16.1:** the user's four asset files arrived in the V1 commit (they were staged when brought in from `feat/phase4-screen2-loading`).
- **F16.2:** the GIF is used as is (no video). The still frame for hidden tabs and reduced motion is drawn once to a canvas.
- **F16.3:** three.js removes dots from glTF node names (`upperleg.l` becomes `upperlegl`); bone lookup accepts both. Glow and pose are tuned by eye in the browser run.
- **F16.4:** `DEFAULT_LAYOUT` stays `ai` (not `edit`), so existing users and tests keep their layout and the live app is not covered by the edit overlay on first open. "Saved in this browser" moved into Settings.
- **F16.5:** `SandboxPanel` gained a `stage` variant instead of moving its JSX, so Screens 4 and 5 and every preview, crew, and recipe test keep the full panel unchanged. Scripts stay off until the user turns them on in Settings (the existing safety rule).
- **F16.6:** Compare is inside the stage (no separate lazy chunk); the earlier frame exists only while Compare is on.
- **F16.7:** the font and shape tests are one file, `tests/shapeModel.test.ts`.
- **F16.10:** the old `ProjectInfo`, `CoveragePanel` inventory table, and the understanding block are not rendered on Screen 3; `CoveragePanel` (folder loader) and `UnderstandingSection` (labels and corrections) live inside the Project section.
- **F16.11 / F16.12:** the repository zip holds every loaded text file with the session's changes. Pictures are not exported (the 3B-1 rule "picture bytes are never read by exports" is kept); they and every file that was not loaded are listed in `PATCHBAY_NOT_INCLUDED.txt` inside the zip.
- **F16.12:** Back to Start from Settings saves now and keeps the resume record (`backToStartKeep`); the older `backToStart` (Loading screen) is unchanged. "Save, then reset" downloads the zip first, because Reset clears the browser's saved data.
- **F16.12 / F16.13:** both nodes are one commit (they share `SettingsWindow.tsx`).
Known limits (Unverified or not done): text buttons *inside* panel content (AI Chat, Journal, History cards, crew screens) keep their words, styled gold-red; real phones and the local-fonts permission prompt were not tested; the eye-light strength is a visual judgement.

### F16.14 — Screen 3 polish: sharp lava picture, self-healing skeleton, gold lines and text
- Inputs: `public/asset/screen3/lava-header.jpg` (1440 x 180), the skeleton model
- Outputs: the still lava picture in the top oval (the GIF is no longer used); a compact skeleton that rebuilds itself after a lost GPU context, a taken renderer, or a return to the tab; gold borders, outlines, highlights, text and icons (purple only for backgrounds)
- Invariants: no animation in the bar; the skeleton never takes a click and stays below the last toolbar icon; at most 5 rebuilds
- Files: `src/components/screen3/{LavaBar,SkeletonGuard}.tsx`, `src/three/studioSkeleton.ts`, `src/three/scenePrep.ts`, `src/styles/screen3.css`, `tests/lavaBar.test.tsx`, `tests/groundSkeleton.test.tsx`
- Depends on: F16.2, F16.3
- verify: `npx vitest run tests/lavaBar.test.tsx tests/groundSkeleton.test.tsx && npm run typecheck`

### F16.15 — Edit workspace: ribbon tabs, canvas, and the built-in code engine (no AI)
- Inputs: the Sandbox's live page (element table, computed styles, rects), the practice copy, the Edit pad
- Outputs: seven ribbon tabs with the 30 Figma and Paint features (icons only, small pop-ups for sub-options); a canvas board of the current screen where the Sandbox selection is pulled out to move, resize, rotate, style and reshape; drawings, shapes, text, frames and pictures inserted as markup; the screen background (body) changed, replaced or removed; screens picked and searched; export as SVG, PNG or PDF
- Invariants: every change is a fixed-rule rewrite of the practice copy recorded in History (style declarations pass `isSafeDeclaration`; markup is built from validated numbers, colours, fixed words and escaped text); no AI call; the Sandbox rebuilds at once; no clutter sentences on the Edit screen
- Files: `src/components/screen3/{EditWorkspace,workspaceTools}.tsx/ts`, `src/edit/{canvasMath,sourceWrite,exportBoard}.ts`, `src/edit/styleModel.ts`, `src/edit/previewEditDom.ts`, `src/hooks/useEditPad.ts` (`writeFile`), `src/components/screen3/icons.tsx`, `src/components/StudioLayout.tsx`, `tests/editWorkspace.test.tsx`, `tests/styleModel.test.ts`, `tests/recipes.test.ts`
- Depends on: F8, F16.5, F16.7, F16.8
- verify: `npx vitest run tests/editWorkspace.test.tsx tests/styleModel.test.ts tests/recipes.test.ts && npm run typecheck`

### F16.16 — Smooth editing, shapes that keep their border and text, draggable divider, charcoal theme
- Inputs: the Edit workspace, the Sandbox stage, the shape model
- Outputs: canvas drags at one update per animation frame with a single source write on release; a double-buffered stage (each rebuild loads hidden and swaps in when ready, so the preview never flashes); shapes drawn as an app-made SVG fill with an outline that follows the shape (no clip-path), grown and padded so text always fits; a full-length draggable divider that folds either side away at the edges; charcoal backgrounds; readable text added when a background turns dark or light; the ground layer over the Sandbox
- Invariants: shape pictures are decoded and matched against a strict pattern before they are written or read back; drags write once; the ground and skeleton never take a click
- Files: `src/edit/shapeModel.ts`, `src/edit/styleModel.ts`, `src/edit/inlineStyle.ts`, `src/components/SandboxPanel.tsx`, `src/components/screen3/{EditWorkspace,SplitDivider}.tsx`, `src/store/screen3Ui.ts`, `src/components/StudioLayout.tsx`, `src/styles/screen3.css`, `tests/shapeModel.test.ts`, `tests/editDock.test.tsx`, `tests/screen3Polish.test.tsx`
- Depends on: F16.15
- verify: `npx vitest run tests/shapeModel.test.ts tests/editDock.test.tsx tests/screen3Polish.test.tsx && npm run typecheck`

## F17 — Screen 4 Skeleton Crew, loading screens A and B, Screen 5 link (Phase 4)
plan_id: `P4-S4` (spec `.kiro/specs/17-skeleton-crew-screen4/`, revised 2026-12-03 for the final Screen 4 assets). Status: **F17.1 to F17.5 built (PR #19). F17.6 to F17.9 built (PR #20). F17.10 and F17.11 built (PR #21). F17.12 built (PR #22). F17.13 to the F17 gate approved for modification** ("Go W13 to end", 2026-12-03; branch `feat/phase4-screen4-victory`, stacked on PR #22). Earlier: ("Go W12", 2026-12-03; branch `feat/phase4-screen5-fight`, stacked on PR #21). Earlier: ("Go W10 to W11", 2026-12-03, option (a) for Q8). Earlier: ("Go W6 to W9", 2026-12-03; branch `feat/phase4-screen4-3d`, stacked on PR #19). Q8 answered: Stop on one window stops only that window. Exceptions E1 and E2 are approved for F17.10. Every other node waits for its own "Go".
Contract: A full-screen dark Screen 4 on the user's spider-web picture.
- Screen 4 is minimal: the Return ring, a static preview card, the portal, the skeletons, the windows, and the spiders. Every run control lives on Screen 5.
- Four 3D skeletons come out of a violet 3D portal at the bottom-left, under a timed bloom.
- They are placed on four broken wooden window frames (Frontend, Backend, APIs & Data, Security). Only windows with a skeleton run the crew automation. A hovered lit window lifts and shows its own Stop and Complete.
- Burning 3D FBX spiders, loaded once and copied, crawl on each sill in numbers that follow the bug count. A still spider watches from the corner, and on Screen 5 a spider fights the skeletons.
- Two loading screens with the Screen 2 layout and leap track the real loading of the next screen.
- The live Sandbox opens only from a Preview button.

Shared invariants:
- no new runtime or dev dependency, and no new network call (no request for an asset that does not exist);
- no change to `api/*`, the AI adapter, `contracts.ts`, the scan checks, or the session record format;
- the crew loop changes only through E1 (`areas` start option) and E2 (`stop({ keepBookmark })`);
- no emoji: icons and strands are inline SVG, and spiders are the 3D FBX model;
- one shared WebGL renderer lease at a time, at most 30 fps, pixel ratio at most 1.25 (1.0 while bloom is on), paused while the tab is hidden;
- bloom only between 1000 ms and the fourth landing, on the emergence visit only;
- at most 100 draw calls and 200,000 triangles;
- everything is disposed when a screen is left, and pages never scroll.

### F17.1 — Screen flow through a loading state
- Inputs: design 2
- Outputs: `loading` view `{ to, from }`; `viaLoading`, `loadingDone`, `loadingBack`, `savedScreenOf`; `shellActions` go through loading; the session saves the target; restore goes through loading in the app (optional `screenRestored` dep)
- Invariants: the existing pure moves keep their results; a move that is not allowed returns the same object; the session schema is unchanged; the existing shell, session, and refresh tests pass unchanged
- Files: `src/store/shellView.ts`, `src/hooks/useShell.ts`, `src/store/sessionRecord.ts`, `src/hooks/useSessionRestore.ts`, `src/components/StudioLayout.tsx`, `tests/shellLoading.test.ts`
- Depends on: F3.2, F3.5, F10
- verify: `npx vitest run tests/shellLoading.test.ts tests/shellView.test.ts tests/sessionBuild.test.ts tests/sessionRestore.test.ts tests/sessionApply.test.ts tests/sessionPersistence.test.ts tests/refreshMatrix.test.ts tests/screen5Scan.test.ts tests/screens.test.tsx tests/harnessUi.test.tsx && npm run typecheck`

### F17.2 — Loading A and B with real progress
- Inputs: Screen 2 stage, `scenePrep`, `public/asset/screen4/{screen4-bg.webp,window-frame.png}`
- Outputs: pure `streetTimeline` (Screen 2 finish rule pinned by tests); `useStreetStage` shared with Screen 2; `TransitionLoading` with a gradient background, a progress bar that never goes back, a part list, Back, and the leap; the Screen 4 picture parts
- Invariants: Screen 2 keeps its 5 s stand and its markup; progress is full only when every listed part is finished; the other screens are freed before preparing; no loading picture is requested while `loadingBg` is null
- Files: `src/components/screen2/{streetTimeline.ts,useStreetStage.ts,LoadingStreet.tsx}`, `src/components/loading/{TransitionLoading.tsx,loadingProgress.ts}`, `src/components/LoadingScene.tsx`, `src/three/scenePrep.ts`, `src/config/screen4Limits.ts`, `src/styles/screen4.css`, `src/main.tsx`, `src/components/StudioLayout.tsx`
- Depends on: F17.1, F1.7
- verify: `npx vitest run tests/screen2Timeline.test.ts tests/transitionLoading.test.tsx tests/groundSkeleton.test.tsx tests/shellLoading.test.ts && npm run typecheck && npm run build`

### F17.3 — Minimal Screen 4 shell; run controls moved to Screen 5; Loading A from the left
- Inputs: `screen4-bg.webp`, design 2.3, 3, 4.0, 5, and 15.1
- Outputs: background map; the hollow Return button in the painted ring; Escape rules; Screen 4 with no Stop bar, no pop-up buttons, and no global Stop / Complete; the A14 notice only while a request is held; `CrewControls` on the existing Screen 5 page; `task` parts and the lazy Screen 4 code part; Loading A walks in from the left
- Invariants: every exit saves first; every R17 function is reachable on Screen 5 in the same commit; Screen 2 and Loading B still walk in from the right
- Files: `src/components/screen4/{Screen4,ReturnButton}.tsx`, `src/components/screen4/{bgMap,leave,useEscapeToStudio,screen4Ui}.ts`, `src/components/{CrewControls,SkeletonCrewScreen,DomainScreen,StudioLayout}.tsx`, `src/three/scenePrep.ts`, `src/config/screen4Limits.ts`, `src/styles/screen4.css`, `src/components/screen3/icons.tsx`, `src/components/screen2/{warriorScene,useStreetStage}.ts`, `src/components/loading/TransitionLoading.tsx`, listed tests
- Depends on: F17.2, F16.1, F6.11, F14.12
- verify: `npx vitest run tests/screen4Shell.test.tsx tests/scenePrepTasks.test.ts tests/crewUi.test.tsx tests/crewRunUi.test.tsx tests/crewNoticeOnSkeleton.test.tsx tests/crewNarrationWrap.test.tsx tests/harnessUi.test.tsx tests/screens.test.tsx tests/screen5Scan.test.ts tests/screen2Timeline.test.ts tests/transitionLoading.test.tsx && npm run typecheck && npm run build`

### F17.4 — Windows with hover lift and per-window Stop and Complete; counts; Security
- Inputs: `window-frame.png`, merged findings, file labels
- Outputs: `areaBugCounts`, `securityFindingIds`, `findingsInAreas`, `spiderCount`, `windowLine`, `sillOf`; staggered window groups (title, frame button, actions, count); a golden-amber halo and golden inner light when lit; hover and focus lift with Stop and Complete; the "Window data" part
- Invariants: each window counts a finding once; Security = `primary: security` plus auth, login, env, and configuration files; a dim window never navigates and never shows the actions; no movement with reduced motion; actions always shown on touch screens
- Files: `src/engine/areaBugs.ts`, `src/config/{securityMatch,screen4Limits}.ts`, `src/components/screen4/{WindowBlock,Screen4}.tsx`, `src/three/scenePrep.ts`, `src/styles/screen4.css`
- Depends on: F17.3, F6
- verify: `npx vitest run tests/areaBugs.test.ts tests/windowBlock.test.tsx tests/screen4Shell.test.tsx && npm run typecheck && npm run build`

### F17.5 — Static preview card and silk strands
- Outputs: a still card inside the painted gold box (`iframe sandbox=""` with a stricter no-network policy) or a fallback card; four SVG strands; the "Preview card" part
- Invariants: no scripts, timers, layout checks, or network requests in the card; Screen 4 never mounts the live Sandbox and has no Preview button
- Files: `src/preview/previewCard.ts`, `src/components/screen4/{PreviewCard,WebStrands,Screen4}.tsx`, `src/three/scenePrep.ts`, `screen4.css`
- Depends on: F17.3, F17.4, F7
- verify: `npx vitest run tests/previewCard.test.tsx tests/screen4Shell.test.tsx tests/windowBlock.test.tsx && npm run typecheck && npm run build`

### F17.6 — Assignments, saving, skull tray
- Outputs: `crewAssign` store; `patchbay.crew4.v1` with a `repoKey` check; Reset and Settings list it; skull tray with drag, tap, keyboard, and Send back
- Invariants: refusals return the same state; only places are saved
- Files: `src/store/{crewAssign,crewAssignStorage,sessionRecord}.ts`, `src/components/screen4/{SkullTray,Screen4,Announcer}.tsx`
- Depends on: F17.4, F10
- verify: `npx vitest run tests/crewAssign.test.ts tests/crewAssignStorage.test.ts tests/skullTray.test.tsx tests/sessionRecord.test.ts tests/sessionReset.test.ts && npm run typecheck`

### F17.7 — Kits: portal, skeletons, FBX spider, flames, bloom
- Inputs: `portal.glb`, `Skeleton_Warrior.glb`, the two clip rigs, `AggressiveAnimal_Spider.fbx`, `spider_fur.png`
- Outputs:
  - the portal merged from 153 parts to 5 meshes, with materials 0, 2, and 3 at emissive 0.65 and material 4 Arcane Violet (`#7c3aed` / `#a855f7`) at 0.56 with a spiral map;
  - four skeleton copies with shared clips;
  - spider copies sharing one geometry, material, and texture, and a still watcher;
  - one instanced flame mesh;
  - a bloom composer with its shaders compiled during loading;
  - the Loading A and B parts.
- Invariants: each asset is loaded once per visit; one kit set at a time; `dispose` frees each resource once
- Files: `src/three/{portalKit,crewKit,spiderKit,flameField,bloomControl,crewPrep,scenePrep,textures}.ts`, `src/config/screen4Limits.ts`
- Depends on: F17.2, F17.3, F1.7
- verify: `npx vitest run tests/portalKit.test.ts tests/spiderKit.test.ts tests/crewKit.test.ts tests/flameField.test.ts tests/bloomControl.test.ts tests/scenePrepTasks.test.ts && npm run typecheck && npm run build`

### F17.8 — Motion and timing
- Outputs: emergence timeline (1000 ms start, 800 ms gap); bloom timeline; look-around schedule; sill crawl (pure)
- Invariants: seeded and repeatable; no allocation per step; bloom never on for the return visit or with reduced motion
- Files: `src/three/{spiderMotion,skeletonDirector,bloomControl}.ts`
- Depends on: F17.7
- verify: `npx vitest run tests/emergeTimeline.test.ts tests/lookAround.test.ts tests/spiderMotion.test.ts && npm run typecheck`

### F17.9 — Screen 4 3D scene
- Outputs: the portal at the bottom-left; direct render with timed bloom; emergence; look-around; drag in 3D; sills; burning sill spiders; still watcher; DOM hit targets
- Invariants: one lease; at most 30 fps; pixel ratio at most 1.25 (1 while bloom is on); paused while hidden; a lost context falls back to the tray; at most 100 draw calls and 200k triangles; Stop and Complete stay above the 3D layer; every resource freed on unmount
- Files: `src/three/{crewScene,crewSceneLayout,crewLights}.ts`, `src/components/screen4/{SkeletonHits,Screen4,screen4Ui,crewSceneEffect}.ts(x)`, `src/components/loading/TransitionLoading.tsx`, `src/styles/screen4.css`
- Depends on: F17.6, F17.7, F17.8, F1.7
- verify: `npx vitest run tests/crewSceneLayout.test.ts tests/screen4Scene.test.ts tests/crewSceneEffect.test.ts tests/emergeTimeline.test.ts && npm run typecheck && npm run build`

### F17.10 — Automation only on lit blocks (E1 and E2, approved)
- Outputs: `StartOptions.areas`; `stop({ keepBookmark })`; `useAreaCrew`; per-window Stop and Complete on Screen 4 (`stopWindow`, `completeWindow`)
- Invariants: only the listed areas are queued; plain `stop()` is unchanged; loop steps, gates, approval, quota pause, try cap, Undo run, and the AI adapter are unchanged; every crew test passes
- Files: `src/hooks/{useCrewRun,useHarness,useAreaCrew}.ts`, `src/App.tsx`, `src/components/screen4/{WindowBlock,Screen4}.tsx`, `src/store/{areaCrew,crewRunState}.ts`, `src/engine/areaBugs.ts`, `src/styles/screen4.css`
- As built: Q8 option (a), with no E3. A stopped window's items are skipped per item (`areasNow`), and its waiting item is rejected. Runs started from Screen 4 have no code consent. A finished window does not restart until a skeleton is placed again.
- Depends on: F17.6, F17.3, F14
- verify: `npx vitest run tests/crewAreas.test.ts tests/crewStopSave.test.ts tests/areaCrew.test.ts tests/crew tests/runResume.test.ts tests/harnessUi.test.tsx && npm run typecheck`

### F17.11 — Screen 5 shell with every run control
- Outputs: a full-screen Screen 5 on the Screen 3 gradient; a top row (Return, Back through Loading A, title, Preview, Stop / Complete menu); the arena; a side panel that scrolls inside itself, with every R10.2 control; the approval pop-up; the Preview pop-up (mounted only on click); the lazy code part
- Invariants: the Sandbox is unmounted when Preview closes; the stop items are disabled when no run is active; the page never scrolls (the side panel scrolls inside itself); Escape on a pop-up or the menu never leaves the screen; no Stop bar on any screen
- As built: the side panel holds `LiveScreen5`; the approval card is in a pop-up; Complete is the per-window Complete (the other windows keep working); a start from the Run panel works on the lit windows; the pop-ups use the screen's own `.s3-layer`
- Files: `src/components/screen5/{Screen5,StopMenu,PreviewPopup,ApprovalPopup}.tsx`, `src/components/{DomainScreen,StudioLayout}.tsx`, `src/components/screen3/icons.tsx` (`stopMenu`), `src/three/scenePrep.ts` (`s5-code`), `screen4.css`
- Depends on: F17.1, F17.3
- verify: `npx vitest run tests/screen5Shell.test.tsx tests/screen5Scan.test.ts tests/screens.test.tsx tests/crewUi.test.tsx && npm run typecheck`

### F17.12 — Screen 5 fight and victory
- Outputs: `fightPhase` and `keptIn`; the fight director with FBX clips (`attack1`, `attack2`, `dodge`, `hit`, `die`) and skeleton clips (`Throw`, `Interact`, `Hit_A`, `Hit_B`, `Idle_B`); the arena scene; crewPrep's Screen 5 kit slot and Loading B's fight-kit parts; the victory, then the window complete and Loading A back to Screen 4
- Invariants: the director has no three.js import and the same seed gives the same moves; one `s5-canvas` lease, at most 30 fps, pixel ratio at most 1.25, nothing drawn while the Preview is open or the tab is hidden; under 100 draw calls and 200k triangles with four skeletons and eight tiny spiders; dispose frees the kit, the lease, and every listener and clears `data-fight` and `data-victory`; three.js reaches Screen 5 only through dynamic import; `?fightDemo` is development-only; reduced motion has no attacks and ends the victory at once; a Stop is never a win; the victory completes the window and goes back exactly once, with or without 3D
- As built: a separate `fightScene.ts` instead of a `fight` mode in `crewScene.ts`; `seeded.ts` split out of `flameField.ts`; `crewSceneEffect.ts` generic per slot. The `view.victory` hand-off to Screen 4 (`backToSkeleton([area])`) is left to F17.13, which owns its reader `consumeVictory`.
- Files: `src/three/{fightDirector,fightScene,seeded,crewPrep,scenePrep,textures,flameField,skeletonDirector,spiderMotion}.ts`, `src/components/screen4/crewSceneEffect.ts`, `src/components/screen5/{Screen5.tsx,victoryFlow.ts}`, `src/styles/screen4.css`
- Depends on: F17.9, F17.10, F17.11
- verify: `npx vitest run tests/fightDirector.test.ts tests/screen5Fight.test.tsx && npm run typecheck && npm run build`

### F17.13 — Victory on Screen 4
- Outputs: for one window, the skeletons step out onto the sill, stand with natural poses, and jump down; that sill's spiders play `die`, their flames go out, and they are removed; the window shows Complete and "N left"; the Screen 5 -> Loading A -> Screen 4 `victory` signal (`backToSkeleton(view, [area])`, `consumeVictory`)
- Invariants: the victory plays once per Complete or arrival, never on a refresh (the session record saves `{ screen: 'skeleton' }` only); each skeleton is sent back exactly once, and only if it is still on that window; without 3D or with reduced motion they are sent back at once; other sills' spiders never move; the draw-call and triangle budgets hold during a victory
- As built: controller `src/components/screen4/victory4.ts`; each skeleton lands on its own bottom slot; `crewAssign.ts` unchanged
- Files: `src/three/{skeletonDirector,crewScene}.ts`, `src/components/screen4/{Screen4,WindowBlock,victory4,crewSceneEffect}.ts(x)`, `src/store/shellView.ts`, `src/hooks/useShell.ts`, `src/components/screen5/Screen5.tsx`, `src/config/screen4Limits.ts`, `src/styles/screen4.css`
- Depends on: F17.9, F17.10, F17.12
- verify: `npx vitest run tests/victory4.test.tsx tests/skeletonDirector.test.ts tests/shellView.test.ts tests/emergeTimeline.test.ts && npm run typecheck && npm run build`

### F17.14 — Narrow screens, reduced motion, accessibility, budgets
- Outputs: `SCREEN4_SAFE` and the capped `bgMap`; the 44 px Return tap; the dev-only `budgetCheck`; every asset path in `SCREEN4_ASSETS`; Screen 5's phone pills
- Invariants: the safe box (every painted frame, every window and label, the ground band) is on screen from 320 x 640 to 3440 x 1440 and nothing scrolls; plain cover on screens shaped like the picture; every transition stops under reduced motion; labels keep 4.5:1
- Files: `src/styles/screen4.css`, `src/components/screen4/{bgMap.ts}`, `src/config/screen4Limits.ts`, `src/three/{budgetCheck,crewScene,fightScene,crewPrep}.ts`
- Depends on: F17.13
- verify: `npx vitest run tests/screen4A11y.test.tsx tests/screen4Limits.test.ts tests/screen4Shell.test.tsx && npm run typecheck && npm run build`

### F17 gate
- verify: `npm test && npm run typecheck && npm run build`, a main chunk growth of 15 KB gzip or less, and the manual checklist in `tasks.md` W15 (Unverified until the user runs it).
- Result (2026-12-03): 255 files and 9,865 tests passed; typecheck and build exit 0; main chunk 219.13 KB gzip against 275.31 KB on `main`. The manual checklist is Unverified.

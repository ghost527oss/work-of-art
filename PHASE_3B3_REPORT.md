# Phase 3B-3 report: Autonomous Crew Run v2

**Status:** all fourteen tasks (A1 to A14) of spec 14 are built, tested, reviewed, and committed on branch `feat/3b-3-autonomous-run`. The spec is on `spec/14-autonomous-crew-run`.

`Current Active Phase` is **Phase 3 (Sub-phase 3B-3)**, as you authorised. **3B-2 (Knowledge Library, Repo Map, templates) is not started.** Moving on is your decision.

All numbers are real command output from this workspace. **Unverified** means it was not run here, with the reason.

## 1. In simple words

- **One button runs the whole crew.** "Start crew run" on the Skeleton Crew screen measures the preview by itself (375, 768, 1024 px), then works through one fixed list: free code fixes first, then free visual fixes, then AI fixes last.
- **Deep Audit (optional).** The AI reads short, redacted pieces of up to 12 key files and reports *possible* logic bugs. Each report must quote the exact line. PatchBay checks that quote twice and throws away anything that does not match. What is left is labelled **Possible (AI)**. These are never applied by Autopilot, and they are never saved.
- **AI fixes for visual problems too.** If no free recipe exists, the AI may propose a one-file fix. PatchBay re-measures at three widths and undoes it if anything got worse.
- **Review or Autopilot.** Review (the default) waits for your Approve or Apply on every change. Autopilot is one switch per run: PatchBay applies a change to the practice copy itself, re-scans and re-measures it, and **undoes it by itself** if it did not help. After 20 changes it returns to Review and the run continues.
- **Undo this run.** One click reverts every change of the run, newest first, or changes nothing if any step would not match.
- **Waiting.** When every free AI provider is busy the run shows a countdown and carries on by itself. A used-up daily limit stops it safely ("paused") with **Continue** and **Undo this run**.
- **Resume run.** After a refresh a tiny bookmark (ids and numbers only) offers **Resume run**, in Review mode, with the same run id.
- **The AI still cannot approve, reject, undo, reset, or switch Autopilot.** Only PatchBay's own code applies a change, and only after its own checks.

## 2. Evidence

| Check | Result |
|---|---|
| `npx vitest run` | **182 files, 3,608 tests, all passed** (before 3B-3: 149 files, 2,491 tests; +33 files, +1,117 tests) |
| `npm run typecheck` | exit 0 |
| `npm run build` | main file `index-BVqCiI9H.js` **894.35 kB, 281.47 kB gzip** (before 3B-3: 786.74 / 246.50). `acorn` unchanged at 118.20 kB, 35.46 kB gzip, loaded only when a scan needs it. The live engine is not in the browser bundle (a static test checks this). |
| `npm audit` | 0 vulnerabilities |
| Runtime dependencies | `acorn`, `react`, `react-dom`, `zod`. **No new dependency.** |
| Code changed | 69 non-test files (+6,387, -130 lines) and 66 test files (+14,224, -49 lines) in 31 commits |
| New storage key | exactly one: `patchbay.run.v1` (the bookmark), proved by a static test |
| Real browser run (headless Chromium, real `api/assistant` and `api/repo` handlers, scripted fake providers and fake GitHub) | **101 of 101 checks passed, 1 Unverified.** Run several times; the last run is on the final code, after the review fixes. Zero unexpected console errors. |
| Mutation checks (a deliberate bug is planted; a test must fail) | **71 of 71 killed** on the final pass over the final code (60 designed, 2 extra, 9 for the review fixes). 16 of them are "combined" rows where two redundant safety layers were removed together; each is marked in `/projects/sandbox/p3b1-tools/mutation3b3-final.txt`. |
| Independent review (`semantic_reviewer`) | no way found for the AI to approve, apply, or change the mode; no AI text in storage. **9 findings (4 medium, 5 low), all fixed** with regression tests. |

### Exit gate (requirements section 6), item by item
| # | Item | Result |
|---|---|---|
| 1 | Earlier Phase 2, 3A, 3B-1 tests still pass | pass (part of the 3,608) |
| 2 | Queue order, caps, skip reasons | pass (tests, browser scenario 2) |
| 3 | Deep Audit guard, labels, no leaks | pass (tests; browser scenario 3 and 11) |
| 4 | Review changes nothing without Approve or Apply | pass (tests; browser 2) |
| 5 | Autopilot keep and undo, worse width undone, cap to Review, AI-found never auto-applied | pass; the 20-change cap in a browser is **Unverified** (the fixture makes about 7 changes), covered by tests |
| 6 | Undo this run, refusal after a later change, works after refresh | pass (tests; browser 9 and 10) |
| 7 | Wait and resume, clock jump, Stop during a wait | pass (tests; browser 7, countdown 6 to 1) |
| 8 | Daily limit gives `paused_quota`, run always ends | pass (tests with random outcomes; browser 8) |
| 9 | Fourth AI try never happens | pass (counted in the provider log) |
| 10 | 429 answer carries only two numbers | pass |
| 11 | Bookmark: valid offers Resume, bad is refused and removed, no file text, Reset removes it | pass (tests; browser 10, 11) |
| 12 | Auto-measure at Start; project without previewable HTML still runs | pass (tests; browser 2) |
| 13 | 120 entries of 4,000 characters save, restore, replay | pass (see section 4 for the extreme case) |
| 14 | Privacy and static tests | pass |
| 15 | Real-browser run | pass, see above |
| 16 | Mutation checks and independent review | pass, see above |

## 3. What the real-browser run found
The unit tests were all green, and the browser run still found **five real bugs**. Each is fixed with a regression test.
1. The AI sends were refused in the real app: `send` returned `null` on success and the code turned that into "The AI is not available." No Deep Audit window and no AI fix would ever have been sent.
2. The first-live-request notice only existed in the AI panel, which is not on the Skeleton screen, so a held request waited for a button nobody could see.
3. After any patch, the Sandbox keeps a one-width check, so a visual AI item was skipped.
4. Autopilot re-measured before the panel had rendered the patched page, so good visual patches were undone as "could not be re-checked in time".
5. A long path in a narration line made the Skeleton column scroll sideways at 375 px.

## 4. Deviations from the spec and choices you can reverse
- **Resume run does not reuse the saved consent.** The spec said the bookmark carries the code-lines consent. The review pointed out that this lets code lines go to the AI after a refresh without a fresh tick, so Resume now uses the Run panel's own tick, which is off after a refresh. The bookmark flag is only a hint. Requirements R17 were changed.
- **Bookmark cap 16 KiB, not 4 KiB.** Sixty finding ids can need about 5 KiB, so a full queue would never have been saved.
- **Deep Audit and AI fixes need the code-lines tick**, and Deep Audit has its own tick (off by default). Without them nothing is sent. Typed or AI `start crew` starts a Review run with neither tick on.
- **Autopilot never applies AI-found bugs.** PatchBay cannot prove those reports were real.
- **If "Run scripts" is on, Start switches the Sandbox to Look only** so it can measure. It never turns scripts on.
- **Free fixes keep their 2,000-character cap.** Only AI patches and your own edits get 4,000.
- **120 × 4,000 characters fits only for realistic diffs.** A record where nearly every character needs escaping in JSON would be about 960 KB and is over the 768 KiB cap. It is skipped with a Log note, and the earlier saved record stays.
- **The queue run is a normal crew `Run` flagged as queue-driven**, so the old gates (Stop bar, Edit-closed, one proposal at a time) keep working. The Edit panel is closed while a queue run is active.
- **Two start buttons** are on the Skeleton screen (the older one starts the same run).
- **A rate limit never counts as one of the 3 tries.** A bad or refused answer counts one.
- **Quota during the audit** does not stop the run: the free stages run, and it pauses at the first AI item.
- **Continue after a pause** resets the wait budget (otherwise a run at 900 s would pause again at once).

## 5. Provider rate-limit formats (checked 2026-11-27, written into `providers.ts`)
These come from the providers' own documentation unless marked as a public report. They are still **Unverified** against a real 429 until a real run.
- **Gemini:** a 429 body has `error.details[]` with a `RetryInfo` entry (`retryDelay`, a string like `"12s"`) and a `QuotaFailure` entry whose `quotaId` names PerMinute or PerDay limits. ([rate limits](https://aistudio.google.com/docs/rate-limits), [troubleshooting](https://aistudio.google.com/docs/troubleshooting))
- **Groq:** `retry-after` in seconds on a 429; `x-ratelimit-reset-requests` refers to the per-day request limit and `x-ratelimit-reset-tokens` to the per-minute token limit. ([Groq rate limits](https://console.groq.com/docs/rate-limits))
- **OpenRouter:** `X-RateLimit-Reset` in epoch milliseconds, `Retry-After` when upstream gave a hint, and free `:free` models have per-minute and per-day limits. ([OpenRouter limits](https://openrouter.ai/docs/api_reference/limits))

## 6. Known limits
- The Deep Audit sees windows (at most 100 lines and 6 KiB) of at most 12 files, not whole files.
- The AI's explanation of a bug can be wrong. The guard proves only that the quoted line exists.
- The re-scan compares counts per check, not exact lines. A fix that swaps one problem for a different problem of the same check is not seen.
- Autopilot trusts PatchBay's checks, not the meaning of a change. **Undo this run** is the safety net.
- A full run (up to 12 audit plus 35 fix requests) will often hit a free daily quota on one provider. Three providers and the clean pause are the answer.
- Resume repeats the auto-measure, loses AI-found bugs (run Deep Audit again), and always starts in Review.
- At 375 px the Skeleton screen keeps two columns, so the right column is narrow (no sideways scroll). Phase 4 is the place to improve it.
- After a refresh PatchBay restores the screen you were on; the Resume offer appears there.
- Known wording gap: approving an AI-found change in Review still logs the single-Approve line "still found" from the older Approve code. The run's own line is correct.
- Not changed from the review: a queue-owned send can still replace a user's held AI Chat request (outside the review's scope).

## 7. Unverified
- Real provider 429 headers and bodies, and real daily quotas (fakes only).
- The real quality of the AI's audit answers.
- The 20-change Autopilot cap in a real browser (the fixture yields about 7 changes; unit and end-to-end tests cover it).
- Sleeping background tabs on real devices, phones and touch, and browsers other than Chromium.
- A real Vercel deployment.

## 8. Decisions for you
1. **Pull requests.** #7 (3B-1) is still open. The 3B-3 branch is built on top of 3B-1, so the 3B-3 pull request also shows the 3B-1 changes until #7 is merged. Either merge order works: merge #7 first for a small second review, or merge the 3B-3 pull request alone and #7 becomes empty.
2. **Resume consent.** Is "tick again after a refresh" what you want, or should the saved tick be reused?
3. **Next:** advance to 3B-2 (Knowledge Library, Repo Map, templates) or go to Phase 4 first. I will not start either without your word.

## 9. Where things are
- Spec: `.kiro/specs/14-autonomous-crew-run/` (`requirements.md`, `design.md`, `tasks.md`), PLAN nodes F14.1 to F14.13 and the "F14 as built" notes in `traceability/PLAN.md`.
- Throw-away tools (outside the repo): `/projects/sandbox/p3b1-tools/` (`server3b3.ts`, `run3b3.mjs`, `mutate3b3.mjs`, run logs `full-run3.txt`, `mutation3b3-final.txt`, screenshots in `shots3b3/`). Review file: `/projects/sandbox/semantic-review/2026-11-28-182728-pr-local-feat-3b-3-autonomous-run.md`.

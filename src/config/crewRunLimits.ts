// @node: F14.1
// Every 3B-3 autonomous crew run limit in one place. All values are provisional placeholders.
// Plain numbers only: this file is safe to import from browser code.
export const CREW_RUN_LIMITS = {
  provisional: true,
  /** Items in one run queue. */
  maxItems: 60,
  /** Items that go to the AI stage. */
  maxAiItems: 15,
  /** AI fix requests in one run. */
  maxAiRequests: 35,
  /** Autopilot changes kept before the run switches to Review. */
  maxAutoApplied: 20,
  /** Wait rules for a rate-limited (429) AI request. */
  minWaitSeconds: 5,
  longWaitSeconds: 300,
  maxWaitsPerItem: 3,
  maxWaitSecondsPerRun: 900,
  defaultWaitSeconds: 60,
  /** Time allowed for the re-scan and re-measure after an Autopilot change. */
  recheckTimeoutMs: 12000,
  /** Time allowed for the automatic three-width measure at Start. */
  measureTimeoutMs: 15000,
  /** Pause between items so the page stays responsive. */
  stepGapMs: 20,
  /** The countdown text refreshes this often. */
  countdownTickMs: 1000,
  /** The run bookmark (patchbay.run.v1) is at most this many bytes. */
  bookmarkBytes: 16384,
} as const;

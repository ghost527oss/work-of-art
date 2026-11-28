// @node: F14.1
// Every 3B-3 Deep Audit limit in one place. All values are provisional placeholders.
// Plain numbers only: this file is safe to import from browser code.
export const AUDIT_LIMITS = {
  provisional: true,
  /** Audit requests (one window each) in one run. */
  maxChunks: 12,
  /** Windows taken from one area (frontend, backend, security, api_data). */
  perArea: 3,
  /** One window: at most this many lines and bytes. */
  maxWindowLines: 100,
  maxWindowBytes: 6144,
  /** Findings accepted from one window. */
  maxFindingsPerChunk: 6,
  /** AI-found bugs kept in memory for one run. */
  maxAiBugs: 40,
  /** The quote the AI must copy from the numbered line, in characters after trimming. */
  quoteMin: 8,
  quoteMax: 200,
  /** Plain-text display limits for the AI title and explanation (never saved or logged). */
  titleMax: 120,
  explanationMax: 400,
} as const;

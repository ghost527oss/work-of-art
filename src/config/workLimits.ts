// @node: F4.2
// @node: F14.1 (history 120, diffs 4000, saved-data cap 768 KiB)
// Every 2B limit in one place. All values are provisional placeholders.

export const WORK_LIMITS = {
  provisional: true,
  tickMs: 1200,
  maxSteps: 8,
  maxPracticeFiles: 2,
  maxPracticeFileBytes: 20 * 1024,
  maxHistoryEntries: 120,
  maxChatReplies: 20,
  maxSavedLogEntries: 200,
  maxSavedBytes: 768 * 1024,
  maxDiffChars: 4000,
} as const;

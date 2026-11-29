// @node: F14.12
// The small "Run <short id>" label on a History entry that a crew run made. Props only. The full id stays in the title attribute.
const RUN_ID = /^[a-z0-9-]{1,40}$/;

/** The id itself when it is short, else its last 6 characters. */
export function shortRunId(id: string): string {
  return id.length <= 8 ? id : id.slice(-6);
}

export function RunLabel({ runId }: { runId: string | undefined }) {
  if (runId === undefined || !RUN_ID.test(runId)) return null;
  return <span className="run-label" title={runId}>{`Run ${shortRunId(runId)}`}</span>;
}

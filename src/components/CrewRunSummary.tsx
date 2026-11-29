// @node: F14.12
// The final summary of a crew run (3B-3, R13.3). Props only. Only fixed phrases, file paths, and numbers are shown here:
// the summary lines come from `summaryLines`, the queue notes and guided reasons are fixed phrases from the engine, and
// the audited files are paths. AI text (titles, notes, quotes) is never rendered here; it appears only in the finding detail, labelled.
import type { CrewOrigin } from '../engine/crewQueue';
import { summaryLines, type CrewRunState } from '../store/crewRunState';

/** Guided rows shown at most; the rest is a count. */
const GUIDED_SHOWN = 60;

export const ORIGIN_LABEL: Record<CrewOrigin, string> = { scan: 'Found by the scan', measured: 'Measured in the preview', ai: 'Possible (AI)' };

export function CrewRunSummary({ crew }: { crew: CrewRunState }) {
  const summary = crew.summary;
  if (summary === null) return null;
  const lines = summaryLines(summary);
  const guided = crew.guided.slice(0, GUIDED_SHOWN);
  const files = crew.audit?.files ?? [];
  return (
    <section className="run-summary" aria-labelledby="run-summary-heading">
      <h3 id="run-summary-heading">Run summary</h3>
      <ul className="run-lines">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
      {crew.measure.note !== '' && <p>{crew.measure.note}</p>}
      {crew.queueNotes.length > 0 && (
        <>
          <h4>About the queue</h4>
          <ul className="run-lines">{crew.queueNotes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </>
      )}
      {crew.leftOut.total > 0 && (
        <p>{`Left out by a limit: ${crew.leftOut.total} (AI items over the AI limit: ${crew.leftOut.aiCap}, items over the queue limit: ${crew.leftOut.itemCap}).`}</p>
      )}
      {guided.length > 0 && (
        <>
          <h4>Guided: not worked on</h4>
          <ul className="run-lines">
            {guided.map((g) => (
              <li key={g.id}>
                <code>{g.path}</code>{`, line ${g.line}. ${ORIGIN_LABEL[g.origin]}. ${g.reason}`}
              </li>
            ))}
          </ul>
          {crew.guided.length > guided.length && <p className="note">{`And ${crew.guided.length - guided.length} more are not listed.`}</p>}
        </>
      )}
      {files.length > 0 && (
        <>
          <h4>Deep Audit: files read</h4>
          <ul className="run-lines">{files.map((f, i) => <li key={`${f}-${i}`}><code>{f}</code></li>)}</ul>
        </>
      )}
    </section>
  );
}

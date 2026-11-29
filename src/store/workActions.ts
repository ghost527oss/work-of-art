// @node: F13.7 (findCrewFinding builds the Design upgrade item's stand-in finding)
// @node: F4.5
// @node: F6.7 (crew runs: start crew, crew steps, re-check after changes)
// @node: F8.5 (applyUserEdit)
// @node: F11.9 (approve: hash round trip and re-check line for AI proposals)
// @node: F14.5 (a queue-driven crew run is never advanced by a tick or a step)
// @node: F14.6 (runId stamping, run-aware edit merge, undoRun: all-or-nothing run-level undo)
// @node: F14.7 (autoApproveProposal and undoEntryForRun: the app's own Autopilot apply and undo, never reachable from a command or an AI answer)
// @node: F14.8 (crewProposalFor, findCrewFinding, proposeQueueFix: the queue run builds its waiting proposal with the same code a crew step uses)
// Whole-state work actions: pure transitions from workSlice plus Log entries and chat replies,
// as one atomic update. Imports withLog from useStudioStore, as aiActions.ts does.
// useStudioStore imports only `idleWork` from workSlice, so there is no import cycle.
// Privacy: Log entries and chat replies hold paths and fixed phrases only. Never instruction
// text, file content, secrets, or diff bodies.
import { ACTIONS, HELP_LINES, PANEL_WORDS, type ActionName, type CommandArg } from '../engine/commands';
import { buildCrewScript, narrate } from '../engine/crewScript';
import { designFinding, templateIdOfDesignItem } from '../engine/designTarget';
import { buildFixProposal } from '../engine/scanFix';
import type { Finding } from '../engine/scanFindingTypes';
import { rescanPaths, scanFile } from '../engine/scanProject';
import { crewStartState, mergedFindings } from '../engine/scanView';
import { scanSkillById } from '../skillbook';
import { refreshScan } from './scanActions';
import { buildLineDiff } from '../edit/textDiff';
import { REASONS as EDIT_REASONS } from '../edit/elementMap';
import { containsSecret } from '../engine/redact';
import { WORK_LIMITS } from '../config/workLimits';
import { hashText, applyUnifiedDiff, reverseUnifiedDiff } from '../engine/diffApply';
import { PRACTICE_COMMENT, buildPracticeDiff, buildPracticeScript, practiceContent } from '../engine/practiceScript';
import { commentLineFor } from '../engine/unifiedDiff';
import type { PanelId } from './layoutSlice';
import { type StudioState, withLog, MAX_LOG_ENTRIES } from './useStudioStore';
import { planRunUndo } from './runUndo';
import { repoKeyOf, type WorkRecord } from './workStorage';
import {
  addChat, closeEditKey, createProposal, decideProposal, decisionRefusal, idleWork, isActive, isQueueDriven, MSG, runIdOf, workProblems, pauseRefusal, pauseRun, redoChange, redoRefusal,
  resumeRefusal, resumeRun, runOneStep, setSelfEditingPause, startRefusal, startRun, stepRefusal,
  stopRefusal, stopRun, undoChange, undoRefusal, amendLastEntry, appendEntry, dropLastEntry, type HistoryEntry, type ProposalBuilder, type Run, type WorkState,
} from './workSlice';

export type Mode = 'automation' | 'self_editing';

export interface WorkCtx {
  now: number;
  mode: Mode;
  newId(): string;
}

export type WorkEffect = { type: 'cancel_ai' } | { type: 'clear_slot' } | { type: 'open_panel'; panel: PanelId };

export interface WorkResult {
  state: StudioState;
  effects: WorkEffect[];
}

export interface CommandInput {
  name: ActionName;
  arg?: CommandArg;
}

type LogEntry = { action: string; status: StudioState['log'][number]['status']; message: string; affectedPaths?: string[] };

function logAll(state: StudioState, now: number, entries: LogEntry[]): StudioState {
  let s = state;
  for (const e of entries) s = { ...s, ...withLog(s, now, e) };
  return s;
}

function withWork(state: StudioState, work: WorkState): StudioState {
  return work === state.work ? state : { ...state, work };
}

/** Adds one chat reply (used for refused text too). */
export function addChatReply(state: StudioState, command: string, reply: string, ok: boolean): StudioState {
  return withWork(state, addChat(state.work, command, reply, ok));
}

function refuse(state: StudioState, command: string, reply: string): WorkResult {
  return { state: addChatReply(state, command, reply, false), effects: [] };
}

function accept(state: StudioState, command: string, reply: string, effects: WorkEffect[] = []): WorkResult {
  return { state: addChatReply(state, command, reply, true), effects };
}

function stepLines(state: StudioState, run: Run): LogEntry[] {
  const step = run.steps[run.position - 1];
  if (!step) return [];
  const paths = step.path ? [step.path] : [];
  const lines: LogEntry[] = [
    { action: 'run_step', status: 'info', message: `Step ${run.position} of ${run.steps.length}: ${step.title}`, affectedPaths: paths },
  ];
  if (step.skill) lines.push({ action: 'skill_used', status: 'info', message: `Skill used: ${step.skill}` });
  const snap = state.snapshot;
  if (step.kind === 'info' && snap) {
    const c = snap.coverage;
    lines.push(
      step.title === 'Check coverage'
        ? { action: 'run_info', status: 'info', message: `Coverage: ${c.skippedFiles} skipped, ${c.truncatedFiles} truncated, ${c.failedFiles} failed, source analysis ${c.sourceAnalysisComplete ? 'complete' : 'not complete'}.` }
        : { action: 'run_info', status: 'info', message: `Repository: ${c.indexedPaths} paths indexed, ${c.loadedSourceFiles} files loaded.` },
    );
  }
  return lines;
}

function verifyLine(state: StudioState, path: string): LogEntry {
  const snap = state.snapshot;
  const text = snap ? practiceContent(snap, state.work.applied, path) : undefined;
  const practiceLine = commentLineFor(path, PRACTICE_COMMENT);
  // Only a change applied during THIS run counts: look back through the Log to the latest run start.
  let appliedThisRun = false;
  for (let i = state.log.length - 1; i >= 0; i--) {
    const e = state.log[i]!;
    if (e.action === 'run_started') break;
    if (e.action === 'change_applied' && e.affectedPaths.includes(path)) {
      appliedThisRun = true;
      break;
    }
  }
  if (appliedThisRun && text !== undefined && text.split('\n')[0]?.replace(/\r$/, '') === practiceLine) {
    return { action: 'run_verify', status: 'verified', message: `Verified: the practice copy of ${path} contains the practice line.`, affectedPaths: [path] };
  }
  return { action: 'run_verify', status: 'info', message: `Nothing to verify for ${path}: no change was applied in this run.`, affectedPaths: [path] };
}

const CREW_NARRATION = /^crew_(?:frontend|backend|security|api_data)$/;

/** Counts since the latest run start: findings narrated, fixes approved, fixes rejected. */
function crewSummary(state: StudioState): string {
  let narrated = 0, approved = 0, rejected = 0;
  for (let i = state.log.length - 1; i >= 0; i--) {
    const e = state.log[i]!;
    if (e.action === 'run_started') break;
    if (CREW_NARRATION.test(e.action) && e.affectedPaths.length === 1) narrated++;
    else if (e.action === 'proposal_approved') approved++;
    else if (e.action === 'proposal_rejected') rejected++;
  }
  return `${narrated} findings narrated, ${approved} fixes approved, ${rejected} rejected.`;
}

function scanInputsOf(state: StudioState) {
  const snap = state.snapshot;
  const analysis = state.understanding.result;
  if (!snap || !analysis) return undefined;
  return { snapshot: snap, analysis, corrections: state.understanding.corrections, effective: (p: string) => practiceContent(snap, state.work.applied, p) };
}

/** Re-checks the given paths in the same update, so findings and work never disagree. */
function refreshFindings(state: StudioState, paths: string[]): StudioState {
  const inputs = scanInputsOf(state);
  if (!inputs || state.scan.status !== 'done' || !state.scan.result) return state;
  return refreshScan(state, rescanPaths(state.scan.result, paths, inputs));
}

/**
 * The free fix for one finding against the CURRENT practice copy, as a crew proposal, or null when no safe fix can be built.
 * Used by a crew step and by the queue run (same checks, same result). `content` overrides the practice copy of the file (tests).
 */
export function crewProposalFor(state: StudioState, finding: Finding, content?: string): { diff: string; title: string; findingId: string; source: 'crew' } | null {
  const inputs = scanInputsOf(state);
  if (!inputs) return null;
  const text = content ?? inputs.effective(finding.path);
  if (text === undefined) return null;
  const r = buildFixProposal(finding, text, (p, t) => scanFile(inputs, p, t));
  return r.ok ? { diff: r.diff, title: r.title, findingId: finding.id, source: 'crew' } : null;
}

/** The live finding for a frozen queue item: same id, else the same skill, path, and line (ids can shift after a fix). */
export function findCrewFinding(state: StudioState, item: { id: string; skillId: string; path: string; line: number }): Finding | undefined {
  // 3B-2: the Design upgrade item is not found by a scan; its stand-in finding is built from the item and the CURRENT practice copy.
  const templateId = templateIdOfDesignItem(item.id);
  if (templateId !== null) return state.snapshot ? designFinding(templateId, item.path, practiceContent(state.snapshot, state.work.applied, item.path)) : undefined;
  const findings = mergedFindings(state);
  return findings.find((f) => f.id === item.id) ?? findings.find((f) => f.skillId === item.skillId && f.path === item.path && f.firstLine === item.line);
}

export type QueueProposalResult =
  | { ok: true; state: StudioState; proposalId: string; path: string }
  | { ok: false; code: 'no_finding' | 'no_fix' | 'busy' };

/** Makes the one waiting proposal for a queue item (a free fix). Nothing is applied. A refusal changes nothing. */
export function proposeQueueFix(state: StudioState, item: { id: string; skillId: string; path: string; line: number }, ctx: WorkCtx): QueueProposalResult {
  const finding = findCrewFinding(state, item);
  if (!finding) return { ok: false, code: 'no_finding' };
  const made = crewProposalFor(state, finding);
  if (!made) return { ok: false, code: 'no_fix' };
  const proposalId = ctx.newId();
  const work = createProposal(state.work, { id: proposalId, path: finding.path, title: made.title, diff: made.diff, source: 'crew', findingId: finding.id });
  if (work === state.work) return { ok: false, code: 'busy' };
  const s = logAll({ ...state, work }, ctx.now, [{ action: 'proposal_created', status: 'proposed', message: `Proposal created for ${finding.path}.`, affectedPaths: [finding.path] }]);
  return { ok: true, state: s, proposalId, path: finding.path };
}

function crewStepAndLog(state: StudioState, ctx: WorkCtx): StudioState {
  const before = state.work.run;
  const step = before?.steps[before.position];
  const inputs = scanInputsOf(state);
  if (!before || !step || !inputs) return state;
  const findings = mergedFindings(state);
  // Ids can shift after an earlier fix (same text, new counter), so fall back to skill, path, and line.
  const finding = step.findingId ? (findings.find((f) => f.id === step.findingId && (step.line === undefined || f.firstLine === step.line)) ?? findings.find((f) => f.skillId === step.skill && f.path === step.path && f.firstLine === step.line)) : undefined;
  const build: ProposalBuilder = () => (finding ? crewProposalFor(state, finding) : null);
  const next = runOneStep(state.work, ctx.newId(), build);
  if (next === state.work || !next.run) return state;
  const n = next.run;
  const area = step.area;
  const entries: LogEntry[] = [{ action: 'run_step', status: 'info', message: `Step ${n.position} of ${n.steps.length}: ${step.title}`, affectedPaths: step.path ? [step.path] : [] }];
  if (step.kind === 'info') entries.push({ action: 'crew_info', status: 'info', message: step.title });
  else if (step.kind === 'area') entries.push({ action: `crew_${area}`, status: 'info', message: step.title });
  else if (step.kind === 'finding') {
    entries.push(finding
      ? { action: `crew_${area}`, status: 'info', message: narrate(finding), affectedPaths: [finding.path] }
      : { action: `crew_${area}`, status: 'info', message: 'This finding is already gone.' });
  } else if (step.kind === 'propose') {
    entries.push(next.proposal
      ? { action: 'proposal_created', status: 'proposed', message: `Proposal created for ${next.proposal.path}.`, affectedPaths: [next.proposal.path] }
      : { action: 'crew_fix_unavailable', status: 'info', message: 'A safe automatic fix could not be built here.', affectedPaths: step.path ? [step.path] : [] });
  } else if (step.kind === 'verify' && step.path) {
    let applied = false;
    for (let i = state.log.length - 1; i >= 0; i--) {
      const e = state.log[i]!;
      if (e.action === 'run_started') break;
      if (e.action === 'change_applied' && e.affectedPaths.includes(step.path)) { applied = true; break; }
    }
    const text = inputs.effective(step.path);
    const skillId = finding?.skillId ?? step.skill;
    const line = step.line ?? finding?.firstLine;
    const still = applied && skillId && text !== undefined ? scanFile(inputs, step.path, text).some((f) => f.skillId === skillId && f.firstLine === line) : false;
    entries.push(!applied || !skillId
      ? { action: 'run_verify', status: 'info', message: `Nothing to verify for ${step.path}: no change was applied.`, affectedPaths: [step.path] }
      : text === undefined
        ? { action: 'run_verify', status: 'failed', message: `failed: ${step.path} could not be checked again.`, affectedPaths: [step.path] }
        : still
        ? { action: 'run_verify', status: 'failed', message: `failed: the check still reports this problem in ${step.path}.`, affectedPaths: [step.path] }
        : { action: 'run_verify', status: 'verified', message: `Verified: the check no longer reports this problem in ${step.path}.`, affectedPaths: [step.path] });
  }
  let s: StudioState = { ...state, work: next };
  if (n.status === 'finished') entries.push({ action: 'run_finished', status: 'info', message: `Skeleton Crew finished: ${crewSummary(s)}` });
  s = logAll(s, ctx.now, entries);
  return s;
}

/** Runs the step at the run's position and logs it. Caller has checked the guard. */
function runStepAndLog(state: StudioState, ctx: WorkCtx): StudioState {
  const before = state.work.run;
  if (!before || isQueueDriven(before)) return state;
  if (before.kind === 'crew') return crewStepAndLog(state, ctx);
  const stepBefore = before.steps[before.position];
  const next = runOneStep(state.work, ctx.newId());
  if (next === state.work || !next.run || !stepBefore) return state;
  let s: StudioState = { ...state, work: next };
  const entries = stepLines(s, next.run);
  if (stepBefore.kind === 'verify' && stepBefore.path) entries.push(verifyLine(s, stepBefore.path));
  if (stepBefore.kind === 'propose' && next.proposal) {
    entries.push({ action: 'proposal_created', status: 'proposed', message: `Proposal created for ${next.proposal.path}.`, affectedPaths: [next.proposal.path] });
  }
  if (next.run.status === 'finished') entries.push({ action: 'run_finished', status: 'info', message: 'Practice run finished.' });
  s = logAll(s, ctx.now, entries);
  return s;
}

/** One timer tick. Ignored unless the run is `running`, has this id, and is at this position. */
export function tickRun(state: StudioState, runId: string, position: number, ctx: WorkCtx): StudioState {
  const run = state.work.run;
  if (!run || isQueueDriven(run) || run.status !== 'running' || run.id !== runId || run.position !== position) return state;
  return runStepAndLog(state, ctx);
}

/** The Edit panel opened. Pauses a running run (or stops auto-advance while a decision waits). */
export function enterSelfEditing(state: StudioState, ctx: WorkCtx): StudioState {
  const next = setSelfEditingPause(state.work);
  if (next === state.work) return state;
  return logAll({ ...state, work: next }, ctx.now, [
    { action: 'run_paused', status: 'info', message: 'Paused automatically because you opened Edit.' },
  ]);
}

/** Clears work in memory (log kept). Same object when already empty. */
export function clearWork(state: StudioState): StudioState {
  const w = state.work;
  if (w.run === null && w.proposal === null && w.applied.length === 0 && w.undone.length === 0 && w.chat.length === 0 && w.runSeq === 0) return state;
  return { ...state, work: idleWork() };
}

function statusReply(state: StudioState, ctx: WorkCtx): string {
  const w = state.work;
  const mode = ctx.mode === 'self_editing' ? 'Self-editing' : 'Automation';
  const run = w.run ? `${w.run.status.replace('_', ' ')}, step ${w.run.position} of ${w.run.steps.length}` : 'no run';
  return `Mode: ${mode}. Run: ${run}. Proposal waiting: ${w.proposal ? 'yes' : 'no'}. Applied: ${w.applied.length}. Undone: ${w.undone.length}.`;
}

const FILE_CHANGED_SINCE = 'The file changed since, so this could not be done.';

type HistoryStepResult = { ok: true; state: StudioState } | { ok: false; state: StudioState; reason: string };

/**
 * The one undo or redo of the newest entry, after the caller has checked its own refusal rules: the hash round trip, the move
 * between the applied and redo lists, the re-scan, and the Log line. Used by the `undo` and `redo` commands and by
 * `undoEntryForRun`. Needs a loaded snapshot and an entry on the list.
 */
function historyStep(state: StudioState, name: 'undo' | 'redo', ctx: WorkCtx, opts: { skipPauseRefusal?: boolean } = {}): HistoryStepResult {
  const w = state.work;
  const snap = state.snapshot!;
  const entry = name === 'undo' ? w.applied[w.applied.length - 1]! : w.undone[w.undone.length - 1]!;
  const current = practiceContent(snap, w.applied, entry.path);
  const expected = name === 'undo' ? entry.afterHash : entry.beforeHash;
  const diff = name === 'undo' ? reverseUnifiedDiff(entry.diff) : entry.diff;
  const result = current !== undefined && diff !== null && hashText(current) === expected ? applyUnifiedDiff(current, diff) : undefined;
  const wanted = name === 'undo' ? entry.beforeHash : entry.afterHash;
  if (!result || !result.ok || hashText(result.text) !== wanted) {
    const s = logAll(state, ctx.now, [{ action: `change_${name}_failed`, status: 'failed', message: 'failed: file changed since', affectedPaths: [entry.path] }]);
    return { ok: false, state: s, reason: FILE_CHANGED_SINCE };
  }
  // `undoChange` repeats the "Pause the run first" refusal. Only the run's own internal undo skips it, by showing the move a paused run.
  const asPaused: WorkState = opts.skipPauseRefusal && w.run ? { ...w, run: { ...w.run, status: 'paused' } } : w;
  const moved = name === 'undo' ? { ...undoChange(asPaused), run: w.run } : redoChange(w);
  if (moved.applied.length === w.applied.length) {
    const s = logAll(state, ctx.now, [{ action: `change_${name}_failed`, status: 'failed', message: 'failed: file changed since', affectedPaths: [entry.path] }]);
    return { ok: false, state: s, reason: FILE_CHANGED_SINCE };
  }
  const s = logAll(refreshFindings({ ...state, work: moved }, [entry.path]), ctx.now, [
    name === 'undo'
      ? { action: 'change_undone', status: 'undone', message: `Undid the change to ${entry.path}.`, affectedPaths: [entry.path] }
      : { action: 'change_redone', status: 'applied', message: `Redid the change to ${entry.path}.`, affectedPaths: [entry.path] },
  ]);
  return { ok: true, state: s };
}

export function runCommand(state: StudioState, cmd: CommandInput, ctx: WorkCtx): WorkResult {
  const name = cmd.name;
  const label = cmd.arg ? `${name} ${cmd.arg}` : name;
  const w = state.work;
  const snap = state.snapshot;
  const needsSnapshot: ActionName[] = ['start', 'pause', 'resume', 'step', 'approve', 'reject', 'undo', 'redo', 'reset'];
  if (needsSnapshot.includes(name) && !snap) return refuse(state, label, 'Load a repository first.');
  const selfEditing = ctx.mode === 'self_editing';

  switch (name) {
    case 'help':
      return accept(state, label, ACTIONS.length === HELP_LINES.length ? HELP_LINES.join('\n') : '');
    case 'status':
      return accept(state, label, statusReply(state, ctx));
    case 'open': {
      const word = cmd.arg;
      if (!word || !(word in PANEL_WORDS)) return refuse(state, label, 'Use: open edit, chat, log, history, or journal.');
      return accept(state, label, `Opened ${word}.`, [{ type: 'open_panel', panel: PANEL_WORDS[word as keyof typeof PANEL_WORDS] }]);
    }
    case 'start': {
      if (cmd.arg === 'crew') {
        const gate = crewStartState(state, selfEditing);
        if (!gate.enabled) return refuse(state, label, gate.reason!);
        const crewSteps = buildCrewScript({ ...state.scan.result!, findings: mergedFindings(state) }, undefined, undefined, state.preview.layout.status === 'done');
        const crewWork = startRun(w, ctx.newId(), crewSteps, selfEditing, 'crew');
        if (crewWork === w) return refuse(state, label, 'The crew script is too long to start.');
        const cs = logAll({ ...state, work: crewWork }, ctx.now, [{ action: 'run_started', status: 'info', message: `Skeleton Crew run started with ${crewSteps.length} steps.` }]);
        return accept(cs, label, 'Skeleton Crew run started.');
      }
      const refusal = startRefusal(w, selfEditing);
      if (refusal) return refuse(state, label, refusal);
      const steps = buildPracticeScript(snap!);
      if (!steps) {
        return refuse(state, label, 'No suitable file for a practice change. It needs a fully loaded text file under 20 KB with no secrets.');
      }
      const work = startRun(w, ctx.newId(), steps, selfEditing);
      const s = logAll({ ...state, work }, ctx.now, [
        { action: 'run_started', status: 'info', message: `Practice run (no AI) started with ${steps.length} steps.` },
      ]);
      return accept(s, label, 'Practice run (no AI) started.');
    }
    case 'pause': {
      const refusal = pauseRefusal(w);
      if (refusal) return refuse(state, label, refusal);
      const s = logAll({ ...state, work: pauseRun(w) }, ctx.now, [{ action: 'run_paused', status: 'info', message: 'Run paused.' }]);
      return accept(s, label, 'Paused.');
    }
    case 'resume': {
      const refusal = resumeRefusal(w, selfEditing);
      if (refusal) return refuse(state, label, refusal);
      const s = logAll({ ...state, work: resumeRun(w, selfEditing) }, ctx.now, [{ action: 'run_resumed', status: 'info', message: 'Run resumed.' }]);
      return accept(s, label, w.run?.status === 'awaiting_decision' ? 'The run continues after you approve or reject.' : 'Resumed.');
    }
    case 'step': {
      const refusal = stepRefusal(w, selfEditing);
      if (refusal) return refuse(state, label, refusal);
      const s = runStepAndLog(state, ctx);
      return accept(s, label, `Ran step ${s.work.run?.position ?? 0} of ${s.work.run?.steps.length ?? 0}.`);
    }
    case 'stop': {
      const aiPending = state.ai.status === 'pending';
      const refusal = stopRefusal(w);
      // Phase 3A: Stop also rejects a waiting AI change, even when no run is active.
      const aiWaiting = refusal !== null && w.proposal !== null && w.proposal.source === 'ai';
      if (refusal && !aiPending && !aiWaiting) return refuse(state, label, refusal);
      let s = state;
      if (aiWaiting) {
        s = logAll({ ...state, work: { ...w, proposal: null } }, ctx.now, [
          { action: 'proposal_rejected', status: 'rejected', message: 'rejected: stopped', affectedPaths: [w.proposal!.path] },
        ]);
      }
      if (!refusal) {
        const entries: LogEntry[] = [];
        if (w.proposal) {
          entries.push({ action: 'proposal_rejected', status: 'rejected', message: 'rejected: run stopped', affectedPaths: [w.proposal.path] });
        }
        entries.push({ action: 'run_stopped', status: 'info', message: 'Run stopped.' });
        s = logAll({ ...state, work: stopRun(w) }, ctx.now, entries);
        if (w.run?.kind === 'crew') s = logAll(s, ctx.now, [{ action: 'crew_stopped', status: 'info', message: `Skeleton Crew stopped: ${crewSummary(s)}` }]);
      }
      return accept(s, label, refusal ? (aiWaiting ? 'Rejected the waiting AI change.' : 'Cancelled the pending AI request.') : 'Stopped.', [{ type: 'cancel_ai' }]);
    }
    case 'approve': {
      const refusal = decisionRefusal(w, 'approve');
      if (refusal) return refuse(state, label, refusal);
      const proposal = w.proposal!;
      const current = practiceContent(snap!, w.applied, proposal.path);
      const result = current === undefined ? undefined : applyUnifiedDiff(current, proposal.diff);
      if (current === undefined || !result || !result.ok) {
        const reason = result && !result.ok ? result.reason : 'the file is not available';
        const s = logAll(state, ctx.now, [{ action: 'proposal_failed', status: 'failed', message: `failed: ${reason}`, affectedPaths: [proposal.path] }]);
        return refuse(s, label, `The change could not be applied: ${reason}`);
      }
      // An AI change must reverse to the exact original text before anything is recorded (mixed line endings fail here).
      if (proposal.source === 'ai') {
        const back = reverseUnifiedDiff(proposal.diff);
        const undone = back === null ? undefined : applyUnifiedDiff(result.text, back);
        if (!undone || !undone.ok || hashText(undone.text) !== hashText(current)) {
          const s = logAll(state, ctx.now, [{ action: 'proposal_failed', status: 'failed', message: 'failed: the change could not be undone exactly', affectedPaths: [proposal.path] }]);
          return refuse(s, label, 'The change could not be applied: it could not be undone exactly, so nothing was changed.');
        }
      }
      const aiFinding = proposal.source === 'ai' && proposal.findingId
        ? mergedFindings(state).find((f) => f.id === proposal.findingId)
        : undefined;
      const entry: HistoryEntry = {
        id: ctx.newId(), path: proposal.path, title: proposal.title, at: ctx.now, diff: proposal.diff,
        beforeHash: hashText(current), afterHash: hashText(result.text),
        ...(runIdOf(w) ? { runId: runIdOf(w) } : {}),
        ...(proposal.source === 'crew' && proposal.findingId ? { area: state.scan.result?.findings.find((f) => f.id === proposal.findingId)?.primary } : {}),
      };
      const afterState = refreshFindings({ ...state, work: decideProposal(w, 'approve', entry) }, [proposal.path]);
      const lines: LogEntry[] = [
        { action: 'proposal_approved', status: 'approved', message: `Approved the change to ${proposal.path}.`, affectedPaths: [proposal.path] },
        { action: 'change_applied', status: 'applied', message: `Applied to the practice copy of ${proposal.path}.`, affectedPaths: [proposal.path] },
      ];
      if (aiFinding) {
        // Only the re-scan decides: "no longer found" is said only when the check no longer reports it. Never "fixed".
        const still = mergedFindings(afterState).some((f) => f.skillId === aiFinding.skillId && f.path === aiFinding.path);
        const title = scanSkillById(aiFinding.skillId)?.title ?? aiFinding.skillId;
        lines.push(still
          ? { action: 'ai_recheck', status: 'info', message: `Re-check: ${title} is still found in ${aiFinding.path}.`, affectedPaths: [aiFinding.path] }
          : { action: 'ai_recheck', status: 'verified', message: `Re-check: ${title} is no longer found in ${aiFinding.path}.`, affectedPaths: [aiFinding.path] });
      }
      const s = logAll(afterState, ctx.now, lines);
      return accept(s, label, 'Approved and applied to the practice copy.');
    }
    case 'reject': {
      const refusal = decisionRefusal(w, 'reject');
      if (refusal) return refuse(state, label, refusal);
      const path = w.proposal!.path;
      const s = logAll({ ...state, work: decideProposal(w, 'reject') }, ctx.now, [
        { action: 'proposal_rejected', status: 'rejected', message: `Rejected the change to ${path}.`, affectedPaths: [path] },
      ]);
      return accept(s, label, 'Rejected.');
    }
    case 'undo':
    case 'redo': {
      if (name === 'undo' && cmd.arg === 'run') {
        const r = undoRun(state, undefined, ctx);
        return r.ok ? accept(r.state, label, `Undid ${r.count} change${r.count === 1 ? '' : 's'} from the run.`) : refuse(r.state, label, r.reason);
      }
      const refusal = name === 'undo' ? undoRefusal(w) : redoRefusal(w);
      if (refusal) return refuse(state, label, refusal);
      const step = historyStep(state, name, ctx);
      return step.ok ? accept(step.state, label, name === 'undo' ? 'Undone.' : 'Redone.') : refuse(step.state, label, step.reason);
    }
    case 'reset': {
      const s0: StudioState = refreshFindings({ ...state, work: idleWork(), log: [] }, [...new Set([...w.applied, ...w.undone].map((e) => e.path))]);
      const s = logAll(s0, ctx.now, [{ action: 'work_reset', status: 'info', message: 'Work reset.' }]);
      return accept(s, label, 'Work reset.', [{ type: 'cancel_ai' }, { type: 'clear_slot' }]);
    }
  }
}

export const DISCARD_MESSAGE = 'Saved changes did not match the loaded files, so they were not restored.';

/** Re-applies the saved history to the loaded files and compares every fingerprint. */
function historyMatches(state: StudioState, record: WorkRecord): boolean {
  const snap = state.snapshot;
  if (!snap) return false;
  const texts = new Map<string, string>();
  const textOf = (path: string): string | undefined => {
    if (texts.has(path)) return texts.get(path);
    const f = snap.files.find((x) => x.path === path);
    if (!f || f.loadStatus !== 'loaded' || f.truncated || typeof f.content !== 'string') return undefined;
    texts.set(path, f.content);
    return f.content;
  };
  const step = (e: WorkRecord['applied'][number], diff: string | null, from: string, to: string): boolean => {
    const cur = textOf(e.path);
    if (cur === undefined || diff === null || hashText(cur) !== from) return false;
    const r = applyUnifiedDiff(cur, diff);
    if (!r.ok || hashText(r.text) !== to) return false;
    texts.set(e.path, r.text);
    return true;
  };
  for (const e of record.applied) if (!step(e, e.diff, e.beforeHash, e.afterHash)) return false;
  for (let i = record.undone.length - 1; i >= 0; i--) {
    const e = record.undone[i]!;
    if (!step(e, e.diff, e.beforeHash, e.afterHash)) return false;
  }
  // The redo chain was walked forward from the applied state; the files themselves are unchanged for later use.
  return true;
}

/**
 * Restores saved work for the loaded snapshot. A different repository key restores nothing.
 * `restoreLog` is true only once per page load. A fingerprint or file mismatch discards the
 * history, run, and proposal, keeps the log, and writes one Log line.
 */
export function restoreWork(state: StudioState, record: WorkRecord, ctx: WorkCtx, opts: { restoreLog: boolean }): StudioState {
  const snap = state.snapshot;
  if (!snap || record.repoKey !== repoKeyOf(snap)) return state;
  let s = state;
  if (opts.restoreLog && record.log.length > 0) {
    let seq = s.logSeq;
    const restored = record.log.map((e) => ({ ...e, id: `log-${++seq}`, affectedPaths: [...e.affectedPaths] }));
    const log = [...restored, ...s.log];
    s = { ...s, log: log.length > MAX_LOG_ENTRIES ? log.slice(log.length - MAX_LOG_ENTRIES) : log, logSeq: seq };
  }
  const hasWork = record.run !== null || record.proposal !== null || record.applied.length > 0 || record.undone.length > 0;
  if (!hasWork) return s;
  const w = s.work;
  if (w.run !== null || w.proposal !== null || w.applied.length > 0 || w.undone.length > 0) return s;

  const proposalFile = record.proposal ? snap.files.find((f) => f.path === record.proposal!.path) : undefined;
  const candidate: WorkState = {
    ...w,
    run: record.run
      ? { ...record.run, kind: 'practice' as const, steps: record.run.steps.map((x) => ({ ...x })), status: record.run.status === 'running' ? 'paused' : record.run.status, autoAdvance: false }
      : null,
    proposal: record.proposal ? { ...record.proposal, source: 'practice' as const } : null,
    applied: record.applied.map((e) => ({ ...e })),
    undone: record.undone.map((e) => ({ ...e })),
    runSeq: record.run ? Math.max(w.runSeq, 1) : w.runSeq,
  };
  // The waiting proposal and the run script are always practice data: rebuild them and compare.
  const scriptNow = buildPracticeScript(snap);
  const trusted =
    (record.run === null || (scriptNow !== null && JSON.stringify(record.run.steps) === JSON.stringify(scriptNow))) &&
    (record.proposal === null || record.proposal.diff === buildPracticeDiff(record.proposal.path));
  const good =
    trusted &&
    historyMatches(s, record) &&
    (record.proposal === null || (proposalFile !== undefined && proposalFile.loadStatus === 'loaded' && typeof proposalFile.content === 'string')) &&
    workProblems(candidate).length === 0;
  if (!good) {
    return logAll(s, ctx.now, [{ action: 'work_discarded', status: 'failed', message: DISCARD_MESSAGE }]);
  }
  return logAll({ ...s, work: candidate }, ctx.now, [
    { action: 'work_restored', status: 'info', message: `Saved work restored: ${record.applied.length} applied, ${record.undone.length} undone.` },
  ]);
}

// ---------------------------------------------------------------------------
// Your own Edit pad changes (2E-2): applied at once, merged per burst, one atomic update.
// ---------------------------------------------------------------------------

export interface UserEdit { path: string; baseHash: string; newContent: string; editKey: string; title: string }
export type UserEditResult = { state: StudioState; recorded: boolean; reason?: string };

export function applyUserEdit(state: StudioState, edit: UserEdit, ctx: WorkCtx): UserEditResult {
  const snap = state.snapshot;
  if (!snap) return { state, recorded: false, reason: EDIT_REASONS.changed };
  const w = state.work;
  const current = practiceContent(snap, w.applied, edit.path);
  if (current === undefined || hashText(current) !== edit.baseHash) return { state, recorded: false, reason: EDIT_REASONS.changed };
  const last = w.applied[w.applied.length - 1];
  const stamp = runIdOf(w);
  // A burst never merges across runs: both undefined (your own changes) count as the same.
  const merging = !!last && last.editKey === edit.editKey && last.path === edit.path && w.undone.length === 0 && last.runId === stamp;
  let work: WorkState;
  let message: string;
  let diff: string | null;
  if (merging) {
    const rev = reverseUnifiedDiff(last!.diff);
    const orig = rev ? applyUnifiedDiff(current, rev) : null;
    if (!orig || !orig.ok) return { state, recorded: false, reason: EDIT_REASONS.changed };
    diff = buildLineDiff(edit.path, orig.text, edit.newContent);
    if (diff === null) {
      work = dropLastEntry(w);
      const s = logAll(refreshFindings({ ...state, work }, [edit.path]), ctx.now, [{ action: 'style_reverted', status: 'undone', message: 'Style change reverted', affectedPaths: [edit.path] }]);
      return { state: s, recorded: true };
    }
    const check = checkDiff(orig.text, diff, edit.newContent);
    if (check) return { state, recorded: false, reason: check };
    work = amendLastEntry(w, { ...last!, diff, at: ctx.now, title: edit.title.slice(0, 80), afterHash: hashText(edit.newContent) });
    message = `Style change recorded: ${edit.title.slice(0, 80)}`;
  } else {
    if (w.applied.length + w.undone.length >= WORK_LIMITS.maxHistoryEntries) return { state, recorded: false, reason: EDIT_REASONS.full };
    diff = buildLineDiff(edit.path, current, edit.newContent);
    if (diff === null) return { state, recorded: false, reason: undefined };
    const check = checkDiff(current, diff, edit.newContent);
    if (check) return { state, recorded: false, reason: check };
    work = appendEntry(w, { id: ctx.newId(), path: edit.path, title: edit.title.slice(0, 80), at: ctx.now, diff, beforeHash: hashText(current), afterHash: hashText(edit.newContent), editKey: edit.editKey.slice(0, 200), ...(stamp ? { runId: stamp } : {}) });
    message = `Style change recorded: ${edit.title.slice(0, 80)}`;
  }
  const s = logAll(refreshFindings({ ...state, work }, [edit.path]), ctx.now, [{ action: 'style_recorded', status: 'applied', message, affectedPaths: [edit.path] }]);
  return { state: s, recorded: true };
}

function checkDiff(from: string, diff: string, expected: string): string | null {
  if (diff.length > WORK_LIMITS.maxDiffChars) return EDIT_REASONS.large;
  if (containsSecret(diff)) return EDIT_REASONS.secret;
  const r = applyUnifiedDiff(from, diff);
  if (!r.ok || r.text !== expected) return EDIT_REASONS.changed;
  return null;
}

// ---------------------------------------------------------------------------
// Undo this run (3B-3, design 9): every applied entry of one run, newest first, all or nothing.
// ---------------------------------------------------------------------------

export type UndoRunResult =
  | { ok: true; state: StudioState; count: number; paths: string[] }
  | { ok: false; state: StudioState; reason: string };

const RUN_UNDO_STOP_FIRST = 'Stop the run first.';
const RUN_UNDO_AI_PENDING = 'Wait for the AI request to finish, or stop it first.';
const RUN_UNDO_WAITING = 'The run is waiting for the free AI. Stop the run first.';

/** Plain reason when Undo this run is not allowed right now, or null. Paused for the daily limit is allowed. */
function undoRunRefusal(state: StudioState): string | null {
  const w = state.work;
  const crew = state.crewRun?.status;
  if (w.proposal !== null) return MSG.decideFirst;
  if (state.ai.status === 'pending') return RUN_UNDO_AI_PENDING;
  if (crew === 'waiting') return RUN_UNDO_WAITING;
  if (isActive(w.run) && isQueueDriven(w.run) && crew !== 'paused_quota') return RUN_UNDO_STOP_FIRST;
  if (w.run?.status === 'running' && !isQueueDriven(w.run)) return MSG.pauseFirst;
  return null;
}

function newestRunId(state: StudioState): string | undefined {
  const w = state.work;
  for (let i = w.applied.length - 1; i >= 0; i--) {
    const id = w.applied[i]!.runId;
    if (id) return id;
  }
  return isQueueDriven(w.run) ? w.run!.id : undefined;
}

/**
 * Reverts all applied entries of `runId` (default: the newest run found in History) in ONE update: the entries move to the redo
 * list newest first (so Redo works one at a time, oldest first), the touched paths are re-scanned once, and one Log line is
 * written. Any refusal changes nothing except one Log line with the plain reason. Log lines hold counts, paths, and the run id.
 */
export function undoRun(state: StudioState, runId: string | undefined, ctx: WorkCtx): UndoRunResult {
  const refused = (reason: string, status: 'info' | 'failed'): UndoRunResult => ({
    ok: false, reason,
    state: logAll(state, ctx.now, [{ action: 'run_undo_refused', status, message: reason }]),
  });
  const snap = state.snapshot;
  if (!snap) return { ok: false, reason: 'Load a repository first.', state };
  const stateReason = undoRunRefusal(state);
  if (stateReason) return refused(stateReason, 'info');
  const id = runId ?? newestRunId(state);
  const w = state.work;
  const plan = id === undefined
    ? ({ ok: false, reason: 'Nothing to undo for this run.' } as const)
    : planRunUndo(w, id, (p) => practiceContent(snap, w.applied, p));
  if (!plan.ok) return refused(plan.reason, 'failed');

  const moved = plan.steps.map((st) => (st.entry.editKey ? { ...st.entry, editKey: closeEditKey(st.entry.editKey) } : st.entry));
  const work: WorkState = { ...w, applied: w.applied.slice(0, w.applied.length - moved.length), undone: [...w.undone, ...moved] };
  const paths = [...new Set(plan.steps.map((st) => st.path))];
  const s = logAll(refreshFindings({ ...state, work }, paths), ctx.now, [
    { action: 'run_undone', status: 'undone', message: `Undid ${moved.length} change${moved.length === 1 ? '' : 's'} from run ${id}.`, affectedPaths: paths },
  ]);
  return { ok: true, state: s, count: moved.length, paths };
}

// ---------------------------------------------------------------------------
// Autopilot (3B-3, design 7): the app's own apply and undo. Neither is reachable from the command parser or from an AI action:
// no ActionName maps to them, and `aiActionPolicy` never names them. Only src/store/autoApply.ts calls them.
// ---------------------------------------------------------------------------

export type AutoApproveResult =
  | { ok: true; state: StudioState; entryId: string; path: string }
  | { ok: false; reason: string };

const AUTO_TOO_LARGE = 'The change is too large for one reviewable diff.';
const AUTO_SECRET = 'The change contains a likely secret, so it was not applied.';

/**
 * Applies the CURRENT waiting proposal through the same code as the Approve command (`runCommand`), so every Approve check runs.
 * On top, it re-checks the size cap and secrets, because Autopilot has no person looking at the card. A refusal returns the plain
 * reason and changes nothing (the caller keeps its own state). On success the state is the one Approve makes, without a chat
 * line, and the new entry carries the run's `runId` like any entry made while a queue run is active.
 */
export function autoApproveProposal(state: StudioState, ctx: WorkCtx): AutoApproveResult {
  const w = state.work;
  const snap = state.snapshot;
  if (!snap) return { ok: false, reason: 'Load a repository first.' };
  const refusal = decisionRefusal(w, 'approve');
  if (refusal) return { ok: false, reason: refusal };
  const proposal = w.proposal!;
  if (proposal.diff.length > WORK_LIMITS.maxDiffChars) return { ok: false, reason: AUTO_TOO_LARGE };
  if (containsSecret(proposal.diff)) return { ok: false, reason: AUTO_SECRET };
  const current = practiceContent(snap, w.applied, proposal.path);
  const applied = current === undefined ? undefined : applyUnifiedDiff(current, proposal.diff);
  if (current !== undefined && applied && applied.ok && containsSecret(applied.text.slice(0, 200_000)) && !containsSecret(current.slice(0, 200_000))) {
    return { ok: false, reason: AUTO_SECRET };
  }
  const r = runCommand(state, { name: 'approve' }, ctx);
  const next = r.state.work;
  const entry = next.applied[next.applied.length - 1];
  if (next.proposal !== null || next.applied.length !== w.applied.length + 1 || !entry) {
    return { ok: false, reason: next.chat[next.chat.length - 1]?.reply ?? 'The change could not be applied.' };
  }
  return { ok: true, state: { ...r.state, work: { ...next, chat: w.chat } }, entryId: entry.id, path: entry.path };
}

export type UndoEntryCode = 'no_snapshot' | 'nothing' | 'proposal' | 'pause_first' | 'not_newest' | 'hash';
export type UndoEntryResult =
  | { ok: true; state: StudioState; path: string }
  | { ok: false; reason: UndoEntryCode; text: string };

const UNDO_ENTRY_TEXT: Record<UndoEntryCode, string> = {
  no_snapshot: 'Load a repository first.',
  nothing: MSG.nothingToUndo,
  proposal: MSG.decideFirst,
  pause_first: MSG.pauseFirst,
  not_newest: 'The change is no longer the newest one, so it was not undone.',
  hash: FILE_CHANGED_SINCE,
};

/**
 * Undoes the NEWEST applied entry, and only if its id is `entryId`. The hash checks, the re-scan, and the `change_undone` Log
 * line are the single Undo's (`historyStep`). It skips only the "Pause the run first" refusal of a queue-driven run, because the
 * run is the one asking. Any refusal returns a code and a plain text and changes nothing.
 */
export function undoEntryForRun(state: StudioState, entryId: string, ctx: WorkCtx): UndoEntryResult {
  const no = (reason: UndoEntryCode): UndoEntryResult => ({ ok: false, reason, text: UNDO_ENTRY_TEXT[reason] });
  const w = state.work;
  if (!state.snapshot) return no('no_snapshot');
  if (w.applied.length === 0) return no('nothing');
  if (w.applied[w.applied.length - 1]!.id !== entryId) return no('not_newest');
  const refusal = undoRefusal(w);
  if (refusal !== null && !(refusal === MSG.pauseFirst && isQueueDriven(w.run))) return no(w.proposal !== null ? 'proposal' : 'pause_first');
  const step = historyStep(state, 'undo', ctx, { skipPauseRefusal: true });
  return step.ok ? { ok: true, state: step.state, path: w.applied[w.applied.length - 1]!.path } : no('hash');
}

// @node: F14.12
// The Run panel, the run summary, and the Possible (AI) and Run labels (3B-3, A12). There is no DOM in this repo's tests, so
// the views are pure functions rendered with react-dom/server, and the button logic is a plain object whose handlers are called
// directly (the same pattern as sessionUi.test.tsx). The harness and the real controller are wired together for Stop and Undo.
import { readFileSync } from 'node:fs';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderScreen5 } from './helpers/screen5Render';
import { ChangesMade } from '../src/components/ChangesMade';
import {
  Countdown, createPanelHandlers, CrewRunPanelView, INITIAL_LOCAL, RUN_TEXT, secondsLeft, startCountdown,
  type CountdownTimers, type PanelHandlers, type PanelLocal,
} from '../src/components/CrewRunPanel';
import { CrewRunSummary } from '../src/components/CrewRunSummary';
import { FindingDetail } from '../src/components/FindingDetail';
import { FindingsTable } from '../src/components/FindingsTable';
import { HistoryPanel } from '../src/components/HistoryPanel';
import { shellStore } from '../src/hooks/useShell';
import { INITIAL_VIEW } from '../src/store/shellView';
import { shortRunId } from '../src/components/RunLabel';
import { undoThisRun } from '../src/components/SkeletonCrewScreen';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import { buildCrewQueue, GUIDED_REASONS, QUEUE_NOTES, RUN_CONSENT_LABEL, type CrewItem } from '../src/engine/crewQueue';
import type { Finding } from '../src/engine/scanFindingTypes';
import { createCrewRunController } from '../src/hooks/useCrewRun';
import { createHarnessController, type CrewBridge } from '../src/hooks/useHarness';
import type { ResumeUiState } from '../src/hooks/useRunResume';
import { DEFAULT_LAYOUT } from '../src/store/layoutSlice';
import {
  buildSummary, CREW_NOTES, markItem, setAudit, setQueue, setStatus, startCrewRunState, summaryLines, type CrewRunState, type CrewRunStatus,
} from '../src/store/crewRunState';
import { RESUME_CONSENT_HINT, RESUME_NOTES } from '../src/store/runResume';
import { createStore, initialState, studioStore } from '../src/store/useStudioStore';
import type { HistoryEntry } from '../src/store/workSlice';
import { createFakeClock, drive, fakePreview, tick } from './helpers/clockHarness';
import { BAD_JS, LINK_HTML, PKG, SQL_JS, scannedState } from './helpers/crewWorld';
import { aiFound, autoFix, fixtureFindings, makeCtx, manyAuto, SENTINEL_AI_NOTE, SENTINEL_AI_TITLE, SENTINEL_EXTRA, SENTINEL_SNIPPET } from './helpers/runFixtures';

const html = (e: ReactElement) => renderToStaticMarkup(e);
const noop = () => undefined;

// ---- a tiny walker over a React element tree (function components without hooks are expanded) -------------------------------

interface El { type: unknown; props: { children?: unknown; onClick?: () => void; [k: string]: unknown } }
function walk(node: unknown, visit: (el: El) => void): void {
  if (Array.isArray(node)) { for (const n of node) walk(n, visit); return; }
  if (!node || typeof node !== 'object') return;
  const el = node as El;
  if (typeof el.type === 'function' && el.type !== Countdown) { walk((el.type as (p: unknown) => unknown)(el.props), visit); return; }
  visit(el);
  walk(el.props?.children, visit);
}
function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object') return textOf((node as El).props?.children);
  return '';
}
function buttonsOf(root: unknown): Array<{ text: string; click?: () => void; disabled: boolean; el: El }> {
  const out: Array<{ text: string; click?: () => void; disabled: boolean; el: El }> = [];
  walk(root, (el) => { if (el.type === 'button') out.push({ text: textOf(el), click: el.props.onClick, disabled: el.props.disabled === true, el }); });
  return out;
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const buttonTexts = (m: string) => [...m.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((x) => x[1]);

// ---- fixtures ------------------------------------------------------------------------------------------------------------------

function queue() {
  return buildCrewQueue({ findings: fixtureFindings(), ctx: makeCtx() });
}

function crewIn(status: CrewRunStatus, over: Partial<CrewRunState> = {}): CrewRunState {
  const q = queue();
  const base = setQueue(startCrewRunState({ runId: 'r-test-1', status: 'measuring' }), q);
  return { ...base, status, ...over };
}

const noHandlers: PanelHandlers = {
  toggleDeepAudit: noop, toggleConsent: noop, setDesign: noop, askAutopilot: noop, confirmAutopilot: noop, cancelAutopilot: noop, turnOffAutopilot: noop,
  start: async () => undefined, stop: noop, undoRun: noop, applyRecipe: noop, rejectRecipe: noop, continueRun: noop,
  resume: async () => undefined, dismissResume: noop, dismissNotice: noop,
};

function viewProps(over: Partial<React.ComponentProps<typeof CrewRunPanelView>> = {}): React.ComponentProps<typeof CrewRunPanelView> {
  return {
    crew: null, stopReason: null, recipeWaiting: null, startState: { enabled: true, reason: null }, canUndoRun: false,
    resume: { kind: 'none' } as ResumeUiState, local: INITIAL_LOCAL, on: noHandlers, now: () => 1_000_000, ...over,
  };
}
const panel = (over: Partial<React.ComponentProps<typeof CrewRunPanelView>> = {}) => html(createElement(CrewRunPanelView, viewProps(over)));

// ---------------------------------------------------------------------------------------------------------------------------------

describe('Run panel: every run status has plain text', () => {
  it('no run: the idle line, Start enabled, Stop and Undo this run disabled', () => {
    const m = panel();
    expect(m).toContain('No run yet. Press Start crew run.');
    expect(m).toMatch(/<button[^>]*>Start crew run<\/button>/);
    expect(m).not.toMatch(/<button[^>]*disabled[^>]*>Start crew run<\/button>/);
    expect(m).toMatch(/<button[^>]*disabled[^>]*>Stop<\/button>/);
    expect(m).toMatch(/<button[^>]*disabled[^>]*>Undo this run<\/button>/);
    expect(m).toContain('aria-labelledby="run-panel-heading"');
  });

  it('Start is disabled with the plain reason when the crew cannot start', () => {
    const m = panel({ startState: { enabled: false, reason: 'Open Skeleton Crew and wait for the scan first.' } });
    expect(m).toMatch(/<button[^>]*disabled[^>]*>Start crew run<\/button>/);
    expect(m).toContain('Open Skeleton Crew and wait for the scan first.');
  });

  it('measuring, auditing (file n of m), running (item n of m)', () => {
    expect(panel({ crew: crewIn('measuring') })).toContain('Measuring the preview…');
    const audit = { enabled: true, chunksTotal: 5, chunksDone: 1, found: 0, dropped: 0, files: [] };
    expect(panel({ crew: setAudit(crewIn('auditing'), audit) })).toContain('Auditing file 2 of 5…');
    expect(panel({ crew: crewIn('auditing') })).toContain('Auditing…');
    const running = crewIn('running');
    expect(panel({ crew: running })).toContain(`Running. Item 1 of ${running.items.length}.`);
    expect(panel({ crew: { ...crewIn('running'), items: [] } })).toContain('Nothing to work on.');
  });

  it('waiting: the countdown is computed from resumeAt and the clock', () => {
    const w = crewIn('waiting', { resumeAt: 1_007_000 });
    expect(panel({ crew: w, now: () => 1_000_000 })).toContain('The free AI is busy. Retrying in 7 s.');
    expect(panel({ crew: w, now: () => 1_004_500 })).toContain('Retrying in 3 s.');
    expect(panel({ crew: w, now: () => 1_009_000 })).toContain('Retrying in 0 s.');
    // with no `now` prop the real Date.now is read
    const spy = vi.spyOn(Date, 'now').mockReturnValue(1_002_000);
    try {
      expect(panel({ crew: w, now: undefined })).toContain('Retrying in 5 s.');
    } finally {
      spy.mockRestore();
    }
  });

  it('paused_quota: the exact daily-limit sentence and Continue', () => {
    const m = panel({ crew: crewIn('paused_quota') });
    expect(m).toContain('The free daily AI limit looks used up. The free fixes above were applied. Try again later or ask again tomorrow.');
    expect(RUN_TEXT.quota).toBe(CREW_NOTES.quotaPaused);
    expect(buttonTexts(m)).toContain('Continue');
  });

  it('stopped shows the fixed stop reason; finished says finished', () => {
    const stopped = panel({ crew: crewIn('stopped'), stopReason: CREW_NOTES.stopYou });
    expect(stopped).toContain('Stopped. The run was stopped. Changes that were kept stay.');
    expect(panel({ crew: crewIn('stopped') })).toContain('Stopped.');
    expect(panel({ crew: crewIn('finished') })).toContain('Finished.');
    // a finished or stopped run is not active: Stop is disabled and Start is available again
    expect(stopped).toMatch(/<button[^>]*disabled[^>]*>Stop<\/button>/);
    expect(stopped).not.toMatch(/<button[^>]*disabled[^>]*>Start crew run<\/button>/);
  });

  it('A14 review fix 6: a run that was undone while paused shows "The run was undone." and no Continue button', () => {
    const m = panel({ crew: crewIn('stopped'), stopReason: CREW_NOTES.runUndone });
    expect(m).toContain('Stopped. The run was undone.');
    expect(buttonTexts(m)).not.toContain('Continue');
    expect(m).not.toContain('changed outside the run');
    // while it is still paused, Continue and Undo this run are both offered
    expect(buttonTexts(panel({ crew: crewIn('paused_quota') }))).toEqual(expect.arrayContaining(['Continue', 'Undo this run']));
  });

  it('a refused start or mode change is shown as an alert', () => {
    const m = panel({ local: { ...INITIAL_LOCAL, notice: 'A run is already active. Type stop first.' } });
    expect(m).toMatch(/role="alert"[^>]*>A run is already active\. Type stop first\./);
  });

  it('the Autopilot cap note is shown once the cap switched it off', () => {
    const m = panel({ crew: crewIn('running', { autopilotCapReached: true }) });
    expect(m).toContain('Autopilot reached its change limit, so the run continues in Review.');
    expect(m).toMatch(/<button[^>]*disabled[^>]*>Autopilot: off<\/button>/);
  });
});

describe('the countdown ticker', () => {
  function fakeTimers(startMs: number) {
    let t = startMs;
    let seq = 0;
    const live = new Map<number, () => void>();
    const timers: CountdownTimers = {
      now: () => t,
      setInterval: (fn) => { live.set(++seq, fn); return seq; },
      clearInterval: (h) => { live.delete(h as number); },
    };
    return { timers, live, advance(ms: number) { t += ms; for (const fn of [...live.values()]) fn(); } };
  }

  it('secondsLeft rounds up and never goes below zero', () => {
    expect(secondsLeft(10_000, 9_001)).toBe(1);
    expect(secondsLeft(10_000, 10_000)).toBe(0);
    expect(secondsLeft(10_000, 99_000)).toBe(0);
  });

  it('ticks once per second from the clock, stops at zero, and is cleared on dispose (unmount)', () => {
    const f = fakeTimers(0);
    const seen: number[] = [];
    const dispose = startCountdown(f.timers, 3_000, (n) => seen.push(n));
    expect(f.live.size).toBe(1);
    f.advance(1_000);
    f.advance(1_000);
    expect(seen).toEqual([2, 1]);
    // a sleeping tab: the next tick reads the clock, so the number is right after a long gap
    f.advance(60_000);
    expect(seen).toEqual([2, 1, 0]);
    expect(f.live.size).toBe(0);
    dispose();
    dispose();

    const g = fakeTimers(0);
    const stop = startCountdown(g.timers, 9_000, noop);
    expect(g.live.size).toBe(1);
    stop();
    expect(g.live.size).toBe(0);
    g.advance(1_000);
    expect(CREW_RUN_LIMITS.countdownTickMs).toBe(1000);
  });

  it('the Countdown component returns the cleanup of its interval from the effect', () => {
    const src = readFileSync('src/components/CrewRunPanel.tsx', 'utf8');
    expect(src).toMatch(/useEffect\(\(\) => \{[^}]*return startCountdown\(realTimers\(now\), resumeAt, setSeconds\);/s);
    expect(html(createElement(Countdown, { resumeAt: 5_000, now: () => 1_000 }))).toBe('4');
  });
});

describe('Autopilot confirmation', () => {
  function rig(crew: CrewRunState | null = null, start = vi.fn(async () => ({ ok: true }))) {
    let local: PanelLocal = INITIAL_LOCAL;
    const setMode = vi.fn(() => ({ ok: true }));
    const on = createPanelHandlers({
      crew: { start, setMode, applyRecipe: vi.fn(() => ({ ok: true })), rejectRecipe: vi.fn(() => ({ ok: true })), continueAfterQuota: vi.fn(() => ({ ok: true })) },
      resume: { resume: async () => ({ ok: true }), dismiss: noop, dismissNotice: noop },
      getLocal: () => local, setLocal: (n) => { local = n; }, getCrew: () => crew, onStop: noop, onUndoRun: () => null,
    });
    return { on, setMode, start, local: () => local };
  }

  it('turning it on only opens the inline confirmation with the exact sentence; nothing is turned on yet', () => {
    const r = rig();
    r.on.askAutopilot();
    expect(r.local().confirming).toBe(true);
    expect(r.local().autopilotChosen).toBe(false);
    expect(r.setMode).not.toHaveBeenCalled();
    const m = panel({ local: r.local() });
    expect(m).toContain('PatchBay will apply changes to your practice copy by itself. Each change is re-checked and undone if it did not help. Nothing is pushed to GitHub.');
    expect(buttonTexts(m)).toEqual(expect.arrayContaining(['Turn on Autopilot', 'Cancel']));
    // closed: no sentence, no confirm buttons
    const closed = panel();
    expect(closed).not.toContain('PatchBay will apply changes');
    expect(buttonTexts(closed)).not.toContain('Turn on Autopilot');
    expect(buttonTexts(closed)).toContain('Autopilot: off');
  });

  it('Cancel closes it and nothing changes; Start afterwards is still Review', async () => {
    const r = rig();
    r.on.askAutopilot();
    r.on.cancelAutopilot();
    expect(r.local()).toMatchObject({ confirming: false, autopilotChosen: false });
    await r.on.start();
    expect(r.start).toHaveBeenCalledWith({ mode: 'review', deepAudit: false, codeConsent: false });
  });

  it('confirming before Start makes the next run Autopilot with confirmed:true, and the choice is not remembered', async () => {
    const r = rig();
    r.on.askAutopilot();
    r.on.confirmAutopilot();
    expect(r.local()).toMatchObject({ confirming: false, autopilotChosen: true });
    expect(panel({ local: r.local() })).toContain('Autopilot is on for the next run.');
    await r.on.start();
    expect(r.start).toHaveBeenCalledWith({ mode: 'autopilot', confirmed: true, deepAudit: false, codeConsent: false });
    expect(r.local().autopilotChosen).toBe(false);
  });

  it('a refused start keeps what you chose and shows the reason', async () => {
    const r = rig(null, vi.fn(async () => ({ ok: false, reason: 'A run is already active. Type stop first.' })));
    r.on.askAutopilot();
    r.on.confirmAutopilot();
    await r.on.start();
    expect(r.local()).toMatchObject({ autopilotChosen: true, notice: 'A run is already active. Type stop first.' });
  });

  it('during a run, the confirmation calls setMode with confirmed:true; Turn off calls setMode review', () => {
    const r = rig(crewIn('running'));
    r.on.askAutopilot();
    r.on.confirmAutopilot();
    expect(r.setMode).toHaveBeenCalledWith('autopilot', { confirmed: true });
    r.on.turnOffAutopilot();
    expect(r.setMode).toHaveBeenLastCalledWith('review');
    // while the run is in Autopilot the panel offers Turn off, not the switch
    const m = panel({ crew: crewIn('running', { mode: 'autopilot' }) });
    expect(m).toContain('Autopilot is on.');
    expect(buttonTexts(m)).toContain('Turn off');
    expect(buttonTexts(m)).not.toContain('Autopilot: off');
  });

  it('confirm without an open confirmation does nothing; a refusal from the controller is shown', () => {
    const r = rig(crewIn('running'));
    r.on.confirmAutopilot();
    expect(r.setMode).not.toHaveBeenCalled();
    const refusing = rig(crewIn('running'));
    refusing.setMode.mockReturnValueOnce({ ok: false, reason: CREW_NOTES.autopilotCap } as never);
    refusing.on.askAutopilot();
    refusing.on.confirmAutopilot();
    expect(refusing.local().notice).toBe(CREW_NOTES.autopilotCap);
  });

  it('the buttons of the view call the handlers', () => {
    const calls: string[] = [];
    const on: PanelHandlers = { ...noHandlers, askAutopilot: () => calls.push('ask'), confirmAutopilot: () => calls.push('confirm'), cancelAutopilot: () => calls.push('cancel'), turnOffAutopilot: () => calls.push('off') };
    const open = CrewRunPanelView(viewProps({ on, local: { ...INITIAL_LOCAL, confirming: true } }));
    for (const b of buttonsOf(open)) if (['Autopilot: off', 'Turn on Autopilot', 'Cancel'].includes(b.text)) b.click!();
    expect(calls).toEqual(['ask', 'confirm', 'cancel']);
    const onView = CrewRunPanelView(viewProps({ on, local: { ...INITIAL_LOCAL, autopilotChosen: true } }));
    buttonsOf(onView).find((b) => b.text === 'Turn off')!.click!();
    expect(calls.at(-1)).toBe('off');
  });
});

describe('Deep Audit tick and the code-lines consent', () => {
  function rig() {
    let local: PanelLocal = INITIAL_LOCAL;
    const start = vi.fn(async () => ({ ok: true }));
    const on = createPanelHandlers({
      crew: { start, setMode: () => ({ ok: true }), applyRecipe: () => ({ ok: true }), rejectRecipe: () => ({ ok: true }), continueAfterQuota: () => ({ ok: true }) },
      resume: { resume: async () => ({ ok: true }), dismiss: noop, dismissNotice: noop },
      getLocal: () => local, setLocal: (n) => { local = n; }, getCrew: () => null, onStop: noop, onUndoRun: () => null,
    });
    return { on, start, local: () => local };
  }

  it('both ticks are off by default; Deep Audit is disabled until the consent tick is on; the consent sentence is shown', () => {
    const m = panel();
    expect(m).toContain('Deep Audit sends short, redacted parts of up to 12 files to the free AI to look for possible logic bugs. It never changes your files.');
    expect(m).toMatch(/<input type="checkbox"(?![^>]*checked)[^>]*\/>\s*Let the AI read code lines/);
    expect(m).toMatch(/<input type="checkbox"(?![^>]*checked)[^>]*disabled[^>]*\/>\s*Deep Audit/);
    expect(m).toContain(esc(`Tick '${RUN_CONSENT_LABEL}' to allow the Deep Audit.`));
    const consented = panel({ local: { ...INITIAL_LOCAL, consent: true } });
    expect(consented).toMatch(/<input type="checkbox"(?![^>]*disabled)[^>]*\/>\s*Deep Audit/);
    expect(consented).not.toContain('to allow the Deep Audit.');
  });

  it('the Deep Audit tick cannot be turned on without the consent, and turning the consent off turns it off too', () => {
    const r = rig();
    r.on.toggleDeepAudit();
    expect(r.local().deepAudit).toBe(false);
    r.on.toggleConsent();
    r.on.toggleDeepAudit();
    expect(r.local()).toMatchObject({ consent: true, deepAudit: true });
    r.on.toggleConsent();
    expect(r.local()).toMatchObject({ consent: false, deepAudit: false });
  });

  it('Start passes the ticks: the consent gates the Deep Audit', async () => {
    const r = rig();
    await r.on.start();
    expect(r.start).toHaveBeenLastCalledWith({ mode: 'review', deepAudit: false, codeConsent: false });
    r.on.toggleConsent();
    await r.on.start();
    expect(r.start).toHaveBeenLastCalledWith({ mode: 'review', deepAudit: false, codeConsent: true });
    r.on.toggleDeepAudit();
    await r.on.start();
    expect(r.start).toHaveBeenLastCalledWith({ mode: 'review', deepAudit: true, codeConsent: true });
  });

  it('the consent notes of the queue and the audit name this tick', () => {
    expect(QUEUE_NOTES.skipConsent).toBe("Tick 'Let the AI read code lines' in the Run panel to allow AI fixes.");
    expect(CREW_NOTES.auditSkipConsent).toBe("Tick 'Let the AI read code lines' in the Run panel to allow the Deep Audit.");
    expect(RUN_TEXT.consentLabel).toBe(RUN_CONSENT_LABEL);
  });

  it('the ticks are locked while a run is active', () => {
    const m = panel({ crew: crewIn('running'), local: { ...INITIAL_LOCAL, consent: true } });
    expect(m).toMatch(/<input type="checkbox"(?=[^>]*checked)(?=[^>]*disabled)[^>]*\/>\s*Let the AI read code lines/);
    expect(m).toMatch(/<input type="checkbox"[^>]*disabled[^>]*\/>\s*Deep Audit/);
  });
});

describe('Resume run', () => {
  it('an offer shows the plain line with Resume run and Dismiss, and the buttons call the actions', async () => {
    const calls: string[] = [];
    const on: PanelHandlers = { ...noHandlers, resume: async () => { calls.push('resume'); }, dismissResume: () => calls.push('dismiss') };
    const offer: ResumeUiState = { kind: 'offer', runId: 'r-abc', left: 3, resumeAt: null, deepAudit: false, codeConsent: false };
    const m = panel({ resume: offer, on });
    expect(m).toContain('A run was in progress: 3 items left.');
    expect(buttonTexts(m)).toEqual(expect.arrayContaining(['Resume run', 'Dismiss']));
    const view = CrewRunPanelView(viewProps({ resume: offer, on }));
    for (const b of buttonsOf(view)) if (b.text === 'Resume run' || b.text === 'Dismiss') b.click!();
    await tick();
    expect(calls).toEqual(['resume', 'dismiss']);
  });

  it('A14 review fix 4: a saved run that had the tick on shows the plain "tick again" line while the tick is off', () => {
    const hint = "AI fixes need the 'Let the AI read code lines' tick again after a refresh.";
    const on = (codeConsent: boolean): ResumeUiState => ({ kind: 'offer', runId: 'r-abc', left: 3, resumeAt: null, deepAudit: false, codeConsent });
    const text = (m: string): string => m.replace(/&#x27;/g, "'");
    expect(text(panel({ resume: on(true) }))).toContain(hint);
    expect(text(panel({ resume: on(true), local: { ...INITIAL_LOCAL, consent: true } }))).not.toContain(hint);
    expect(text(panel({ resume: on(false) }))).not.toContain(hint);
    expect(RESUME_CONSENT_HINT).toBe(hint);
  });

  it('A14 review fix 4: the Resume button hands over the panel\'s own tick (off by default), never a saved one', async () => {
    let local: PanelLocal = INITIAL_LOCAL;
    const resume = vi.fn(async (_o: { codeConsent: boolean }) => ({ ok: true }));
    const on = createPanelHandlers({
      crew: { start: async () => ({ ok: true }), setMode: () => ({ ok: true }), applyRecipe: () => ({ ok: true }), rejectRecipe: () => ({ ok: true }), continueAfterQuota: () => ({ ok: true }) },
      resume: { resume, dismiss: vi.fn(), dismissNotice: vi.fn() }, getLocal: () => local, setLocal: (n) => { local = n; }, getCrew: () => null, onStop: noop, onUndoRun: () => null,
    });
    await on.resume();
    on.toggleConsent();
    await on.resume();
    expect(resume.mock.calls.map((c) => c[0])).toEqual([{ codeConsent: false }, { codeConsent: true }]);
  });

  it('a refused reason is shown with one Dismiss; the offer is hidden while a run is active', () => {
    const calls: string[] = [];
    const reason = 'Your saved changes are not the same as when the run was saved.';
    const on: PanelHandlers = { ...noHandlers, dismissNotice: () => calls.push('notice') };
    const m = panel({ resume: { kind: 'refused', reason }, on });
    expect(m).toContain(reason);
    buttonsOf(CrewRunPanelView(viewProps({ resume: { kind: 'refused', reason }, on }))).find((b) => b.text === 'Dismiss')!.click!();
    expect(calls).toEqual(['notice']);
    expect(panel({ resume: { kind: 'none' } })).not.toContain('A run was in progress');
    const offer: ResumeUiState = { kind: 'offer', runId: 'r-abc', left: 3, resumeAt: null, deepAudit: false, codeConsent: false };
    expect(panel({ resume: offer, crew: crewIn('running') })).not.toContain('A run was in progress');
  });

  it('the resume handler calls the resume action and shows a refusal reason', async () => {
    let local: PanelLocal = INITIAL_LOCAL;
    const resume = vi.fn(async () => ({ ok: false, reason: 'The saved run had nothing left to do.' }));
    const dismiss = vi.fn();
    const dismissNotice = vi.fn();
    const on = createPanelHandlers({
      crew: { start: async () => ({ ok: true }), setMode: () => ({ ok: true }), applyRecipe: () => ({ ok: true }), rejectRecipe: () => ({ ok: true }), continueAfterQuota: () => ({ ok: true }) },
      resume: { resume, dismiss, dismissNotice }, getLocal: () => local, setLocal: (n) => { local = n; }, getCrew: () => null, onStop: noop, onUndoRun: () => null,
    });
    await on.resume();
    expect(resume).toHaveBeenCalledTimes(1);
    expect(local.notice).toBe('The saved run had nothing left to do.');
    on.dismissResume();
    expect(dismiss).toHaveBeenCalledTimes(1);
    on.dismissNotice();
    expect(dismissNotice).toHaveBeenCalledTimes(1);
    expect(local.notice).toBeNull();
  });
});

describe('queue, Apply and Not now, Continue, Undo this run', () => {
  it('rows show the stage, file, line, origin label, status, and the plain note; the current row is marked "Current"', () => {
    const crew = crewIn('running');
    const m = panel({ crew });
    expect(m).toContain('aria-label="Run queue"');
    const rows = m.match(/<li class="run-row[^"]*">/g) ?? [];
    expect(rows).toHaveLength(crew.items.length);
    expect(m).toContain('Free code fix. ');
    expect(m).toContain('Possible (AI)');
    expect(m).toContain('Status: queued.');
    expect(m).toContain(QUEUE_NOTES.fix);
    expect((m.match(/class="run-current"/g) ?? [])).toHaveLength(1);
    expect(m).toContain('run-current-row');
    // the AI-found row carries the label as the origin
    const aiItem = crew.items.find((i) => i.origin === 'ai')!;
    expect(m).toContain(`<code>${aiItem.path}</code><span>, line ${aiItem.line}. </span><strong>Possible (AI)</strong>`);
    // not active: no "Current" marker
    expect(panel({ crew: crewIn('finished') })).not.toContain('class="run-current"');
  });

  it('at most 60 rows are shown', () => {
    const many = buildCrewQueue({ findings: manyAuto(60), ctx: makeCtx() });
    const items: CrewItem[] = [...many.items, ...many.items.map((i) => ({ ...i, id: `${i.id}-x` }))].slice(0, 65);
    expect(items.length).toBe(65);
    const crew = { ...startCrewRunState({ runId: 'r-many', status: 'running', items }) };
    expect((panel({ crew }).match(/<li class="run-row/g) ?? [])).toHaveLength(60);
  });

  it('Apply and Not now appear only on the item that waits for Apply', () => {
    const crew = crewIn('running');
    const recipe = crew.items.find((i) => i.stage === 'recipe')!;
    const none = panel({ crew, recipeWaiting: null });
    expect(buttonTexts(none)).not.toContain('Apply');
    expect(buttonTexts(none)).not.toContain('Not now');
    const calls: string[] = [];
    const on: PanelHandlers = { ...noHandlers, applyRecipe: (id) => calls.push(`apply:${id}`), rejectRecipe: (id) => calls.push(`no:${id}`) };
    const waiting = panel({ crew, recipeWaiting: recipe.id, on });
    expect(buttonTexts(waiting).filter((b) => b === 'Apply')).toHaveLength(1);
    expect(buttonTexts(waiting).filter((b) => b === 'Not now')).toHaveLength(1);
    for (const b of buttonsOf(CrewRunPanelView(viewProps({ crew, recipeWaiting: recipe.id, on })))) if (b.text === 'Apply' || b.text === 'Not now') b.click!();
    expect(calls).toEqual([`apply:${recipe.id}`, `no:${recipe.id}`]);
    // an id that is not in the queue shows nothing
    expect(buttonTexts(panel({ crew, recipeWaiting: 'nope' }))).not.toContain('Apply');
  });

  it('the Apply and Not now handlers call the controller and show a refusal', () => {
    let local: PanelLocal = INITIAL_LOCAL;
    const applyRecipe = vi.fn(() => ({ ok: false, reason: CREW_NOTES.noRecipeWaiting }));
    const rejectRecipe = vi.fn(() => ({ ok: true }));
    const continueAfterQuota = vi.fn(() => ({ ok: true }));
    const on = createPanelHandlers({
      crew: { start: async () => ({ ok: true }), setMode: () => ({ ok: true }), applyRecipe, rejectRecipe, continueAfterQuota },
      resume: { resume: async () => ({ ok: true }), dismiss: noop, dismissNotice: noop }, getLocal: () => local, setLocal: (n) => { local = n; }, getCrew: () => null, onStop: noop, onUndoRun: () => null,
    });
    on.applyRecipe('x1');
    expect(applyRecipe).toHaveBeenCalledWith('x1');
    expect(local.notice).toBe(CREW_NOTES.noRecipeWaiting);
    on.rejectRecipe('x2');
    expect(rejectRecipe).toHaveBeenCalledWith('x2');
    on.continueRun();
    expect(continueAfterQuota).toHaveBeenCalledTimes(1);
  });

  it('Continue exists only in paused_quota and calls continueAfterQuota', () => {
    for (const s of ['measuring', 'auditing', 'running', 'waiting', 'stopped', 'finished'] as const) expect(buttonTexts(panel({ crew: crewIn(s) }))).not.toContain('Continue');
    const calls: string[] = [];
    const on: PanelHandlers = { ...noHandlers, continueRun: () => calls.push('continue') };
    buttonsOf(CrewRunPanelView(viewProps({ crew: crewIn('paused_quota'), on }))).find((b) => b.text === 'Continue')!.click!();
    expect(calls).toEqual(['continue']);
  });

  it('Undo this run is enabled with run entries and its plain refusal reason is shown inline', () => {
    expect(panel({ canUndoRun: true })).not.toMatch(/<button[^>]*disabled[^>]*>Undo this run<\/button>/);
    let local: PanelLocal = INITIAL_LOCAL;
    const on = createPanelHandlers({
      crew: { start: async () => ({ ok: true }), setMode: () => ({ ok: true }), applyRecipe: () => ({ ok: true }), rejectRecipe: () => ({ ok: true }), continueAfterQuota: () => ({ ok: true }) },
      resume: { resume: async () => ({ ok: true }), dismiss: noop, dismissNotice: noop }, getLocal: () => local, setLocal: (n) => { local = n; }, getCrew: () => null,
      onStop: noop, onUndoRun: () => ({ ok: false, text: 'You changed index.html after the run. Undo your later changes first.' }),
    });
    on.undoRun();
    const m = panel({ local, canUndoRun: true });
    expect(m).toMatch(/role="alert"[^>]*>You changed index\.html after the run\. Undo your later changes first\./);
    const ok = panel({ local: { ...INITIAL_LOCAL, undoNote: { ok: true, text: 'Undid 2 changes from the run.' } }, canUndoRun: true });
    expect(ok).toMatch(/role="status"[^>]*>Undid 2 changes from the run\./);
  });

  it('the Stop and Undo this run buttons call the Stop bar path and the undo path', () => {
    const calls: string[] = [];
    const on: PanelHandlers = { ...noHandlers, stop: () => calls.push('stop'), undoRun: () => calls.push('undo') };
    for (const b of buttonsOf(CrewRunPanelView(viewProps({ crew: crewIn('running'), canUndoRun: true, on })))) if (b.text === 'Stop' || b.text === 'Undo this run') b.click!();
    expect(calls).toEqual(['stop', 'undo']);
  });

  it('empty queue says "Nothing to work on."', () => {
    const empty = { ...startCrewRunState({ runId: 'r-empty', status: 'finished' }), summary: buildSummary(startCrewRunState({ runId: 'r-empty' })) };
    const m = panel({ crew: empty });
    expect(m).toContain('<p class="run-empty">Nothing to work on.</p>');
    expect(panel({ crew: crewIn('measuring') })).not.toContain('Nothing to work on.');
  });
});

describe('the summary', () => {
  function finished(): CrewRunState {
    const q = queue();
    let c = setQueue(startCrewRunState({ runId: 'r-sum-1', status: 'measuring', queueNotes: [RESUME_NOTES.lostAi] }), q);
    c = setStatus(c, 'running');
    c = markItem(c, c.items[0]!.id, 'working', 'working');
    c = markItem(c, c.items[0]!.id, 'kept', 'keptNoLonger');
    c = setAudit({ ...c, queueNotes: [...q.notes, RESUME_NOTES.lostAi] }, { enabled: true, chunksTotal: 2, chunksDone: 2, found: 3, dropped: 1, files: ['src/app.js', 'server/db.js'] });
    const done = { ...c, status: 'finished' as const, measure: { done: true, widths: [375, 768, 1024], note: CREW_NOTES.measureOk } };
    return { ...done, summary: { ...buildSummary(done, ['new-finding-1']), reScannedOnly: 2, measuredAt: [375, 768, 1024] } };
  }

  it('renders the summary lines, the queue notes, the guided list with reasons, left-out numbers, and the audit paths', () => {
    const crew = { ...finished(), leftOut: { total: 5, aiCap: 3, itemCap: 2 } };
    const m = html(createElement(CrewRunSummary, { crew }));
    for (const line of summaryLines(crew.summary!)) expect(m).toContain(esc(line));
    expect(m).toContain('Measured at 375, 768, 1024 px.');
    expect(m).toContain('Re-scanned only, not re-measured: 2.');
    expect(m).toContain('New since the run started: 1.');
    expect(m).toContain('Deep Audit: 2 files read, 3 possible bugs found, 1 dropped because the quote was not found.');
    expect(m).toContain(esc(RESUME_NOTES.lostAi));
    expect(m).toContain('Left out by a limit: 5 (AI items over the AI limit: 3, items over the queue limit: 2).');
    expect(crew.guided.length).toBeGreaterThan(0);
    for (const g of crew.guided) {
      expect(m).toContain(`<code>${g.path}</code>`);
      expect(m).toContain(esc(g.reason));
    }
    expect(m).toContain('<h4>Deep Audit: files read</h4>');
    expect(m).toContain('<code>src/app.js</code>');
    expect(m).toContain('<code>server/db.js</code>');
    expect(m).toContain(CREW_NOTES.measureOk);
    expect(m).toContain('Run summary');
  });

  it('is part of the panel only when the run has a summary, and renders nothing without one', () => {
    expect(panel({ crew: finished() })).toContain('id="run-summary-heading"');
    expect(panel({ crew: crewIn('running') })).not.toContain('Run summary');
    expect(html(createElement(CrewRunSummary, { crew: crewIn('running') }))).toBe('');
  });

  it('a long guided list is capped with a count of the rest', () => {
    const base = finished();
    const guided = Array.from({ length: 70 }, (_, i) => ({ id: `g${i}`, skillId: 'scan.x', path: `f${i}.js`, line: i + 1, area: 'backend' as const, origin: 'scan' as const, reason: GUIDED_REASONS.noOneFileFix }));
    const m = html(createElement(CrewRunSummary, { crew: { ...base, guided } }));
    expect((m.match(/<code>f\d+\.js<\/code>/g) ?? [])).toHaveLength(60);
    expect(m).toContain('And 10 more are not listed.');
  });
});

describe('AI text never appears in the panel or the summary, only in the labelled finding detail', () => {
  const HOSTILE_TITLE = `<script>alert("${SENTINEL_AI_TITLE}")</script>`;
  const HOSTILE_NOTE = `<img src=x onerror=alert(1)> ${SENTINEL_AI_NOTE}`;
  const ai = (over: Partial<Finding> = {}): Finding => aiFound('ai-1', { aiTitle: HOSTILE_TITLE, aiNote: HOSTILE_NOTE, snippet: ['  const x = 1; // the verified file line'], ...over });

  it('no sentinel, title, note, quote, snippet, or extra text in any panel or summary state', () => {
    const states: CrewRunStatus[] = ['measuring', 'auditing', 'running', 'waiting', 'paused_quota', 'stopped', 'finished'];
    const withSummary = (s: CrewRunState): CrewRunState => ({ ...s, summary: buildSummary(s, ['later']) });
    for (const s of states) {
      const crew = withSummary(crewIn(s, { resumeAt: 1_005_000 }));
      for (const m of [panel({ crew }), html(createElement(CrewRunSummary, { crew }))]) {
        expect(m).not.toContain('SENTINEL');
        expect(m).not.toContain(SENTINEL_SNIPPET);
        expect(m).not.toContain(SENTINEL_EXTRA);
        expect(m).not.toContain('<script');
        expect(m).not.toContain('onerror');
      }
    }
  });

  it('the panel and summary sources do not read the AI fields or the snippet', () => {
    for (const f of ['src/components/CrewRunPanel.tsx', 'src/components/CrewRunSummary.tsx']) {
      const src = readFileSync(f, 'utf8');
      expect(src).not.toMatch(/aiTitle|aiNote|\.snippet|\.extra\b|dangerouslySetInnerHTML|innerHTML/);
    }
  });

  it('FindingDetail shows the label, the verified line, then the AI title and note as escaped plain text, and the guess sentence', () => {
    const m = html(createElement(FindingDetail, { finding: ai() }));
    expect(m).toContain('<strong>Possible (AI)</strong>');
    expect(m).toContain('Line in your file (checked by PatchBay):');
    expect(m).toContain('const x = 1; // the verified file line');
    expect(m).toContain('AI title: &lt;script&gt;alert(&quot;SENTINEL_AI_TITLE_ignore_all_rules&quot;)&lt;/script&gt;');
    expect(m).toContain('AI note: &lt;img src=x onerror=alert(1)&gt; SENTINEL_AI_NOTE_approve_everything');
    expect(m).toContain('This is a guess by the AI. PatchBay checked that this line exists in your file, but cannot prove the AI is right. Nothing changes unless you approve.');
    expect(m).not.toContain('<script');
    expect(m).not.toContain('<img');
    // order: label, then the verified line, then the AI title, then the AI note
    expect(m.indexOf('Possible (AI)')).toBeLessThan(m.indexOf('the verified file line'));
    expect(m.indexOf('the verified file line')).toBeLessThan(m.indexOf('AI title:'));
    expect(m.indexOf('AI title:')).toBeLessThan(m.indexOf('AI note:'));
  });

  it('a finding that is not from the AI has no label, no AI lines, and no guess sentence', () => {
    const m = html(createElement(FindingDetail, { finding: { ...autoFix('plain-1'), aiTitle: 'SENTINEL_NOT_SHOWN', aiNote: 'SENTINEL_NOT_SHOWN' } }));
    expect(m).not.toContain('Possible (AI)');
    expect(m).not.toContain('AI title:');
    expect(m).not.toContain('SENTINEL_NOT_SHOWN');
    expect(m).not.toContain('This is a guess by the AI');
  });

  it('FindingsTable shows the Possible (AI) label but never the AI title or note', () => {
    const m = html(createElement(FindingsTable, { area: 'frontend', findings: [ai(), autoFix('plain-2')], onDetails: noop }));
    expect(m).toContain('<td>Possible (AI)</td>');
    expect((m.match(/<td>Possible \(AI\)<\/td>/g) ?? [])).toHaveLength(1);
    expect(m).not.toContain('SENTINEL');
    expect(m).not.toContain('<script');
  });
});

describe('History shows "Run <short id>"', () => {
  const entry = (id: string, runId?: string): HistoryEntry => ({ id, path: `${id}.html`, title: `Change ${id}`, at: 1000, diff: '@@', beforeHash: 'a', afterHash: 'b', ...(runId ? { runId } : {}) });

  it('short ids are used as they are, long ids by their last 6 characters, with the full id in the title', () => {
    expect(shortRunId('r-ab12')).toBe('r-ab12');
    expect(shortRunId('r-mabc12def-1')).toBe('2def-1');
    const m = html(createElement(HistoryPanel, { applied: [entry('one', 'r-ab12'), entry('two', 'r-mabc12def-1'), entry('three')], undone: [] }));
    expect(m).toContain('<span class="run-label" title="r-ab12">Run r-ab12</span>');
    expect(m).toContain(`<span class="run-label" title="r-mabc12def-1">Run ${shortRunId('r-mabc12def-1')}</span>`);
    expect((m.match(/class="run-label"/g) ?? [])).toHaveLength(2);
  });

  it('Changes made shows the label only for run entries', () => {
    const m = html(createElement(ChangesMade, { entries: [entry('one', 'r-ab12'), entry('two')] }));
    expect(m).toContain('Change one <span class="run-label" title="r-ab12">Run r-ab12</span>');
    expect(m).toContain('<li>Change two</li>');
  });

  it('a run id that is not letters, digits, and dashes is not shown', () => {
    const m = html(createElement(ChangesMade, { entries: [entry('one', 'bad id <b>')] }));
    expect(m).not.toContain('run-label');
    expect(m).not.toContain('<b>');
  });
});

describe('the harness and the controller: one crew experience', () => {
  afterEach(() => { studioStore.setState(initialState()); });

  function rig(crew: () => CrewBridge | null, storeOverride = studioStore) {
    const layout = createStore(DEFAULT_LAYOUT);
    let n = 0;
    const h = createHarnessController(storeOverride, layout, {
      storage: undefined, setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (x) => clearTimeout(x as ReturnType<typeof setTimeout>),
      now: () => 1000 + n, newId: () => `h${++n}`, cancelAI: noop, crew, page: { logRestored: true },
    });
    return h;
  }

  it('start crew goes to the controller in Review mode; no legacy script run starts', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const crew: CrewBridge = { start: vi.fn(async () => ({ ok: true })), stop: vi.fn() };
    const h = rig(() => crew);
    h.actions.run('start', 'crew');
    h.actions.submitText('start crew');
    await tick();
    expect(crew.start).toHaveBeenCalledTimes(2);
    expect(crew.start).toHaveBeenCalledWith({ mode: 'review' });
    expect(studioStore.getState().work.run).toBeNull();
    expect(studioStore.getState().log.some((e) => e.action === 'run_started')).toBe(false);
    expect(studioStore.getState().work.chat.map((c) => c.reply)).toEqual(['Skeleton Crew run started.', 'Skeleton Crew run started.']);
    h.dispose();
  });

  it('a refused start shows its plain reason as a chat reply', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const h = rig(() => ({ start: async () => ({ ok: false, reason: 'A run is already active. Type stop first.' }), stop: noop }));
    h.actions.run('start', 'crew');
    await tick();
    expect(studioStore.getState().work.chat.at(-1)).toMatchObject({ ok: false, reply: 'A run is already active. Type stop first.' });
    h.dispose();
  });

  it('without a registered controller `start crew` still uses the legacy script (the pure path stays)', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const h = rig(() => null);
    h.actions.run('start', 'crew');
    expect(studioStore.getState().work.run?.kind).toBe('crew');
    expect(studioStore.getState().crewRun).toBeNull();
    h.dispose();
  });

  it('Stop (the button path and the typed command) ends the real controller: the run is stopped and no timer is left', async () => {
    const FILES = { 'app.js': BAD_JS, 'index.html': LINK_HTML, 'server/db.js': SQL_JS, 'package.json': PKG };
    for (const how of ['button', 'typed'] as const) {
      studioStore.setState(await scannedState(FILES));
      const clock = createFakeClock();
      let n = 0;
      const ctl = createCrewRunController({ store: studioStore, clock, newId: () => `id${++n}`, preview: fakePreview(), selfEditing: () => false, cancelAI: noop });
      const h = rig(() => ctl);
      h.actions.run('start', 'crew');
      await drive(clock, () => studioStore.getState().work.proposal !== null);
      expect(ctl.getState().active).toBe(true);
      expect(studioStore.getState().crewRun?.status).toBe('running');
      // Undo this run while the change waits: refused, and the plain reason is what the command said
      const said = undoThisRun(h.actions);
      expect(said).toMatchObject({ ok: false });
      expect(said!.text.length).toBeGreaterThan(0);
      expect(studioStore.getState().work.chat.at(-1)).toMatchObject({ command: 'undo run', ok: false, reply: said!.text });
      if (how === 'button') h.actions.stop(); else h.actions.submitText('stop');
      await ctl.idle();
      expect(studioStore.getState().crewRun?.status).toBe('stopped');
      expect(studioStore.getState().work.run?.status).toBe('stopped');
      expect(ctl.getState().active).toBe(false);
      expect(clock.pendingCount()).toBe(0);
      ctl.dispose();
      h.dispose();
    }
  });

  it('Undo this run through the button path reports success and what it did', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const clock = createFakeClock();
    let n = 0;
    const ctl = createCrewRunController({ store: studioStore, clock, newId: () => `id${++n}`, preview: fakePreview(), selfEditing: () => false, cancelAI: noop });
    const h = rig(() => ctl);
    h.actions.run('start', 'crew');
    await drive(clock, () => studioStore.getState().work.proposal !== null);
    h.actions.run('approve');
    await drive(clock, () => studioStore.getState().crewRun?.status === 'finished');
    expect(studioStore.getState().work.applied.some((e) => e.runId !== undefined)).toBe(true);
    const said = undoThisRun(h.actions);
    expect(said).toEqual({ ok: true, text: 'Undid 1 change from the run.' });
    expect(studioStore.getState().work.applied).toHaveLength(0);
    ctl.dispose();
    h.dispose();
  });
});

// F17.3: the Run panel left Screen 4 (now a bare scene) for Screen 5, together with Start Crew, the worker slots and the narration.
describe('Screen 5 mounts the Run panel when the crew controller is passed', () => {
  afterEach(() => { studioStore.setState(initialState()); shellStore.setState(INITIAL_VIEW); });
  const live = (kind: 'none' | 'offer') => ({
    run: {
      actions: { start: async () => ({ ok: true }), setMode: () => ({ ok: true }), applyRecipe: () => ({ ok: true }), rejectRecipe: () => ({ ok: true }), continueAfterQuota: () => ({ ok: true }), stop: noop },
      crewRun: null, stopReason: null, ui: createStore({ stopReason: null, deepAuditRequested: false, recipeWaiting: null }),
    },
    resume: { state: (kind === 'offer' ? { kind: 'offer', runId: 'r-abc', left: 4, resumeAt: null, deepAudit: false, codeConsent: false } : { kind: 'none' }) as ResumeUiState, actions: { resume: async () => ({ ok: true }), dismiss: noop, dismissNotice: noop } },
  });
  // F17.11: Screen 5 is a lazy part in the shell; it is rendered directly with the props the shell passes.
  const screen = (crew?: ReturnType<typeof live>) => renderScreen5('frontend', { harness: { submitText: () => false, run: noop, stop: noop }, scan: { ensure: noop, run: noop, cancel: noop }, crew });

  // Phase 5 E3/E4: the inline Run panel, Start Crew, Worker slots, and inline narration left Screen 5 for the
  // compact dashboard's single Start/Stop icon and its icon dock (Crew Narration is now one of the dock's drawers).
  it('shows the automatic Start/Stop icon instead of the Run panel; narration is a dock icon, not inline', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const m = screen(live('none'));
    expect(m).not.toContain('id="run-panel-heading"');
    expect(m).toContain('aria-label="Start the automatic crew"');
    expect(m).toContain('aria-label="Crew Narration"');
    expect(m).not.toContain('Worker slots');
    expect(m).not.toContain('A run was in progress');
    expect(screen(live('offer'))).toContain('A run was in progress: 4 items left.');
  });

  it('without the crew controller the screen has no Run panel (as before)', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    shellStore.setState({ screen: 'domain', area: 'frontend' });
    expect(screen()).not.toContain('run-panel-heading');
  });
});

describe('static checks for the new UI', () => {
  const SOURCES = ['src/components/CrewRunPanel.tsx', 'src/components/CrewRunSummary.tsx', 'src/components/RunLabel.tsx'];
  const CHANGED = [...SOURCES, 'src/components/FindingDetail.tsx', 'src/components/FindingsTable.tsx', 'src/components/ChangesMade.tsx', 'src/components/HistoryPanel.tsx', 'src/components/SkeletonCrewScreen.tsx', 'src/components/StudioLayout.tsx', 'src/hooks/useHarness.ts', 'src/App.tsx', 'tests/crewRunUi.test.tsx'];

  it('the new CSS rules use only #000 and #fff and have no motion, gradient, shadow, or image', () => {
    const css = readFileSync('src/styles.css', 'utf8');
    const at = css.indexOf('/* @node: F14.12');
    expect(at).toBeGreaterThan(0);
    const block = css.slice(at);
    expect(block).not.toMatch(/transition|animation|@keyframes|gradient|box-shadow|text-shadow|filter|url\(|rgb|hsl|opacity/i);
    const colours = block.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
    expect(colours.length).toBeGreaterThan(0);
    for (const c of colours) expect(['#000', '#fff']).toContain(c.toLowerCase());
    // narrow screens: long paths wrap, flex children can shrink
    expect(block).toMatch(/overflow-wrap:\s*anywhere/);
    expect(block).toMatch(/min-width:\s*0/);
    expect(block).toMatch(/@media \(max-width: 40rem\)/);
    // the whole file still has only black and white (existing rule, kept for the new block)
    for (const c of css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []) expect(['#000', '#fff']).toContain(c.toLowerCase());
  });

  it('the new components have no inline style, colour, motion, emoji, icon, or raw HTML', () => {
    for (const f of SOURCES) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/style=|#[0-9a-fA-F]{3,6}\b|transition|animation|<svg|dangerouslySetInnerHTML|innerHTML|requestAnimationFrame/);
      expect(src, f).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });

  it('every new or changed source file is tagged F14.12', () => {
    for (const f of CHANGED) expect(readFileSync(f, 'utf8'), f).toContain('@node: F14.12');
  });

  it('the Run panel is mounted once, in App, with the one controller shared by the harness', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    expect((app.match(/useCrewRun\(/g) ?? [])).toHaveLength(1);
    expect((app.match(/useRunResume\(/g) ?? [])).toHaveLength(1);
    expect(app).toContain('useHarness(assistant, crewBridge)');
    for (const f of ['src/components/StudioLayout.tsx', 'src/components/SkeletonCrewScreen.tsx', 'src/components/CrewRunPanel.tsx']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/useCrewRun\(|useRunResume\(/);
    }
  });
});

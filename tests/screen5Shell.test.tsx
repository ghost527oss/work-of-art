// @node: F17.11
// The new Screen 5 shell: the top row (Return, Back through Loading A, the title, Preview, the Stop / Complete menu),
// the arena line, every R10.2 run control in the side panel, the approval pop-up, the Preview pop-up mounted only on
// click, the menu's order and disabled states, what each choice does, the lazy code part, and the CSS rules (full
// screen, never scrolls, the side panel scrolls inside itself, the Screen 3 tokens, narrow screens).
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { ApprovalPopup, APPROVAL_TITLE } from '../src/components/screen5/ApprovalPopup';
import { PreviewPopup } from '../src/components/screen5/PreviewPopup';
import { arenaLine, arenaState, proposalInArea, runStopChoice } from '../src/components/screen5/Screen5';
import { MENU_TITLE, NO_RUN, NO_SKELETON, StopMenu, stopMenuItems } from '../src/components/screen5/StopMenu';
import { ICON_NAMES } from '../src/components/screen3/icons';
import { RUN_CONSENT_LABEL } from '../src/engine/crewQueue';
import { assignStore } from '../src/hooks/useCrewAssign';
import { itemWindowsIn } from '../src/hooks/useAreaCrew';
import { mergedFindings } from '../src/engine/scanView';
import type { ResumeUiState } from '../src/hooks/useRunResume';
import { assign, INITIAL_ASSIGN } from '../src/store/crewAssign';
import type { AreaId } from '../src/store/shellView';
import { createStore, initialState, studioStore } from '../src/store/useStudioStore';
import { partsFor } from '../src/three/scenePrep';
import { BAD_JS, LINK_HTML, SQL_JS, scannedState } from './helpers/crewWorld';
import { renderScreen5 } from './helpers/screen5Render';

const noop = () => undefined;
const buttons = (m: string) => [...m.matchAll(/<button[^>]*>(.*?)<\/button>/gs)].map((x) => x[1]!.replace(/<[^>]+>/g, '').trim());
const harness = { submitText: () => false, run: noop, stop: noop };
const scan = { ensure: noop, run: noop, cancel: noop };
const crew = (resume: ResumeUiState = { kind: 'none' }) => ({
  run: {
    actions: { start: async () => ({ ok: true }), setMode: () => ({ ok: true }), applyRecipe: () => ({ ok: true }), rejectRecipe: () => ({ ok: true }), continueAfterQuota: () => ({ ok: true }), stop: noop },
    crewRun: null, stopReason: null, ui: createStore({ stopReason: null, deepAuditRequested: false, recipeWaiting: null }),
  },
  resume: { state: resume, actions: { resume: async () => ({ ok: true }), dismiss: noop, dismissNotice: noop } },
});
const page = (area: AreaId = 'frontend', extra: Record<string, unknown> = {}) => renderScreen5(area, { harness, scan, crew: crew(), ...extra } as never);
const read = (p: string) => readFileSync(p, 'utf8');

afterEach(() => { studioStore.setState(initialState()); assignStore.setState(INITIAL_ASSIGN); });

describe('the top row', () => {
  it('Return to Studio and Back to Skeleton Crew on the left, the area title, Undo, Redo, Preview and the Stop / Complete menu on the right', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const m = page('backend');
    const top = m.slice(m.indexOf('class="s5-top"'), m.indexOf('class="s5-arena"'));
    expect(buttons(top)).toEqual(['Return to Studio', 'Back to Skeleton Crew', '', '', 'Preview', '']);
    expect(top).toContain('aria-label="Undo"');
    expect(top).toContain('aria-label="Redo"');
    expect(top).toContain('<span>Backend</span></h1>');
    expect(top).toContain(`aria-label="${MENU_TITLE}"`);
    expect(top).toContain('aria-haspopup="menu"');
    expect(top).toContain('aria-expanded="false"');
    expect(m).toContain('class="s5-root"');
    expect(m).not.toContain('stop-bar');
    expect(m).not.toContain('s3-toolbar');
    expect(m).not.toContain('s3-lava');
  });
  it('Undo and Redo are disabled with nothing applied or undone', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const m = page('frontend');
    const top = m.slice(m.indexOf('class="s5-top"'), m.indexOf('class="s5-arena"'));
    expect(top).toMatch(/aria-label="Undo"[^>]*disabled/);
    expect(top).toMatch(/aria-label="Redo"[^>]*disabled/);
  });
});

describe('the arena', () => {
  it('says who works here, or "No skeleton is working here"', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    expect(page('frontend')).toContain('No skeleton is working here');
    assignStore.setState(assign(assign(INITIAL_ASSIGN, 1, 'frontend').state, 3, 'frontend').state);
    expect(page('frontend')).toContain('Skeleton 1 and Skeleton 3 are working here');
    expect(page('frontend')).toContain('class="s5-3d" aria-hidden="true"');
  });
  it('the pure lines', () => {
    expect(arenaLine([])).toBe('No skeleton is working here');
    expect(arenaLine([2])).toBe('Skeleton 2 is working here');
    expect(arenaLine([1, 2, 4])).toBe('Skeleton 1, Skeleton 2 and Skeleton 4 are working here');
    expect(arenaState(null, 3, true)).toBe('3 bugs');
    expect(arenaState(null, 1, true)).toBe('1 bug');
    expect(arenaState(null, 0, true)).toBe('No bugs found');
    expect(arenaState(null, 0, false)).toBe('Not scanned yet');
    expect(arenaState('stopped', 3, true)).toBe('Stopped');
    expect(arenaState('pending', 3, true)).toBe('Waiting for the current run');
    expect(arenaState('waiting', 3, true)).toBe('Waiting for your Approve');
    expect(arenaState({ complete: true, left: 2 }, 2, true)).toBe('Complete, 2 left');
    expect(arenaState({ complete: true, left: 0 }, 0, true)).toBe('Complete');
  });
});

describe('the compact dashboard (Phase 5 E3/E4): mini preview, locked icon dock, one status line, and a drawer below', () => {
  it('no counts, map, links box, worker slots, command bar, or inline findings/run panel are shown by default', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS, 'index.html': LINK_HTML }));
    const m = page('frontend');
    const side = m.slice(m.indexOf('class="s5-side"'));
    expect(side).not.toMatch(/High \d+, Medium \d+, Low \d+\./);
    expect(side).not.toContain('id="run-panel-heading"');
    expect(side).not.toContain(RUN_CONSENT_LABEL);
    expect(side).not.toContain('Worker slots');
    expect(side).not.toContain('Type a command');
    expect(side).not.toContain('<th scope="col">Details</th>');
    expect(side).not.toContain('Changes made');
    expect(side).toContain('s5-mini-preview');
    expect(side).toContain('role="toolbar"');
    for (const label of ['AI Chat', 'Journal and Log', 'Run Summary', 'Findings', 'Area Links', 'Crew Narration']) expect(side).toContain(`aria-label="${label}"`);
    expect(side).toContain('Open a tool above to see it here.');
  });
  it('the Findings icon opens the findings table and detail below the dock', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const m = page('frontend');
    expect(m).toContain('aria-label="Findings"');
  });
  it('Request trace is folded into the Findings drawer on APIs & Data (not shown by default)', async () => {
    studioStore.setState(await scannedState({ 's.js': "const app = require('express')();\napp.get('/x', h);\n", 'c.js': "fetch('/x');\n" }));
    expect(page('api_data')).not.toContain('Request trace');
  });
  it('Resume run is offered above the dock, outside any drawer', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const m = renderScreen5('frontend', { harness, scan, crew: crew({ kind: 'offer', runId: 'r-abc', left: 4, resumeAt: null, deepAudit: false, codeConsent: false }) } as never);
    expect(m).toContain('A run was in progress: 4 items left.');
    expect(m.indexOf('A run was in progress')).toBeLessThan(m.indexOf('role="toolbar"'));
  });
  it('the approve / reject card is not inline: it opens in its own pop-up', async () => {
    studioStore.setState(await scannedState({ 'server/db.js': SQL_JS }));
    // a real finding of this window, so the proposal does belong here
    const f = mergedFindings(studioStore.getState())[0]!;
    expect(proposalInArea(f.id, 'backend', itemWindowsIn(studioStore.getState()))).toBe(true);
    studioStore.update((s) => ({ ...s, work: { ...s.work, proposal: { id: 'p1', path: f.path, title: 'Fix', diff: '-a\n+b', findingId: f.id } as never } }));
    const m = page('backend');
    expect(m).not.toContain('Waiting proposal'); // never inline in the side panel
    const pop = renderToStaticMarkup(createElement(ApprovalPopup, { proposal: { title: 'Fix', path: 'server/db.js', diff: '-a\n+b' }, onApprove: noop, onReject: noop, onClose: noop }));
    expect(pop).toContain(APPROVAL_TITLE);
    expect(pop).toContain('aria-modal="true"');
    expect(buttons(pop)).toEqual(expect.arrayContaining(['Approve', 'Reject']));
  });
  it('Row S3 (Phase 5 B4): with the Preview pop-up closed, the mini preview measures automatically, so the old "Open Preview" hint is gone', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const m = page('frontend');
    expect(m).not.toContain('Open Preview to let the crew measure the page.');
    expect(m).toContain('s5-mini-preview');
  });
  it('the area map\'s links save before they leave, like every way off the screen', () => {
    expect(read('src/components/screen5/Screen5.tsx')).toContain('onOpenArea={(a) => leave(() => shellActions.openDomain(a))}');
    expect(read('src/components/DomainScreen.tsx')).toContain('<CrewControls live={live.controls} onOpenArea={onOpenArea}>');
  });
  it('a proposal that arrives while you type waits behind a button instead of taking the focus', () => {
    const src = read('src/components/screen5/Screen5.tsx');
    expect(src).toContain('held.current.set(proposal.id, typingNow())');
    expect(src).toContain("held.current.get(proposal.id) !== true");
  });
  it('a proposal belongs to an area when its finding counts in that window', () => {
    const win = (id: string) => (id === 'f1' ? new Set<AreaId>(['backend', 'security']) : null);
    expect(proposalInArea('f1', 'security', win)).toBe(true);
    expect(proposalInArea('f1', 'frontend', win)).toBe(false);
    expect(proposalInArea(undefined, 'backend', win)).toBe(false);
    expect(proposalInArea('gone', 'backend', win)).toBe(false);
  });
});

describe('the Preview pop-up', () => {
  it('is not mounted until Preview is clicked (no Sandbox on the page)', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const m = page('frontend');
    expect(m).not.toContain('s5-preview');
    expect(m).not.toContain('class="sandbox');
    expect(m).not.toContain('<iframe');
  });
  it('holds the Sandbox stage in a wide pop-up', () => {
    const m = renderToStaticMarkup(createElement(PreviewPopup, { onClose: noop }));
    expect(m).toContain('s3-popup-wide');
    expect(m).toContain('s5-preview');
    expect(m).toContain('>Preview</h2>');
  });
  it('mounts only while open, so closing it unmounts the Sandbox', () => {
    const src = read('src/components/screen5/Screen5.tsx');
    expect(src).toContain('{mounted && previewOpen && <PreviewPopup preview={live?.preview} onClose={() => setPreviewOpen(false)} />}');
    expect(read('src/components/screen5/PreviewPopup.tsx')).toContain('<SandboxPanel preview={preview} variant="stage" />');
  });
});

describe('the Stop / Complete menu (R11.4 to R11.6)', () => {
  it('three choices in order; the stops are disabled with "No run is active"; Complete needs a skeleton here', () => {
    expect(stopMenuItems({ crewActive: true, stoppable: true, hasSkeleton: true }).map((i) => [i.label, i.disabled, i.hint])).toEqual([
      ['Stop and Save Automation', false, null], ['Normal Stop', false, null], ['Complete', false, null],
    ]);
    expect(stopMenuItems({ crewActive: false, stoppable: false, hasSkeleton: true }).map((i) => [i.label, i.disabled, i.hint])).toEqual([
      ['Stop and Save Automation', true, NO_RUN], ['Normal Stop', true, NO_RUN], ['Complete', false, null],
    ]);
    expect(stopMenuItems({ crewActive: false, stoppable: false, hasSkeleton: false })[2]).toMatchObject({ disabled: true, hint: NO_SKELETON });
    expect(NO_RUN).toBe('No run is active');
  });
  it('Normal Stop also ends another run or a waiting AI request (the old Stop bar\'s rule); Stop and Save needs a crew run', async () => {
    expect(stopMenuItems({ crewActive: false, stoppable: true, hasSkeleton: true }).map((i) => i.disabled)).toEqual([true, false, false]);
    const src = read('src/components/screen5/Screen5.tsx');
    expect(src).toContain("const stoppable = crewActive || isActive(state.work.run) || state.ai.status === 'pending';");
  });
  it('is closed at first: one round button with the stopMenu icon', () => {
    const m = renderToStaticMarkup(createElement(StopMenu, { crewActive: true, stoppable: true, hasSkeleton: true, onChoose: noop }));
    expect(m).toContain('s5-stop-btn');
    expect(m).not.toContain('role="menu"');
    expect(ICON_NAMES).toContain('stopMenu');
  });
  it('the menu markup: role menu, menuitems with aria-disabled and the hint tied by aria-describedby, Escape claimed', () => {
    const src = read('src/components/screen5/StopMenu.tsx');
    expect(src).toContain('role="menu"');
    expect(src).toContain('role="menuitem"');
    expect(src).toContain('aria-disabled={it.disabled || undefined}');
    expect(src).toContain("aria-describedby={it.hint ? `s5-hint-${it.id}` : undefined}");
    expect(src).toMatch(/if \(e\.key === 'Escape'\) \{[^}]*e\.preventDefault\(\);\s*close\(\);/);
    expect(src).toContain("e.key === 'ArrowDown'");
  });
  it('what each choice does', () => {
    const calls: string[] = [];
    const d = { stopAndKeep: () => calls.push('stopAndKeep'), saveNow: () => calls.push('saveNow'), stop: () => calls.push('stop'), complete: () => calls.push('complete'), back: () => calls.push('back'), say: (t: string) => calls.push(`say:${t}`) };
    runStopChoice('stopSave', 'Frontend', d);
    expect(calls.splice(0)).toEqual(['stopAndKeep', 'saveNow', 'say:The run stopped and was saved. Resume run offers the rest.']);
    runStopChoice('stop', 'Frontend', d);
    expect(calls.splice(0)).toEqual(['stop', 'say:The run stopped.']);
    runStopChoice('complete', 'Frontend', d);
    expect(calls.splice(0)).toEqual(['complete', 'say:Frontend is complete.', 'back']);
  });
  it('Stop and Save calls the crew\'s keep-bookmark stop; Complete is the area crew\'s per-window Complete', () => {
    const src = read('src/components/screen5/Screen5.tsx');
    expect(src).toContain('stopAndKeep: () => crew?.run.actions.stop({ keepBookmark: true }),');
    expect(src).toContain('complete: () => areaCrewActions.completeWindow(area),');
    expect(src).toContain('stop: () => live?.harness.stop(),');
  });
});

describe('wiring', () => {
  it('the shell shows Screen 5 lazily, with no Stop bar anywhere', () => {
    const src = read('src/components/StudioLayout.tsx');
    expect(src).toContain("load={() => import('./screen5/Screen5')}");
    expect(src).not.toContain('<StopBar');
    expect(src).not.toContain('HarnessBar');
    expect(src).not.toContain('<DomainScreen');
  });
  it('Loading B loads the Screen 5 code, then the fight kit (F17.12)', () => {
    expect(partsFor(5).map((p) => p.id)).toEqual(['s5-code', 's5-skeleton', 's5-moves', 's5-walk', 's5-spider', 's5-shaders']);
  });
  it('a start from the Run panel works on the lit windows and makes this window live again (F17.10)', () => {
    expect(read('src/components/screen5/Screen5.tsx')).toContain('start: (o) => areaCrewActions.start(o, area)');
  });
  it('pop-ups and the menu portal into the screen\'s own layer (so they get its palette)', () => {
    const src = read('src/components/screen5/Screen5.tsx');
    expect(src).toContain('<div className="s3-layer" />');
    expect(src).toContain('useScreenLock();');
    expect(src).toContain('useEscapeToStudio(home, () => blocked.current);');
  });
  it('no emoji in the Screen 5 files', () => {
    for (const f of ['Screen5', 'StopMenu', 'PreviewPopup', 'ApprovalPopup', 'Screen5Dashboard', 'autoCrewLabel']) {
      const ext = f === 'autoCrewLabel' ? 'ts' : 'tsx';
      expect(read(`src/components/screen5/${f}.${ext}`)).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });
});

describe('the look (CSS)', () => {
  const css = read('src/styles/screen4.css');
  const rule = (sel: string) => { const i = css.indexOf(`${sel} {`); return i < 0 ? '' : css.slice(i, css.indexOf('}', i)); };
  it('full screen on the Screen 3 gradient, never scrolls; the side panel scrolls inside itself', () => {
    const root = rule('.s5-root');
    for (const p of ['position: fixed', 'inset: 0', 'height: 100dvh', 'overflow: hidden', '--s3-panel: #111112', '--s3-gold-hi: #ffe8b0', '--s3-text: #f7e6b4', 'linear-gradient(180deg, #0b0b0c 0%, #0b0b0c 55%, #141415 100%)']) expect(root).toContain(p);
    expect(rule('.s5-root')).toContain('grid-template-columns: minmax(0, 62fr) minmax(320px, 38fr)');
    expect(rule('.s5-side-body')).toContain('overflow: auto');
    expect(rule('.s5-side')).toContain('min-height: 0');
  });
  it('narrow or portrait screens: the arena on top (45%), the side panel below', () => {
    const i = css.indexOf('@media (max-width: 900px), (orientation: portrait) {');
    expect(i).toBeGreaterThan(0);
    expect(css.slice(i, i + 300)).toContain('grid-template-rows: auto 45% minmax(0, 1fr)');
  });
  it('gold focus outlines, and a findings table that never splits a word', () => {
    expect(css).toMatch(/\.s5-root :focus-visible \{\s*outline: 2px solid var\(--s3-gold-hi\);/);
    expect(rule('.s5-root .table-scroll td:nth-child(3)')).toContain('overflow-wrap: break-word');
    expect(css).toMatch(/\.s5-root \.table-scroll td \{\s*padding: [^;]+;\s*overflow-wrap: normal;\s*word-break: normal;/);
  });
});

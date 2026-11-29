// @node: F13.7
// The Design upgrade choice in the Run panel: plain text and a select, black and white, no template colour on PatchBay's own screens.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { DesignUpgradePick, DESIGN_TEXT } from '../src/components/DesignUpgradePick';
import { createPanelHandlers, INITIAL_LOCAL, type PanelHandlerDeps, type PanelLocal } from '../src/components/CrewRunPanel';
import { TEMPLATE_IDS } from '../src/config/knowledgeLimits';
import { RunBookmarkSchema } from '../src/store/runStorage';
import { cardsForSkill, scanSkillById } from '../src/skillbook';
import { TEMPLATES } from '../src/skillbook/templates/templates';

const html = (e: React.ReactElement): string => renderToStaticMarkup(e);
const pick = (over: Partial<React.ComponentProps<typeof DesignUpgradePick>> = {}) => html(createElement(DesignUpgradePick, { value: '', disabled: false, consent: true, onChange: () => undefined, ...over }));

describe('DesignUpgradePick', () => {
  it('lists None and the ten templates with their mood, as plain options', () => {
    const out = pick();
    expect(out).toContain(`<option value="" selected="">${DESIGN_TEXT.none}</option>`);
    for (const t of TEMPLATES) { expect(out).toContain(`value="${t.id}"`); expect(out).toContain(t.name); expect(out).toContain(t.mood); }
    expect((out.match(/<option/g) ?? []).length).toBe(11);
    expect(out).toContain('Design upgrade (optional)');
  });
  it('is disabled without the consent tick and says why', () => {
    const out = pick({ consent: false });
    expect(out).toContain('disabled');
    expect(out).toMatch(/Tick (?:'|&#x27;)Let the AI read code lines(?:'|&#x27;) to choose a template\./);
    expect(DESIGN_TEXT.needsConsent).toContain('Let the AI read code lines');
  });
  it('is disabled while a run is active', () => {
    expect(pick({ disabled: true })).toContain('disabled');
  });
  it('shows the chosen template\'s colours as hex TEXT and the limits', () => {
    const t = TEMPLATES.find((x) => x.id === 'tpl.ocean')!;
    const out = pick({ value: t.id });
    expect(out).toContain(t.palette.primary);
    expect(out).toContain(t.palette.bg);
    expect(out).toContain(t.gradient.from);
    expect(out).toContain('Base look only');
    expect(out).toContain('375, 768, and 1024 px');
  });
  it('uses no colour, no style attribute, no image, no script', () => {
    for (const t of TEMPLATES) {
      const out = pick({ value: t.id });
      expect(out).not.toMatch(/style=|<img|<svg|<script|class="[^"]*swatch|background:|color:/i);
    }
  });
  it('an unknown value shows nothing extra', () => {
    expect(pick({ value: 'tpl.evil' })).not.toContain('Colours:');
  });
});

describe('the panel handlers', () => {
  function deps(local: Partial<PanelLocal> = {}) {
    let state: PanelLocal = { ...INITIAL_LOCAL, ...local };
    const start = vi.fn(async (_o: object) => ({ ok: true }));
    const d: PanelHandlerDeps = {
      crew: { start, setMode: () => ({ ok: true }), applyRecipe: () => ({ ok: true }), rejectRecipe: () => ({ ok: true }), continueAfterQuota: () => ({ ok: true }) },
      resume: { resume: async () => ({ ok: true }), dismiss: () => undefined, dismissNotice: () => undefined },
      getLocal: () => state, setLocal: (n) => { state = n; }, getCrew: () => null, onStop: () => undefined, onUndoRun: () => null,
    };
    return { d, start, local: () => state };
  }
  it('a template can be chosen only with the consent tick', () => {
    const t = deps();
    createPanelHandlers(t.d).setDesign('tpl.ocean');
    expect(t.local().design ?? '').toBe('');
    const u = deps({ consent: true });
    createPanelHandlers(u.d).setDesign('tpl.ocean');
    expect(u.local().design).toBe('tpl.ocean');
  });
  it('turning the consent off clears the template', () => {
    const t = deps({ consent: true, design: 'tpl.mono' });
    createPanelHandlers(t.d).toggleConsent();
    expect(t.local()).toMatchObject({ consent: false, design: '' });
  });
  it('Start passes the template with the consent, and forgets it after the run starts', async () => {
    const t = deps({ consent: true, design: 'tpl.forest' });
    await createPanelHandlers(t.d).start();
    expect(t.start).toHaveBeenCalledWith(expect.objectContaining({ design: { templateId: 'tpl.forest' }, codeConsent: true }));
    expect(t.local().design).toBe('');
  });
  it('Start passes no design with none chosen', async () => {
    const t = deps({ consent: true });
    await createPanelHandlers(t.d).start();
    expect(t.start.mock.calls[0]![0]).not.toHaveProperty('design');
  });
});

describe('the bookmark and the lesson', () => {
  const base = { version: 1, runId: 'r-1', repoKey: 'k', savedAt: 1, index: 0, resumeAt: null, status: 'running', tail: { applied: 0, afterHash: null }, deepAudit: false, codeConsent: false };
  it('accepts a known design item id and refuses any other that starts with design:', () => {
    for (const id of TEMPLATE_IDS) expect(RunBookmarkSchema.safeParse({ ...base, remaining: [`design:${id}`] }).success, id).toBe(true);
    for (const bad of ['design:', 'design:tpl.evil', 'design:tpl.ocean2', 'design:../x', 'design:tpl.ocean\n']) expect(RunBookmarkSchema.safeParse({ ...base, remaining: [bad] }).success, bad).toBe(false);
    expect(RunBookmarkSchema.safeParse({ ...base, remaining: ['scan.a.b|x.js|1|1'] }).success).toBe(true);
  });
  it('the Design upgrade has one lesson card and a plain skill title', () => {
    expect(cardsForSkill('scan.frontend.design-upgrade').map((c) => c.id)).toEqual(['lesson.scan.frontend.design-upgrade']);
    expect(scanSkillById('scan.frontend.design-upgrade')?.title).toMatch(/Design upgrade/);
  });
});

describe('PatchBay\'s own screens stay black and white', () => {
  it('no template colour appears in any stylesheet or component of PatchBay', () => {
    const colours = new Set(TEMPLATES.flatMap((t) => [...Object.values(t.palette), t.gradient.from, t.gradient.to]).filter((c) => !['#ffffff', '#000000'].includes(c)));
    const files: string[] = [];
    const walk = (dir: string): void => { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = `${dir}/${e.name}`; if (e.isDirectory()) walk(p); else if (/\.(css|tsx)$/.test(e.name) && !p.endsWith('DesignUpgradePick.tsx')) files.push(p); } };
    walk('src');
    files.push('index.html');
    for (const f of files) { const text = readFileSync(f, 'utf8').toLowerCase(); for (const c of colours) expect(text.includes(c), `${f} contains ${c}`).toBe(false); }
  });
});

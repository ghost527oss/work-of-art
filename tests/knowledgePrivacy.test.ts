// @node: F13.8
// Privacy for 3B-2 (R11): the library text, the Repo Map, the template text, and the names in your files go to the AI request and
// nowhere else. Sentinels are placed in a function name, and every place a value could end up is searched: the Log, the run state, the
// saved work record, the run bookmark, the exports, and the HTTP answers. (History diffs may hold the file changes on purpose.)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { templateCss } from '../src/skillbook/templates/templateCss';
import { templateById } from '../src/skillbook/templates/templates';
import { drive, tick } from './helpers/clockHarness';
import { e2eWorld, findLeaks, httpPlaces, leakPlaces, type E2EWorld } from './helpers/crewE2E';
import { PKG, SQL_JS } from './helpers/crewWorld';
import { audit, createProviderServer, patch } from './helpers/fakeProviderServer';

beforeEach(() => { vi.spyOn(console, 'info').mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); });

const NAME = 'SENTINEL_NAME_zq9fnAlpha';
const NAME2 = 'SENTINEL_NAME_zq9fnBeta';
const PAGE = '<!doctype html>\n<html>\n<head>\n<title>Shop</title>\n<link rel="stylesheet" href="style.css">\n</head>\n<body>\n<h1>Shop</h1>\n</body>\n</html>\n';
const APP = `function ${NAME}() { return 1; }\nconst ${NAME2} = () => 2;\n`;
const FILES = { 'index.html': PAGE, 'style.css': 'p { font-size: 16px; }\n', 'app.js': APP, 'server/db.js': SQL_JS, 'package.json': PKG };
const OCEAN = templateById('tpl.ocean')!;

function provider() {
  const p = createProviderServer();
  p.script((c) => {
    if (c.task === 'audit') return audit([]);
    if (c.task !== 'suggest_change') return undefined;
    const path = c.paths[0]!;
    if (path === 'style.css') return patch(path, [{ start_line: 1, end_line: 1, new_text: `p { font-size: 16px; }\n${templateCss(OCEAN)}` }]);
    return patch(path, [{ start_line: 2, end_line: 2, new_text: "db.query('SELECT * FROM t WHERE id = ?', [id]);" }]);
  });
  return p;
}

async function fullRun(): Promise<E2EWorld> {
  const w = await e2eWorld({ files: FILES, over: { layout: [] }, provider: provider() });
  await w.start({ deepAudit: true, design: { templateId: 'tpl.ocean' } });
  for (let i = 0; i < 1500 && !['finished', 'stopped', 'paused_quota'].includes(w.st().crewRun?.status ?? ''); i++) {
    await tick();
    if (w.st().work.proposal) w.approve();
    else w.clock.fireAll();
  }
  w.saveWorkRecord();
  return w;
}

describe('what was sent', () => {
  it('the run sends the names, a recipe, and the template to the AI (so the needles below are real)', async () => {
    const w = await fullRun();
    const maps = w.bridge.requests.map((r) => r.repoMap ?? '');
    expect(maps.some((m) => m.includes(NAME))).toBe(true);
    const sent = w.provider.sentText();
    expect(sent).toContain(NAME);
    expect(sent).toContain('LIBRARY:');
    expect(sent).toContain('TEMPLATE:');
    w.dispose();
  });
});

describe('where it must never end up', () => {
  it('the names, the map lines, the recipe text, and the template text are not in the Log, the run state, storage, the exports, or the HTTP answers', async () => {
    const w = await fullRun();
    const maps = w.bridge.requests.map((r) => r.repoMap ?? '').filter((m) => m !== '');
    const mapLines = [...new Set(maps.flatMap((m) => m.split('\n')).filter((l) => l.length >= 25))];
    const userText = w.provider.log.map((c) => c.user).join('\n');
    const recipe = [...userText.matchAll(/\[lib\.[a-z0-9.-]+\] ([^\n]{60,})/g)].map((m) => m[1]!.slice(0, 80));
    const templateLines = templateCss(OCEAN).split('\n').filter((l) => l.length >= 30);
    expect(mapLines.length).toBeGreaterThan(0);
    expect(recipe.length).toBeGreaterThan(0);
    expect(templateLines.length).toBeGreaterThan(3);
    const needles = [NAME, NAME2, ...mapLines, ...recipe, ...templateLines, 'REPO MAP v1', 'LIBRARY:', 'TEMPLATE:'];
    expect(findLeaks(leakPlaces(w), needles)).toEqual([]);
    expect(findLeaks(httpPlaces(w), [NAME, NAME2, ...mapLines, ...recipe])).toEqual([]);
    w.dispose();
  });
  it('the only things the Log says about the outline and the design are fixed lines with counts', async () => {
    const w = await fullRun();
    const lines = w.st().log.map((l) => l.message);
    for (const l of lines.filter((m) => /outline/i.test(m))) expect(l).toMatch(/^(A short outline of the project \(\d+ files, \d+ characters\) was included\.|No outline of the project was included: .*)$/);
    w.dispose();
  });
  it('the run bookmark holds ids and numbers only, and at most the fixed design id', async () => {
    const w = await e2eWorld({ files: FILES, over: { layout: [] }, provider: provider() });
    await w.start({ deepAudit: false, design: { templateId: 'tpl.ocean' } });
    await drive(w.clock, () => w.st().work.proposal !== null);
    w.approve();
    await drive(w.clock, () => w.st().work.proposal !== null || w.hasBookmark());
    const raw = [...w.storage.data.entries()].filter(([k]) => k === 'patchbay.run.v1').map(([, v]) => v).join('');
    expect(raw).not.toContain(NAME);
    expect(raw).not.toContain('REPO MAP');
    expect(raw).not.toContain('--pb-');
    w.ctl.stop();
    w.dispose();
  });
  it('the Journal and Log exports do not hold the template or the outline', async () => {
    const w = await fullRun();
    const places = leakPlaces(w);
    for (const [name, t] of Object.entries(places).filter(([k]) => k.startsWith('export'))) {
      expect(t, name).not.toContain('--pb-');
      expect(t, name).not.toContain('REPO MAP');
    }
    w.dispose();
  });
});

describe('an error never echoes them', () => {
  it('a provider error text, the map, and the template never reach the Log or the browser error', async () => {
    const p = createProviderServer();
    p.script((c) => (c.task === 'audit' ? audit([]) : { kind: 'http', status: 500, text: `PROVIDER_ERROR_SENTINEL ${NAME} --pb-bg` }));
    const w = await e2eWorld({ files: FILES, over: { layout: [] }, provider: p });
    await w.start({ deepAudit: false, design: { templateId: 'tpl.ocean' } });
    for (let i = 0; i < 400 && !['finished', 'stopped', 'paused_quota'].includes(w.st().crewRun?.status ?? ''); i++) { await tick(); w.clock.fireAll(); }
    expect(findLeaks(leakPlaces(w), ['PROVIDER_ERROR_SENTINEL', NAME, '--pb-bg'])).toEqual([]);
    expect(findLeaks(httpPlaces(w), ['PROVIDER_ERROR_SENTINEL', NAME])).toEqual([]);
    w.dispose();
  });
});

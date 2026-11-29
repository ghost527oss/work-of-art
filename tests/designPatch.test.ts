// @node: F13.7
// Review fix 1: a Design upgrade may change style only. The check does not trust the prompt; it looks at the result.
import { describe, expect, it } from 'vitest';
import { DESIGN_REFUSAL, addedText, designPatchRefusal, withoutStyleBlocks } from '../src/engine/designPatch';
import { checkAIProposal } from '../src/engine/aiProposal';
import { buildEditDiff } from '../src/engine/live/answerParser';
import { templateCss } from '../src/skillbook/templates/templateCss';
import { TEMPLATES } from '../src/skillbook/templates/templates';
import type { AIRequest, AIResult } from '../src/types/contracts';
import { loadedState } from './helpers/aiHarness';

const CSS = 'body { margin: 0; }\np { color: #333; }\n';
const PAGE = '<!doctype html>\n<html>\n<head>\n<title>Shop</title>\n<style>\np { color: #333; }\n</style>\n</head>\n<body>\n<h1>Shop</h1>\n<a href="a.html">Home</a>\n<script src="app.js"></script>\n</body>\n</html>\n';
const OCEAN = templateCss(TEMPLATES.find((t) => t.id === 'tpl.ocean')!);

describe('a stylesheet', () => {
  it('may get a new block and may change its own rules', () => {
    expect(designPatchRefusal('s.css', CSS, `${CSS}${OCEAN}\n`)).toBeNull();
    expect(designPatchRefusal('s.css', CSS, CSS.replace('#333', '#222'))).toBeNull();
  });
  it('every template block is allowed', () => {
    for (const t of TEMPLATES) expect(designPatchRefusal('s.css', CSS, `${CSS}${templateCss(t)}\n`), t.id).toBeNull();
  });
  it('may not get an import, an outside address, a script address, or a tag', () => {
    for (const bad of ['@import "x.css";', 'a{background:url(https://evil.example/x.png)}', 'a{background:url(x.png)}', 'a{width:expression(alert(1))}', 'a{x:javascript:alert(1)}', 'a{behavior:url(x.htc)}', '/* https://evil.example */', '</style><script>x</script>']) {
      expect(designPatchRefusal('s.css', CSS, `${CSS}${bad}\n`), bad).not.toBeNull();
    }
  });
  it('the two refusal sentences are fixed', () => {
    expect(designPatchRefusal('s.css', CSS, `${CSS}@import "x";\n`)).toBe(DESIGN_REFUSAL.forbidden);
    expect(designPatchRefusal('s.css', CSS, `${CSS}<b>\n`)).toBe(DESIGN_REFUSAL.notStyle);
    expect(designPatchRefusal('a.js', 'x', 'y')).toBe(DESIGN_REFUSAL.notStyle);
    expect(designPatchRefusal('README.md', 'x', 'y')).toBe(DESIGN_REFUSAL.notStyle);
  });
});

describe('a page', () => {
  it('may get CSS inside its style block, or a new style block, and nothing else changes', () => {
    expect(designPatchRefusal('i.html', PAGE, PAGE.replace('p { color: #333; }\n', `p { color: #333; }\n${OCEAN}\n`))).toBeNull();
    expect(designPatchRefusal('i.html', PAGE, PAGE.replace('<style>', '<style>\nbody { margin: 0; }'))).toBeNull();
    const noStyle = PAGE.replace(/<style>[\s\S]*<\/style>\n/, '');
    expect(designPatchRefusal('i.html', noStyle, noStyle.replace('</head>', `<style>\n${OCEAN}\n</style>\n</head>`))).toBeNull();
  });
  it('is refused when a word, a link, a tag, an attribute, or a script changes', () => {
    const cases: Array<[string, string]> = [
      ['a word', PAGE.replace('<h1>Shop</h1>', '<h1>Big sale</h1>')],
      ['a link', PAGE.replace('<a href="a.html">Home</a>\n', '')],
      ['a link target', PAGE.replace('href="a.html"', 'href="https://evil.example"')],
      ['a script address', PAGE.replace('app.js', 'evil.js')],
      ['an added script', PAGE.replace('</body>', '<script>alert(1)</script>\n</body>')],
      ['an added tag', PAGE.replace('<h1>', '<h2>')],
      ['an attribute', PAGE.replace('<h1>', '<h1 onclick="x()">')],
      ['plain text added in the body', PAGE.replace('<h1>Shop</h1>', '<h1>Shop</h1>\nHello')],
      ['a removed line', PAGE.replace('<title>Shop</title>\n', '')],
    ];
    for (const [name, after] of cases) expect(designPatchRefusal('i.html', PAGE, after), name).toBe(DESIGN_REFUSAL.notStyle);
  });
  it('is refused when a script is smuggled in after a style block closes', () => {
    const after = PAGE.replace('</style>', '</style><script>alert(1)</script>');
    expect(designPatchRefusal('i.html', PAGE, after)).toBe(DESIGN_REFUSAL.notStyle);
  });
  it('is refused when the style block itself holds an import or an outside address', () => {
    expect(designPatchRefusal('i.html', PAGE, PAGE.replace('</style>', '@import "https://evil.example/x.css";\n</style>'))).toBe(DESIGN_REFUSAL.forbidden);
    expect(designPatchRefusal('i.html', PAGE, PAGE.replace('</style>', 'p{background:url(x.png)}\n</style>'))).toBe(DESIGN_REFUSAL.forbidden);
  });
});

describe('the helpers', () => {
  it('withoutStyleBlocks removes whole blocks, tags included, case-insensitively', () => {
    expect(withoutStyleBlocks('a\n<STYLE type="text/css">\nx{}\n</STYLE>\nb')).toBe('a\nb');
    expect(withoutStyleBlocks('<p>x</p>')).toBe('<p>x</p>');
    expect(withoutStyleBlocks('a<styles>b</styles>c')).toBe('a<styles>b</styles>c');
    expect(withoutStyleBlocks('a<style>never closed')).toBe('a<style>never closed');
    expect(withoutStyleBlocks('<style>1</style><style>2</style>x')).toBe('x');
    expect(withoutStyleBlocks('  <style>\r\nx{}\r\n</style  >\r\nrest')).toBe('rest');
  });
  it('addedText counts lines, so a moved line is not new', () => {
    expect(addedText('a\nb\nc', 'c\na\nb')).toBe('');
    expect(addedText('a\nb', 'a\nb\nb')).toBe('b');
    expect(addedText('a', 'a\nnew')).toBe('new');
  });
  it('a huge page is handled quickly', () => {
    const big = `<style>${'a{}'.repeat(100000)}</style>`;
    const t0 = Date.now();
    designPatchRefusal('i.html', big, big + '<style>b{}</style>');
    for (const unit of ['<style', '<style>', '<style></style', '</style>', '<styles>', '<STYLE a="b">']) designPatchRefusal('i.html', unit.repeat(100000), `${unit.repeat(100000)}x`);
    designPatchRefusal('s.css', 'url '.repeat(100000), `${'url '.repeat(100000)}//aaaa`);
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe('checkAIProposal: a template request is checked, a normal request is not', () => {
  async function ask(afterOf: (css: string) => string, templateId?: string) {
    const state = await loadedState({ 'index.html': PAGE, 'style.css': CSS });
    const request: AIRequest = { requestId: 'r1', instruction: 'Add the style block.', taskType: 'suggest_change', selectedPaths: ['style.css'], ...(templateId ? { templateId } : {}) };
    const lines = CSS.split('\n');
    const next = afterOf(CSS).split('\n');
    const built = buildEditDiff('style.css', 1, CSS, [{ start_line: 1, end_line: lines.length - 1, new_text: next.slice(0, next.length - 1).join('\n') }]);
    if (!built.ok) throw new Error(built.reason);
    const result: AIResult = { requestId: 'r1', mode: 'live', response: { type: 'patch_proposal', summary: 's', affectedPaths: ['style.css'], unifiedDiff: built.diff, tests: ['t'], risks: ['r'] }, meta: { tier: 'heavy', provider: 'gemini', model: 'm', lighter: false, attempts: [] } };
    return checkAIProposal(state, request, result, { newId: () => 'p1' });
  }
  it('queues a good style block for a template request', async () => {
    expect((await ask((c) => `${c}${OCEAN}\n`, 'tpl.ocean')).ok).toBe(true);
  });
  it('refuses an import for a template request, with the fixed reason', async () => {
    const r = await ask((c) => `${c}@import "https://evil.example/x.css";\n`, 'tpl.ocean');
    expect(r).toEqual({ ok: false, reason: DESIGN_REFUSAL.forbidden });
  });
  it('does not apply the check to a request without a template id', async () => {
    expect((await ask((c) => `${c}a{background:url(x.png)}\n`)).ok).toBe(true);
  });
});

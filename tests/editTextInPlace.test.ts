// @node: F16.15
// Phase 5 C1: editing the text of an element that is already on the page changes that text and nothing else: the tag, its
// attributes, its neighbours and the white space around the text stay exactly as they were.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeText, escapeTextContent, leafText, MAX_EDIT_TEXT, setElementText } from '../src/edit/sourceWrite';
import { tokenizeHtml } from '../src/preview/htmlTokens';

const PAGE = `<!doctype html>
<html>
<head><title>Bakery</title><style>p { color: red; }</style></head>
<body>
  <h1 class="big" id="top">Sample Bakery</h1>
  <p style="margin: 4px">
    Fresh bread every morning.
  </p>
  <div class="card"><span>Tom &amp; Jerry</span> and more</div>
  <a href="/order?x=1&y=2" title="Order">Order now</a>
  <button type="button" disabled>Order now</button>
  <script>var a = "<b>not text</b>";</script>
  <img src="a.png" alt="A">
  <p></p>
</body>
</html>
`;
const start = (tag: string, nth = 0) => tokenizeHtml(PAGE).filter((t) => t.type === 'start' && t.name === tag)[nth]!.start;

describe('leafText', () => {
  it('reads the text of an element that holds only text, as the page shows it', () => {
    expect(leafText(PAGE, start('h1'))!.text).toBe('Sample Bakery');
    expect(leafText(PAGE, start('p'))!.text).toBe('Fresh bread every morning.');
    expect(leafText(PAGE, start('button'))!.text).toBe('Order now');
    expect(leafText(PAGE, start('span'))!.text).toBe('Tom & Jerry');
    expect(leafText(PAGE, start('p', 1))!.text).toBe('');
  });
  it('gives nothing for an element with children, a void element, or code', () => {
    expect(leafText(PAGE, start('div'))).toBeNull();
    expect(leafText(PAGE, start('body'))).toBeNull();
    expect(leafText(PAGE, start('img'))).toBeNull();
    expect(leafText(PAGE, start('script'))).toBeNull();
    expect(leafText(PAGE, start('style'))).toBeNull();
    expect(leafText(PAGE, start('title'))).toBeNull();
    expect(leafText(PAGE, 3)).toBeNull(); // not the start of a tag
  });
  it('decodes the entities a page may hold', () => {
    expect(decodeText('a &amp; b &lt;c&gt; &quot;d&quot; &#39;e&#39; &#65; &#x42;')).toBe('a & b <c> "d" \'e\' A B');
  });
});

describe('escapeTextContent', () => {
  it('escapes < and > always, and & only where it would start a character reference', () => {
    expect(escapeTextContent('a < b > c')).toBe('a &lt; b &gt; c');
    expect(escapeTextContent('Tom & Jerry')).toBe('Tom & Jerry');
    expect(escapeTextContent('R&D and AT&T')).toBe('R&D and AT&T');
    expect(escapeTextContent('5 &amp; 6')).toBe('5 &amp;amp; 6'); // the typed words "&amp;" stay those words
    expect(escapeTextContent('&copy; 2026 &#169; &#xA9; &lt;')).toBe('&amp;copy; 2026 &amp;#169; &amp;#xA9; &amp;lt;');
    expect(escapeTextContent('say "hi" it\'s')).toBe('say "hi" it\'s');
  });
  it('what it writes reads back as typed, for every kind of text', () => {
    for (const t of ['plain', 'Tom & Jerry', 'R&D', '&amp;', '&#65; and &copy; and &lt;', '<b>x</b> & <i>', 'a&b;c', '"q" \'s\'']) {
      const out = setElementText(PAGE, start('h1'), t)!;
      expect(leafText(out, start('h1'))!.text).toBe(t.replace(/\s+/g, ' ').trim());
    }
  });
});

describe('setElementText', () => {
  it('changes only the text: every other byte of the file is the same', () => {
    const out = setElementText(PAGE, start('h1'), 'Sample Bakery & Cafe')!;
    expect(out).toBe(PAGE.replace('<h1 class="big" id="top">Sample Bakery</h1>', '<h1 class="big" id="top">Sample Bakery & Cafe</h1>'));
  });
  it('keeps the attributes, the neighbours, and the line breaks and indent around the text', () => {
    const out = setElementText(PAGE, start('p'), 'Baked at dawn.')!;
    expect(out).toContain('<p style="margin: 4px">\n    Baked at dawn.\n  </p>');
    expect(out.replace('Baked at dawn.', 'Fresh bread every morning.')).toBe(PAGE);
  });
  it('edits the right one of two elements that say the same thing', () => {
    const out = setElementText(PAGE, start('button'), 'Buy now')!;
    expect(out).toContain('<button type="button" disabled>Buy now</button>');
    expect(out).toContain('<a href="/order?x=1&y=2" title="Order">Order now</a>'); // the link is untouched
  });
  it('writes the new text escaped, so it can never add markup', () => {
    const out = setElementText(PAGE, start('h1'), '<img src=x onerror=alert(1)> & "quotes"')!;
    expect(out).toContain('<h1 class="big" id="top">&lt;img src=x onerror=alert(1)&gt; & "quotes"</h1>');
    expect(tokenizeHtml(out).filter((t) => t.type === 'start' && t.name === 'img')).toHaveLength(1); // only the page's own picture
    expect(leafText(out, start('h1'))!.text).toBe('<img src=x onerror=alert(1)> & "quotes"'); // and it reads back as typed
  });
  it('does nothing for the same text, empty text, an element with children, code, or a wrong offset', () => {
    expect(setElementText(PAGE, start('h1'), 'Sample Bakery')).toBeNull();
    expect(setElementText(PAGE, start('h1'), '  Sample   Bakery  ')).toBeNull(); // the same words, only spaces differ
    expect(setElementText(PAGE, start('h1'), '   ')).toBeNull();
    expect(setElementText(PAGE, start('div'), 'x')).toBeNull();
    expect(setElementText(PAGE, start('script'), 'x')).toBeNull();
    expect(setElementText(PAGE, 5, 'x')).toBeNull();
  });
  it('fills an empty element, keeps typed text on one line, and cuts it to the limit', () => {
    expect(setElementText(PAGE, start('p', 1), 'New')).toBe(PAGE.replace('<p></p>', '<p>New</p>'));
    expect(setElementText(PAGE, start('h1'), 'one\ntwo\r\nthree')!).toContain('>one two three</h1>');
    const long = setElementText(PAGE, start('h1'), 'x'.repeat(MAX_EDIT_TEXT + 500))!;
    expect(leafText(long, start('h1'))!.text).toHaveLength(MAX_EDIT_TEXT);
    expect(setElementText(PAGE, start('h1'), 'a\u0000b\u0007c')!).toContain('>abc</h1>');
  });
  it('a second edit works on the file the first one made', () => {
    const one = setElementText(PAGE, start('h1'), 'Dough')!;
    const two = setElementText(one, tokenizeHtml(one).find((t) => t.type === 'start' && t.name === 'h1')!.start, 'Dough & Co')!;
    expect(two).toContain('<h1 class="big" id="top">Dough & Co</h1>');
  });
});

describe('the workspace uses it', () => {
  const src = readFileSync('src/components/screen3/EditWorkspace.tsx', 'utf8');
  it('the Text tool and a double-click with Select open the existing text first; a new block is only the fallback', () => {
    expect(src).toContain("if (tool === 'text') { if (!openTextEditor(p)) setTextAt(p); return; }");
    expect(src).toContain("else if (tool === 'select' && !openTextEditor(local(e))) say(");
    // a box that wraps text (a header around a heading) edits the text-only element inside it
    expect(src).toContain('const o = hitObj && !hitObj.leaf ? textChildOf(hitObj, p) : hitObj;');
    expect(src).toContain('setElementText(txt, t.offset, v)');
    expect(src).toContain('defaultValue={editText.original}');
    // the click that opens the editor must not close it again (focus goes to the board at the end of that click)
    expect(src).toContain('window.setTimeout(() => { el.focus(); el.select(); }, 0)');
    expect(src).toContain('performance.now() - editText.openedAt < 300');
  });
  it('Enter writes, Escape cancels, and a blur after either does not write twice', () => {
    expect(src).toContain("if (e.key === 'Escape') { e.stopPropagation(); cancelText(); return; }");
    expect(src).toContain("if (e.key === 'Enter') { e.preventDefault(); commitText(e.currentTarget.value); }");
    expect(src).toContain('if (!t) return; // already committed or cancelled');
  });
});

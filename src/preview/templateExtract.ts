// @node: F7.5
// Basic Vue <template> and Svelte markup extraction. Nothing is evaluated.
import { tokenizeHtml, VOID } from './htmlTokens';

const CAP = 100 * 1024;

const MARK = '<span class="pb-expr">{...}</span>';

/** Rewrites start tags without the attributes whose names match `prefixes`. Uses the linear tokenizer. */
function stripAttrs(html: string, prefixes: RegExp): string {
  let out = '';
  for (const t of tokenizeHtml(html)) {
    if (t.type === 'text') out += t.text ?? '';
    else if (t.type === 'end') out += `</${t.name}>`;
    else if (t.type === 'start') {
      const kept = (t.attrs ?? []).filter((a) => !prefixes.test(a.name));
      out += `<${t.name}${kept.map((a) => (a.hasValue ? ` ${a.name}="${a.value.replace(/"/g, '&quot;')}"` : ` ${a.name}`)).join('')}${t.selfClosing && !VOID.has(t.name ?? '') ? ' /' : ''}>`;
    }
  }
  return out;
}

export function extractVue(source0: string): { markup: string; css: string } | null {
  const source = source0.slice(0, CAP);
  const open = source.indexOf('<template');
  if (open === -1) return null;
  const start = source.indexOf('>', open) + 1;
  const end = source.lastIndexOf('</template>');
  if (start <= 0 || end <= start) return null;
  const markup = stripAttrs(source.slice(start, end).replace(/\{\{[\s\S]*?\}\}/g, MARK), /^(?:v-|:|@)/);
  const css = [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  return { markup, css };
}

export function extractSvelte(source0: string): { markup: string; css: string } | null {
  const source = source0.slice(0, CAP);
  const css = [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  let markup = source.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '');
  markup = stripAttrs(markup, /^(?:on:|bind:)/);
  markup = markup.replace(/\{[#:/][^}]*\}/g, '').replace(/\{[^}]*\}/g, MARK);
  return markup.trim() === '' ? null : { markup, css };
}

// ---------------------------------------------------------------------------
// Phase 5 fix pass: server-side template syntax (Jinja/Flask, Django, Handlebars) in a plain page.
// A page such as `{% extends 'base.html' %}{% block content %}<h1>{{ title }}</h1>{% endblock %}` must never show
// its template tags as text. Nothing is evaluated: statements and comments are dropped, and an expression becomes
// a short readable stand-in taken from its last name (`{{ user.first_name }}` -> `first name`).
// ---------------------------------------------------------------------------

/** Linear scan (no backtracking regex): replaces every `open ... close` pair. An unclosed opener ends the scan. */
function replaceDelimited(s: string, open: string, close: string, fn: (inner: string) => string): string {
  if (!s.includes(open)) return s;
  let out = '';
  let i = 0;
  for (;;) {
    const a = s.indexOf(open, i);
    if (a === -1) break;
    const b = s.indexOf(close, a + open.length);
    if (b === -1) break;
    out += s.slice(i, a) + fn(s.slice(a + open.length, b));
    i = b + close.length;
  }
  return out + s.slice(i);
}

/** The readable stand-in for one expression: its last plain name, filters and call arguments dropped. */
function standIn(expr: string): string {
  const head = expr.split('|')[0]!.trim().replace(/\[[^\]]*\]\s*$/, '');
  const m = /([A-Za-z_][A-Za-z0-9_]*)\s*(?:\([^)]*\))?\s*$/.exec(head);
  return m ? m[1]!.replace(/_/g, ' ') : '';
}

export function hasTemplateSyntax(text: string): boolean {
  return text.includes('{%') || text.includes('{{') || text.includes('{#');
}

/** Removes `{% ... %}` and `{# ... #}`, and turns `{{ ... }}` into a stand-in word (or nothing, for an attribute value). */
export function stripTemplateTags(text: string, mode: 'text' | 'attr' = 'text'): string {
  if (!hasTemplateSyntax(text)) return text;
  let t = replaceDelimited(text, '{#', '#}', () => '');
  t = replaceDelimited(t, '{%', '%}', () => '');
  t = replaceDelimited(t, '{{', '}}', (e) => (mode === 'text' ? standIn(e) : ''));
  return t;
}

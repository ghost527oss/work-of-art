// @node: F7.3
// Phase 5 fix pass: server-template syntax never shows as text, and a page that paints no background gets a white canvas.
import { describe, expect, it } from 'vitest';
import { buildStaticPreview } from '../src/preview/previewDocument';
import { stripTemplateTags } from '../src/preview/templateExtract';

const NONCE = '0123456789abcdef';
const build = (m: Record<string, string>, entryPath = 'index.html') => {
  const r = buildStaticPreview({ entryPath, effective: (p) => m[p], loaded: new Set(Object.keys(m)), scripts: false, nonce: NONCE, origin: 'http://localhost:5173' });
  if (!r.ok) throw new Error(r.reason);
  return r;
};

describe('stripTemplateTags', () => {
  it('drops statements and comments and turns an expression into a readable stand-in', () => {
    expect(stripTemplateTags("{% extends 'base.html' %}{% block content %}A{# note #}{% endblock %}")).toBe('A');
    expect(stripTemplateTags('Hi {{ user.first_name }}!')).toBe('Hi first name!');
    expect(stripTemplateTags('{{ title|upper }}')).toBe('title');
    expect(stripTemplateTags("{{ url_for('static', filename='a.css') }}")).toBe('url for');
    expect(stripTemplateTags('plain text')).toBe('plain text');
  });
  it('an attribute value keeps no stand-in word', () => {
    expect(stripTemplateTags('card {{ cls }} {% if x %}on{% endif %}', 'attr')).toBe('card  on');
  });
  it('is linear: a long run of unclosed openers finishes at once and keeps the text', () => {
    const t0 = Date.now();
    const out = stripTemplateTags('{%'.repeat(200000) + '{{'.repeat(200000));
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(out).toContain('{%');
  });
});

describe('static preview of a Jinja page', () => {
  const page = "{% extends 'layouts/main.html' %}{% block content %}<h1 class=\"{{ cls }}\">{{ title }}</h1><ul>{% for i in items %}<li>{{ i.name }}</li>{% endfor %}</ul>{% endblock %}";
  it('shows no template syntax anywhere in the document, and keeps the elements and their offsets', () => {
    const r = build({ 'templates/index.html': page }, 'templates/index.html');
    expect(r.html).not.toMatch(/\{%|%\}|\{\{|\}\}/);
    expect(r.html).toContain('>title</h1>');
    expect(r.elements.map((e) => e.tag)).toEqual(['h1', 'ul', 'li']);
    const h1 = r.elements[0]!;
    expect(page.slice(h1.startOffset, h1.endOffset)).toBe('<h1 class="{{ cls }}">');
  });
  it('a template title is cleaned too', () => {
    const r = build({ 'index.html': "<html><head><title>{% block title %}Home{% endblock %}</title></head><body><p>x</p></body></html>" });
    expect(r.html).toContain('<title>Home</title>');
  });
});

describe('default canvas', () => {
  it('a page that paints no background gets a white canvas with dark text, first in the head', () => {
    const r = build({ 'index.html': '<p>hello</p>' });
    expect(r.html).toContain('html{background:#ffffff;color:#111111}');
  });
  it('a page whose own CSS paints body or html keeps its own look (no default is added)', () => {
    expect(build({ 'index.html': '<style>body{background:#111;color:#eee}</style><p>x</p>' }).html).not.toContain('html{background:#ffffff');
    expect(build({ 'index.html': '<style>html { background-color: black }</style><p>x</p>' }).html).not.toContain('html{background:#ffffff');
    expect(build({ 'index.html': '<link rel="stylesheet" href="a.css"><p>x</p>', 'a.css': ':root{background:#222}' }).html).not.toContain('html{background:#ffffff');
  });
  it('a rule on another selector that merely mentions background does not suppress the default', () => {
    expect(build({ 'index.html': '<style>.card{background:#222}</style><p>x</p>' }).html).toContain('html{background:#ffffff;color:#111111}');
  });
});

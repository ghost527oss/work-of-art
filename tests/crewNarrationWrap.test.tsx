// @node: F14.12
// Regression for the A14 browser gate: at 375 px a crew narration line holding a very long file path (for example
// "Skipped deeply/nested/.../file.html: ...") made the Skeleton Crew column scroll sideways, because the path has no break point.
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CrewNarration } from '../src/components/CrewNarration';

describe('crew narration wraps long paths (A14 gate fix)', () => {
  it('the narration section carries the class the wrap rule uses', () => {
    const html = renderToStaticMarkup(createElement(CrewNarration, { entries: [{ id: 1, time: 1, action: 'crew_item_skipped', status: 'info', message: 'Skipped a/very/long/path.html: x', affectedPaths: [] } as never], limit: 5 }));
    expect(html).toContain('class="crew-narration"');
    expect(html).toContain('Skipped a/very/long/path.html: x');
  });

  it('styles.css lets its lines break anywhere, with no colour, motion, or transition', () => {
    const css = readFileSync('src/styles.css', 'utf8');
    const rule = /\.crew-narration li\s*\{([^}]*)\}/.exec(css);
    expect(rule).not.toBeNull();
    expect(rule![1]).toMatch(/overflow-wrap:\s*anywhere/);
    expect(rule![1]).not.toMatch(/color|transition|animation/);
  });
});

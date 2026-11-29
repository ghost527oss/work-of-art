// @node: F13.7
// The Design upgrade may change STYLE only. The prompt says so, and this check makes it true: whatever the AI answers, a patch for a
// template request is refused unless
//   - the file is a stylesheet, or a page whose text OUTSIDE its <style> blocks is exactly the same as before (so no word, link, tag,
//     attribute, or script can change), and
//   - the text the patch ADDS holds no import, outside address, script, or expression.
// Pure. Every refusal is one of the two fixed sentences below.
export const DESIGN_REFUSAL = {
  notStyle: 'A Design upgrade may change style rules only, so this change was not queued.',
  forbidden: 'A Design upgrade may not add imports, outside addresses, or scripts, so this change was not queued.',
} as const;

const CSS_FILE = /\.css$/i;
const HTML_PAGE = /\.html?$/i;
const FORBIDDEN = /@import|url\s*\(|expression\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding|<\s*(?:script|link|iframe|object|embed|img|a|form|base|meta)\b|\bon[a-z]+\s*=|https?:\/\/|\/\/[a-z0-9.-]+\.[a-z]{2,}/i;

/**
 * The page without its style blocks (tags included, with the spaces before and the line break after). One linear scan with indexOf:
 * no regular expression, so a hostile page cannot make it slow. A `<style` that is never closed is left as it is.
 */
export function withoutStyleBlocks(html: string): string {
  const lower = html.toLowerCase();
  let out = '';
  let i = 0;
  for (;;) {
    const open = lower.indexOf('<style', i);
    if (open === -1) break;
    const after = lower[open + 6];
    if (after !== undefined && after !== '>' && after !== '/' && !/\s/.test(after)) {
      // `<styles` or `<styled`: not a style tag.
      out += html.slice(i, open + 6);
      i = open + 6;
      continue;
    }
    const gt = lower.indexOf('>', open + 6);
    if (gt === -1) break;
    const close = lower.indexOf('</style', gt + 1);
    if (close === -1) break;
    const closeGt = lower.indexOf('>', close + 7);
    if (closeGt === -1) break;
    let start = open;
    while (start > i && (html[start - 1] === ' ' || html[start - 1] === '\t')) start--;
    let end = closeGt + 1;
    while (end < html.length && (html[end] === ' ' || html[end] === '\t')) end++;
    if (html[end] === '\r') end++;
    if (html[end] === '\n') end++;
    out += html.slice(i, start);
    i = end;
  }
  return out + html.slice(i);
}

/** The lines of `after` that are not in `before` (each line counted, so a line that moved is not "new"). */
export function addedText(before: string, after: string): string {
  const pool = new Map<string, number>();
  for (const l of before.split('\n')) pool.set(l, (pool.get(l) ?? 0) + 1);
  const out: string[] = [];
  for (const l of after.split('\n')) {
    const n = pool.get(l) ?? 0;
    if (n > 0) pool.set(l, n - 1);
    else out.push(l);
  }
  return out.join('\n');
}

/** null = allowed. Otherwise one of the fixed refusal sentences. */
export function designPatchRefusal(path: string, before: string, after: string): string | null {
  const css = CSS_FILE.test(path);
  if (!css && !HTML_PAGE.test(path)) return DESIGN_REFUSAL.notStyle;
  if (!css && withoutStyleBlocks(before) !== withoutStyleBlocks(after)) return DESIGN_REFUSAL.notStyle;
  const added = addedText(before, after);
  if (css && added.includes('<')) return DESIGN_REFUSAL.notStyle;
  if (FORBIDDEN.test(added)) return DESIGN_REFUSAL.forbidden;
  return null;
}

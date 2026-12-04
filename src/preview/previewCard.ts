// @node: F17.5
// The still miniature of the loaded app for Screen 4's preview card. Built once (Loading A's "Preview card" part)
// from the existing look-only static page with scripts off, and kept in memory per snapshot and applied changes.
// The card is never the live Sandbox: a stricter content policy is put in front of the page's own, so the card can
// load nothing from the network (only inline styles and data: pictures and fonts), and it is shown in an iframe with
// an empty sandbox attribute. Pictures are not inlined (the builder shows its small placeholders): the picture bytes
// stay readable only by the loader, the Sandbox, and the preview builder (3B-1 rule), and the card stays small in memory.
// When no static page can be built, or it is too large, the card shows plain facts.
import { practiceContent } from '../engine/practiceScript';
import type { StudioState } from '../store/useStudioStore';
import { buildStaticPreview } from './previewDocument';
import { detectPreviewMode } from './previewMode';

/** Larger pages show the fact card instead (keeps one still page small in memory). */
export const PREVIEW_CARD_MAX_CHARS = 300_000;

/** Both policies apply; the stricter one wins, so nothing is fetched. */
export const CARD_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";

export type PreviewCardData =
  | { kind: 'page'; key: string; html: string; repo: string }
  | { kind: 'facts'; key: string; repo: string; title: string; files: number; why: string };

/** Puts the stricter policy first in <head> (or at the very start when there is no head). */
export function withCardPolicy(html: string): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${CARD_POLICY}">`;
  const m = /<head[^>]*>/i.exec(html);
  return m ? html.slice(0, m.index + m[0].length) + meta + html.slice(m.index + m[0].length) : meta + html;
}

/** The text of the first <title>, without tags, trimmed to 80 characters. */
export function pageTitle(source: string | undefined): string | null {
  const m = source ? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(source) : null;
  const t = m?.[1]?.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, 80) : null;
}

export function cardKey(s: StudioState): string {
  return `${s.snapshot?.id ?? ''}|${s.work.applied.map((a) => a.id).join(',')}|${s.preview.mode === 'static' ? (s.preview.entryPath ?? '') : ''}`;
}

export function buildPreviewCard(s: StudioState): PreviewCardData | null {
  const snap = s.snapshot;
  if (!snap) return null;
  const key = cardKey(s);
  const repo = snap.source === 'sample' ? snap.name : `${snap.owner}/${snap.name}`;
  const effective = (p: string) => practiceContent(snap, s.work.applied, p);
  const files = snap.files.length;
  // The page the user chose in the Sandbox, else the page found by the same rule the Sandbox uses.
  let entry: string | undefined;
  let why = '';
  let named: string | undefined; // a start page that is not shown as a still page (a component app) still gives the title
  if (s.preview.mode === 'static' && s.preview.entryPath) entry = s.preview.entryPath;
  else {
    const d = detectPreviewMode(snap, effective);
    if (d.mode === 'static') entry = d.entryPath;
    else {
      named = d.entryPath;
      why = d.mode === 'workbench' ? 'This app is built from components, so the card shows its facts.' : 'No web page was found.';
    }
  }
  const facts = (reason: string, title?: string | null): PreviewCardData => ({ kind: 'facts', key, repo, title: title ?? entry ?? named ?? 'No start page', files, why: reason });
  if (!entry) return facts(why, named ? pageTitle(effective(named)) : null);
  const source = effective(entry);
  const title = pageTitle(source);
  const tooLarge = facts('The start page is too large for the card.', title);
  if ((source?.length ?? 0) > PREVIEW_CARD_MAX_CHARS) return tooLarge; // checked before building: no work for an oversized page
  try {
    const loaded = new Set(snap.files.filter((f) => typeof f.content === 'string').map((f) => f.path));
    const built = buildStaticPreview({ entryPath: entry, effective, loaded, scripts: false, nonce: 'card', origin: 'http://localhost', previewStyles: [] });
    if (!built.ok) return facts(built.reason, title);
    if (built.html.length > PREVIEW_CARD_MAX_CHARS) return tooLarge;
    return { kind: 'page', key, html: withCardPolicy(built.html), repo };
  } catch {
    return facts('The start page could not be built.', title);
  }
}

// One-entry memory cache: rebuilt only when the snapshot, the applied changes, or the chosen page change.
let cached: PreviewCardData | null = null;

export function previewCardFor(s: StudioState): PreviewCardData | null {
  if (!s.snapshot) return null;
  const key = cardKey(s);
  if (cached && cached.key === key) return cached;
  cached = buildPreviewCard(s);
  return cached;
}

/** Tests, and leaving the Studio: drop the kept page. */
export function clearPreviewCard(): void {
  cached = null;
}

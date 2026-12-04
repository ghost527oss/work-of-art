// @node: F17.5
// The static miniature of the loaded app, laid inside the painted gold-bordered box on the left of Screen 4.
// Not the live Sandbox: a still page in an iframe with an empty sandbox (no scripts, forms, or pop-ups), a content
// policy that allows no network request, no timers, no layout checks, and no pointer events. The page is laid out
// 720 px wide (readable once scaled into the small box) and scaled down to it. When no page could be built, the box shows plain facts instead.
import type { CSSProperties } from 'react';
import { SCREEN4_FRAMES } from '../../config/screen4Limits';
import type { PreviewCardData } from '../../preview/previewCard';

const BOX = SCREEN4_FRAMES.preview;
/** Inset from the painted gold border, in picture px. */
export const CARD_INSET = 7;
/** The page is laid out at this width, then scaled to the box. */
export const CARD_PAGE_W = 720;
const INNER_W = BOX.x1 - BOX.x0 - 2 * CARD_INSET;
const INNER_H = BOX.y1 - BOX.y0 - 2 * CARD_INSET;
/** Page height with the box's shape, so the scaled page fills the box. */
export const CARD_PAGE_H = Math.round((CARD_PAGE_W * INNER_H) / INNER_W);

export function PreviewCard({ card }: { card: PreviewCardData | null }) {
  const style = {
    '--x0': BOX.x0 + CARD_INSET,
    '--y0': BOX.y0 + CARD_INSET,
    '--iw': INNER_W,
    '--ih': INNER_H,
    '--rad': BOX.radius - 4,
    '--k': INNER_W / CARD_PAGE_W,
  } as CSSProperties;
  const repo = card?.repo ?? 'the app';
  return (
    <div className="s4-card" role="img" aria-label={`Preview of ${repo}`} style={style}>
      {card?.kind === 'page' ? (
        <iframe
          className="s4-card-page"
          sandbox=""
          srcDoc={card.html}
          title=""
          tabIndex={-1}
          aria-hidden="true"
          width={CARD_PAGE_W}
          height={CARD_PAGE_H}
        />
      ) : (
        <div className="s4-card-facts" aria-hidden="true">
          <strong>{repo}</strong>
          {card && <span>{card.title}</span>}
          {card && <span>{card.files} {card.files === 1 ? 'file' : 'files'}</span>}
        </div>
      )}
    </div>
  );
}

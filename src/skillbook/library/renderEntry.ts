// @node: F13.2
// The one text form of an entry (what the AI and the screen get). At most `renderMaxChars` characters; the validation test also
// requires that the UNCUT text already fits, so no recipe ever loses its check line.
import { KNOWLEDGE_LIMITS as K } from '../../config/knowledgeLimits';
import type { LibraryEntry } from './librarySchema';

/** The full text, not cut. */
export function renderFull(e: Pick<LibraryEntry, 'title' | 'signs' | 'fix' | 'check'>): string {
  return `${e.title}. Signs: ${e.signs} Fix: ${e.fix} Check: ${e.check}`;
}

/** Cuts `text` to at most `max` characters, at the last sentence end when there is one past the halfway point. */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('.'));
  if (end >= Math.floor(max / 2)) return head.slice(0, end + 1);
  const space = head.lastIndexOf(' ');
  return (space > 0 ? head.slice(0, space) : head).trimEnd();
}

export function renderEntry(e: Pick<LibraryEntry, 'title' | 'signs' | 'fix' | 'check'>): string {
  return cutText(renderFull(e), K.library.renderMaxChars);
}

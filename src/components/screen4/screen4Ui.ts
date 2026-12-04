// @node: F17.3
// @node: F17.9 (arrivedFrom: Loading A says where the user came from, so only a visit from Screen 3 plays the emergence)
// Memory-only state of Screen 4 that more than one part reads: the current background map (written by one
// ResizeObserver on the root) and the live-region line. Never saved.
import { createStore, type Store } from '../../store/useStudioStore';
import { SCREEN4_BG } from '../../config/screen4Limits';
import { bgMap, type BgMap } from './bgMap';

export interface Screen4Ui {
  map: BgMap;
  /** The last polite announcement (fixed phrases only). `n` changes on every announcement so a repeat is read again. */
  said: { text: string; n: number };
  /** The screen Loading A came from (null when Screen 4 showed without it, as in tests). */
  arrivedFrom: 'studio' | 'skeleton' | 'domain' | null;
}

export const screen4Ui: Store<Screen4Ui> = createStore<Screen4Ui>({ map: bgMap(SCREEN4_BG.w, SCREEN4_BG.h), said: { text: '', n: 0 }, arrivedFrom: null });

export function announce(text: string): void {
  screen4Ui.update((u) => ({ ...u, said: { text, n: u.said.n + 1 } }));
}

export function setArrivedFrom(from: Screen4Ui['arrivedFrom']): void {
  screen4Ui.update((u) => (u.arrivedFrom === from ? u : { ...u, arrivedFrom: from }));
}

export function setMap(m: BgMap): void {
  screen4Ui.update((u) => (u.map.s === m.s && u.map.x === m.x && u.map.y === m.y ? u : { ...u, map: m }));
}

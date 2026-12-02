// @node: F16.1
// One hover-help layer for the whole of Screen 3. It listens on the screen's root (event delegation), so a button
// only needs a `data-hint` attribute (IconButton sets it). After 2 seconds of rest the short text appears beside
// the button. One timer for the whole screen, cleared on unmount.
import { useEffect, useState, type RefObject } from 'react';
import { createHintController, LONG_PRESS_MS, type HintShown } from './hintController';
import { placeNext, type Side } from './placement';

interface Bubble { text: string; left: number; top: number }

/** Rough size of the bubble before it is drawn (it is short text in one or two lines). */
export function estimateHintSize(text: string): { width: number; height: number } {
  const width = Math.min(240, Math.max(48, text.length * 7.4 + 22));
  return { width, height: width >= 240 ? 46 : 28 };
}

/** Which way the bubble opens: away from the edge the button sits on. */
export function hintSides(el: { left: number; top: number; width: number; height: number }, vw: number, vh: number): Side[] {
  if (el.left + el.width > vw - 120) return ['left', 'below', 'above'];
  if (el.top < 90) return ['below', 'right', 'left'];
  if (el.top + el.height > vh - 60) return ['above', 'right', 'left'];
  return ['below', 'above', 'right', 'left'];
}

const hintTarget = (node: EventTarget | null): HTMLElement | null => {
  const el = node as Element | null;
  if (!el || typeof el.closest !== 'function') return null;
  return el.closest<HTMLElement>('[data-hint]');
};

export function HintLayer({ rootRef }: { rootRef: RefObject<HTMLElement | null> }) {
  const [bubble, setBubble] = useState<Bubble | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof window === 'undefined') return undefined;
    const show = (s: HintShown<HTMLElement> | null) => {
      if (!s || !s.target.isConnected) { setBubble(null); return; }
      const r = s.target.getBoundingClientRect();
      const box = { left: r.left, top: r.top, width: r.width, height: r.height };
      const size = estimateHintSize(s.text);
      const p = placeNext(box, size, { width: window.innerWidth, height: window.innerHeight }, hintSides(box, window.innerWidth, window.innerHeight));
      setBubble({ text: s.text, left: p.left, top: p.top });
    };
    const ctl = createHintController<HTMLElement>({ set: (fn, ms) => window.setTimeout(fn, ms), clear: (h) => window.clearTimeout(h as number) }, show);
    const textOf = (el: HTMLElement) => el.dataset.hint ?? '';

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const el = hintTarget(e.target);
      if (el) ctl.arm(el, textOf(el));
      else ctl.cancel();
    };
    const onOut = (e: PointerEvent) => {
      const cur = ctl.current();
      if (!cur) return;
      const next = e.relatedTarget as Node | null;
      if (next && cur.contains(next)) return;
      ctl.cancel();
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        const el = hintTarget(e.target);
        if (el) ctl.arm(el, textOf(el), LONG_PRESS_MS);
        return;
      }
      ctl.cancel();
    };
    const onUp = (e: PointerEvent) => { if (e.pointerType === 'touch' && !ctl.isShown()) ctl.cancel(); };
    const onFocusIn = (e: FocusEvent) => {
      const el = hintTarget(e.target);
      if (!el) return;
      let visible = true;
      try { visible = el.matches(':focus-visible'); } catch { visible = true; }
      if (visible) ctl.arm(el, textOf(el));
    };
    const onFocusOut = () => ctl.cancel();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') ctl.cancel(); };
    const onScroll = () => ctl.cancel();
    const onClick = () => ctl.cancel();

    root.addEventListener('pointerover', onOver);
    root.addEventListener('pointerout', onOut);
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onUp);
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', onFocusOut);
    root.addEventListener('click', onClick);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('blur', onFocusOut);
    return () => {
      ctl.dispose();
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('pointerout', onOut);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointerup', onUp);
      root.removeEventListener('pointercancel', onUp);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onFocusOut);
      root.removeEventListener('click', onClick);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('blur', onFocusOut);
    };
  }, [rootRef]);

  if (!bubble) return null;
  return (
    <div className="s3-hint" role="tooltip" style={{ left: bubble.left, top: bubble.top, maxWidth: 240 }}>
      {bubble.text}
    </div>
  );
}

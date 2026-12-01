// @node: F1.7
// Phase 4 Screen 1: one shared pointer tracker for the fireflies, the cursor light, and the
// mage's gaze. Listeners are passive and removed by dispose().

export interface PointerState {
  x: number;
  y: number;
  /** performance.now() of the last move; -Infinity until the first one. */
  lastMove: number;
  inside: boolean;
}

export interface PointerTracker {
  state: PointerState;
  /** Called after every pointer move (used to schedule a redraw when not animating). */
  onMove: (() => void) | null;
  dispose(): void;
}

export function createPointer(): PointerTracker {
  const state: PointerState = { x: 0, y: 0, lastMove: -Infinity, inside: false };
  const tracker: PointerTracker = { state, onMove: null, dispose };
  const move = (e: PointerEvent) => {
    state.x = e.clientX;
    state.y = e.clientY;
    state.lastMove = performance.now();
    state.inside = true;
    tracker.onMove?.();
  };
  const leave = (e: PointerEvent) => {
    if (e.relatedTarget === null) {
      state.inside = false;
      tracker.onMove?.();
    }
  };
  const opts: AddEventListenerOptions = { passive: true };
  window.addEventListener('pointermove', move, opts);
  window.addEventListener('pointerdown', move, opts);
  document.addEventListener('pointerout', leave, opts);
  function dispose() {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerdown', move);
    document.removeEventListener('pointerout', leave);
    tracker.onMove = null;
  }
  return tracker;
}

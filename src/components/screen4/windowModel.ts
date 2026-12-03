// @node: F17.4
// Pure helpers for the four Screen 4 windows: the count line in plain words, the accessible name, and the sill line
// (where skeletons stand and burning spiders crawl, F17.9), all in picture pixels.
import { WINDOW_FRAME_PICTURE as WF, type WindowPlace } from '../../config/screen4Limits';
import { areaLabel } from '../../store/shellView';

export type ScanStatus = 'idle' | 'running' | 'done' | 'failed';

/** What else the window says, set by the run (F17.10) and the victory (F17.13). */
export type WindowState = null | 'waiting' | 'stopped' | 'pending' | { complete: true; left: number };

export function windowLine(i: { scanStatus: ScanStatus; count: number; state?: WindowState }): string {
  const st = i.state ?? null;
  if (st && typeof st === 'object') return st.left > 0 ? `Complete, ${st.left} left` : 'Complete';
  if (st === 'waiting') return 'Waiting for you: open this window';
  if (st === 'stopped') return 'Stopped';
  if (st === 'pending') return 'Waiting for the current run';
  if (i.scanStatus === 'failed') return 'No scan result';
  if (i.scanStatus === 'running') return 'Scanning';
  if (i.scanStatus === 'idle') return 'Not scanned yet';
  if (i.count === 0) return 'No bugs found';
  return i.count === 1 ? '1 bug' : `${i.count} bugs`;
}

export function windowName(area: WindowPlace['area'], lit: boolean): string {
  return `${areaLabel(area)} window${lit ? ', active' : ''}`;
}

/** The frame's box in picture pixels. */
export function frameBox(p: WindowPlace): { x0: number; y0: number; x1: number; y1: number } {
  return { x0: p.cx - p.w / 2, y0: p.cy - p.w / 2, x1: p.cx + p.w / 2, y1: p.cy + p.w / 2 };
}

/** The top of the wooden sill plank, in picture pixels: y, and x from left to right end. */
export function sillOf(p: WindowPlace): { y: number; x0: number; x1: number } {
  const b = frameBox(p);
  return { y: b.y0 + p.w * WF.sillTop, x0: b.x0 + p.w * WF.sillX0, x1: b.x0 + p.w * WF.sillX1 };
}

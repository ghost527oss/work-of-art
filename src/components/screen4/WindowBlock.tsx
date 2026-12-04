// @node: F17.4
// One of the four broken wooden windows on Screen 4 (window-frame.png). A group, not one button, because its
// Stop and Complete buttons cannot sit inside another button:
//   - the title above the frame (with a flame mark when lit),
//   - the frame button: a lit window opens Screen 5 for its area; a dim one only says "Place a skeleton here first",
//   - Stop and Complete, only on a lit window (shown on hover or keyboard focus, which also lifts the window a
//     little; always shown on touch screens). A stopped window offers only Complete, a complete one neither (F17.10),
//   - the bug count line under the sill.
// Placed in picture pixels through the background map (CSS variables), so it stays on the web at every size.
import type { CSSProperties } from 'react';
import { SCREEN4_ASSETS, type WindowPlace } from '../../config/screen4Limits';
import { areaLabel } from '../../store/shellView';
import { Icon } from '../screen3/icons';
import { windowName, type WindowState } from './windowModel';

const FRAME_URL = `${import.meta.env.BASE_URL}${SCREEN4_ASSETS.windowFrame}`;
export const DIM_HINT = 'Place a skeleton here first';

export interface WindowBlockProps {
  place: WindowPlace;
  lit: boolean;
  /** The count line in plain words (windowLine). */
  line: string;
  onOpen(area: WindowPlace['area']): void;
  onDim(area: WindowPlace['area']): void;
  onStop(area: WindowPlace['area']): void;
  onComplete(area: WindowPlace['area']): void;
  /** @node: F17.6 A skeleton is picked: the frame places it here instead. */
  placing?: number | null;
  /** @node: F17.10 The window's crew state: a stopped window offers only Complete; a complete one offers neither. */
  state?: WindowState;
}

/** The state word on the group (CSS): working (lit, default), stopped, or complete. */
export function windowMode(state: WindowState | undefined): 'stopped' | 'complete' | null {
  if (state === 'stopped') return 'stopped';
  if (state && typeof state === 'object') return 'complete';
  return null;
}

export function WindowBlock({ place, lit, line, onOpen, onDim, onStop, onComplete, placing = null, state = null }: WindowBlockProps) {
  const { area } = place;
  // @node: F17.13 A complete window keeps its check and line after its skeletons jumped down (dim, unlit).
  const mode = lit ? windowMode(state) : windowMode(state) === 'complete' ? 'complete' : null;
  const label = areaLabel(area);
  const style = { '--cx': place.cx, '--cy': place.cy, '--w': place.w } as CSSProperties;
  return (
    <div className="s4-win" role="group" aria-label={windowName(area, lit)} data-area={area} data-lit={lit ? 'true' : 'false'} data-mode={mode ?? undefined} style={style}>
      <p className="s4-win-title" aria-hidden="true">
        {lit && mode === null && <Icon name="flame" size={14} className="s4-win-flame" />}
        {mode === 'stopped' && <Icon name="stop" size={12} className="s4-win-mark" />}
        {mode === 'complete' && <Icon name="check" size={14} className="s4-win-mark" />}
        <span>{label}</span>
      </p>
      <button
        type="button"
        className="s4-win-frame"
        aria-label={placing ? `Place Skeleton ${placing} on ${label}` : lit ? `Open ${label}` : `${label}: ${DIM_HINT.toLowerCase()}`}
        title={placing ? `Place Skeleton ${placing} here` : lit ? `Open ${label}` : DIM_HINT}
        onClick={() => (lit ? onOpen(area) : onDim(area))}
      >
        <span className="s4-win-light" aria-hidden="true" />
        <img className="s4-win-img" src={FRAME_URL} alt="" draggable={false} decoding="async" />
      </button>
      {lit && mode !== 'complete' && (
        <div className="s4-win-actions">
          {mode !== 'stopped' && (
            <button type="button" className="s4-win-act" onClick={() => onStop(area)} aria-label={`Stop ${label}`}>
              <Icon name="stop" size={12} />
              <span>Stop</span>
            </button>
          )}
          <button type="button" className="s4-win-act" onClick={() => onComplete(area)} aria-label={`Complete ${label}`}>
            <Icon name="check" size={13} />
            <span>Complete</span>
          </button>
        </div>
      )}
      <p className="s4-win-count">{line}</p>
    </div>
  );
}

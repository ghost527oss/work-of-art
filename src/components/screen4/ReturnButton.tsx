// @node: F17.3
// The one fixed control of Screen 4: a hollow round button laid exactly over the painted top-left ring (which already
// has an arrow drawn in it, so the button draws no second arrow). On hover and focus a thin gold ring lights up around
// it. The inline return icon shows only when the background picture failed to load (then there is no painted arrow).
import { SCREEN4_FRAMES } from '../../config/screen4Limits';
import { Icon } from '../screen3/icons';

const RET = SCREEN4_FRAMES.ret;

export interface ReturnButtonProps {
  onReturn(): void;
}

export function ReturnButton({ onReturn }: ReturnButtonProps) {
  return (
    <button
      type="button"
      className="s4-return"
      aria-label="Return to Studio"
      title="Return to Studio"
      onClick={onReturn}
      style={{ ['--cx' as string]: RET.cx, ['--cy' as string]: RET.cy, ['--r' as string]: RET.r }}
    >
      <svg className="s4-return__ring" viewBox="0 0 50 50" aria-hidden="true" focusable="false">
        <circle cx="25" cy="25" r="23.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      </svg>
      <Icon name="return" size={18} className="s4-return__mark" />
    </button>
  );
}

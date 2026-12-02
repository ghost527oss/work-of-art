// @node: F16.1
// A round icon button with no visible text. Its name is in `aria-label`; the same words (or `hint`) are the
// hover help shown after 2 seconds (HoverHint). `caption` adds a short visible word under the icon, used only
// inside pop-up windows where explanations belong.
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  icon: IconName;
  label: string;
  hint?: string;
  pressed?: boolean;
  caption?: string;
  size?: 'sm' | 'md' | 'lg';
  /** Drawn on top of the icon (for example the progress ring). */
  overlay?: ReactNode;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, hint, pressed, caption, size = 'md', overlay, className, type, ...rest },
  ref,
) {
  const classes = ['s3-btn', `s3-btn-${size}`];
  if (caption) classes.push('s3-btn-captioned');
  if (pressed) classes.push('is-on');
  if (className) classes.push(className);
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      className={classes.join(' ')}
      aria-label={label}
      data-hint={hint ?? label}
      {...(pressed === undefined ? {} : { 'aria-pressed': pressed })}
      {...rest}
    >
      <span className="s3-btn-face">
        <Icon name={icon} size={size === 'sm' ? 18 : size === 'lg' ? 26 : 22} />
        {overlay}
      </span>
      {caption && <span className="s3-btn-caption">{caption}</span>}
    </button>
  );
});

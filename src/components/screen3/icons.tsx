// @node: F16.1
// The Screen 3 icon set. Every icon is drawn here by hand as a small inline SVG (24 x 24 view box, stroke in
// `currentColor`, no colours of its own), so the button's CSS sets its colour. No emoji, no icon font, no image file.
import type { ReactElement } from 'react';

const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** Each entry returns the inner shapes of one icon. */
const SHAPES = {
  play: () => <path {...P} d="M8 5.5v13l10.5-6.5z" fill="currentColor" />,
  stop: () => <rect {...P} x="7" y="7" width="10" height="10" rx="1.6" fill="currentColor" />,
  settings: () => (
    <>
      <circle {...P} cx="12" cy="12" r="3.2" />
      <path {...P} d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" />
      <circle {...P} cx="12" cy="12" r="6.6" />
    </>
  ),
  palette: () => (
    <>
      <path {...P} d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2-1 1.5-2.1-.6-1.2.2-2.4 1.6-2.4h1.8a3.6 3.6 0 0 0 3.6-3.6C20.5 7.3 16.7 3.5 12 3.5z" />
      <circle cx="7.6" cy="11.2" r="1.25" fill="currentColor" />
      <circle cx="10.4" cy="7.4" r="1.25" fill="currentColor" />
      <circle cx="14.9" cy="7.6" r="1.25" fill="currentColor" />
    </>
  ),
  layers: () => (
    <>
      <path {...P} d="M12 3.8 3.5 8.3 12 12.8l8.5-4.5z" />
      <path {...P} d="m3.5 12.2 8.5 4.5 8.5-4.5" />
      <path {...P} d="m3.5 16 8.5 4.4 8.5-4.4" />
    </>
  ),
  clock: () => (
    <>
      <path {...P} d="M4.2 12a7.8 7.8 0 1 0 2.3-5.5" />
      <path {...P} d="M4 4.6v3.6h3.6" />
      <path {...P} d="M12 8v4.3l2.9 1.8" />
    </>
  ),
  download: () => (
    <>
      <path {...P} d="M12 4v10.5" />
      <path {...P} d="m7.6 10.4 4.4 4.4 4.4-4.4" />
      <path {...P} d="M4.5 16.5v2.2c0 .7.6 1.3 1.3 1.3h12.4c.7 0 1.3-.6 1.3-1.3v-2.2" />
    </>
  ),
  bot: () => (
    <>
      <rect {...P} x="4.5" y="7" width="15" height="12" rx="4" />
      <path {...P} d="M12 7V4.4M10.6 3.6h2.8" />
      <circle cx="9.3" cy="12" r="1.15" fill="currentColor" />
      <circle cx="14.7" cy="12" r="1.15" fill="currentColor" />
      <path {...P} d="M9.2 15.2c1.6 1.4 4 1.4 5.6 0" />
      <path {...P} d="M4.5 12.5H3M21 12.5h-1.5" />
    </>
  ),
  notebook: () => (
    <>
      <rect {...P} x="5.5" y="3.5" width="13" height="17" rx="1.8" />
      <path {...P} d="M3.8 7.5h3.4M3.8 12h3.4M3.8 16.5h3.4" />
      <path {...P} d="M10.5 8h5M10.5 11.5h5M10.5 15h3.2" />
    </>
  ),
  book: () => (
    <>
      <path {...P} d="M12 6.4C10.4 5 8 4.6 4 4.8v13.4c4-.2 6.4.2 8 1.6" />
      <path {...P} d="M12 6.4c1.6-1.4 4-1.8 8-1.6v13.4c-4-.2-6.4.2-8 1.6z" />
    </>
  ),
  skull: () => (
    <>
      <path {...P} d="M12 3.4c-4.4 0-7.4 3-7.4 7.1 0 2.4 1.1 4 2.6 5v2.6c0 .8.6 1.4 1.4 1.4h6.8c.8 0 1.4-.6 1.4-1.4v-2.6c1.5-1 2.6-2.6 2.6-5 0-4.1-3-7.1-7.4-7.1z" />
      <circle cx="9" cy="11.2" r="1.9" fill="currentColor" />
      <circle cx="15" cy="11.2" r="1.9" fill="currentColor" />
      <path {...P} d="m12 13.4-.9 1.8h1.8zM10 19.5v-2M14 19.5v-2" />
    </>
  ),
  grid: () => (
    <>
      <rect {...P} x="4" y="4" width="6.5" height="6.5" rx="1.4" />
      <rect {...P} x="13.5" y="4" width="6.5" height="6.5" rx="1.4" />
      <rect {...P} x="4" y="13.5" width="6.5" height="6.5" rx="1.4" />
      <rect {...P} x="13.5" y="13.5" width="6.5" height="6.5" rx="1.4" />
    </>
  ),
  brush: () => (
    <>
      <path {...P} d="M20 4 11.6 12.4" />
      <path {...P} d="M10.5 11.8c1.6 0 2.8 1.2 2.6 2.8-.3 2.8-3.5 4.8-8.6 4.9 1.1-1.2 1.2-2.6 1.4-3.9.3-2.1 2.2-3.8 4.6-3.8z" />
    </>
  ),
  arrows: () => <path {...P} d="m9.5 7-5 5 5 5M14.5 7l5 5-5 5" />,
  compare: () => (
    <>
      <rect {...P} x="3.5" y="5" width="17" height="14" rx="2" />
      <path {...P} d="M12 3v18" strokeDasharray="2 2.2" />
      <path {...P} d="m7.4 10.2-1.8 1.8 1.8 1.8M16.6 10.2l1.8 1.8-1.8 1.8" />
    </>
  ),
  swap: () => (
    <>
      <path {...P} d="M5 8.5h12.5M14.5 5.5l3 3-3 3" />
      <path {...P} d="M19 15.5H6.5M9.5 12.5l-3 3 3 3" />
    </>
  ),
  phone: () => (
    <>
      <rect {...P} x="7.2" y="3" width="9.6" height="18" rx="2.2" />
      <path {...P} d="M10.8 18h2.4" />
    </>
  ),
  tablet: () => (
    <>
      <rect {...P} x="4.6" y="3" width="14.8" height="18" rx="2.2" />
      <path {...P} d="M10.8 18h2.4" />
    </>
  ),
  laptop: () => (
    <>
      <rect {...P} x="5" y="5" width="14" height="10" rx="1.4" />
      <path {...P} d="M2.8 18.6h18.4l-1.6-3.2H4.4z" />
    </>
  ),
  lasso: () => (
    <>
      <ellipse {...P} cx="12.5" cy="9.5" rx="7.5" ry="5" strokeDasharray="2.6 2.2" />
      <path {...P} d="M7.8 13.4c-1.4 1.5-1.2 3.6.6 4.3 1.3.5 1.6 1.6 1 2.8" />
    </>
  ),
  pointer: () => <path {...P} d="m6 4 12 6.2-5.3 1.4 3.4 5.8-2.2 1.3-3.4-5.8L6.5 17z" />,
  bucket: () => (
    <>
      <path {...P} d="m11 3.8 7.4 7.4-6.6 6.6a1.6 1.6 0 0 1-2.3 0L4.4 12.7a1.6 1.6 0 0 1 0-2.3z" />
      <path {...P} d="M4.6 11.2h13.6" />
      <path {...P} d="M19.6 14.6s1.6 2 1.6 3.1a1.6 1.6 0 0 1-3.2 0c0-1.1 1.6-3.1 1.6-3.1z" />
    </>
  ),
  font: () => (
    <>
      <path {...P} d="M4.5 19 9.5 5h1L15.5 19" />
      <path {...P} d="M6.4 14h7.2" />
      <path {...P} d="M16.5 10.5h4M18.5 10.5V19" />
    </>
  ),
  drop: () => <path {...P} d="M12 3.8s-5.8 6.3-5.8 10.3a5.8 5.8 0 0 0 11.6 0C17.8 10.1 12 3.8 12 3.8z" />,
  resize: () => (
    <>
      <path {...P} d="M4 9V4h5M20 15v5h-5" />
      <path {...P} d="M4 4l6.5 6.5M20 20l-6.5-6.5" />
    </>
  ),
  spacing: () => (
    <>
      <rect {...P} x="3.5" y="3.5" width="17" height="17" rx="1.8" strokeDasharray="2.4 2" />
      <rect {...P} x="8" y="8" width="8" height="8" rx="1" />
    </>
  ),
  border: () => <rect {...P} x="4" y="4" width="16" height="16" rx="3" strokeWidth={2.6} />,
  shadow: () => (
    <>
      <rect {...P} x="4" y="4" width="12.5" height="12.5" rx="2" />
      <path {...P} d="M19.5 8v10.2c0 .7-.6 1.3-1.3 1.3H8" />
    </>
  ),
  shape: () => (
    <>
      <path {...P} d="m12 3.6 2.4 5 5.4.6-4 3.7 1.1 5.4L12 15.6l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z" />
    </>
  ),
  code: () => <path {...P} d="m8.5 7.5-4.5 4.5 4.5 4.5M15.5 7.5 20 12l-4.5 4.5M13.4 5.5l-2.8 13" />,
  window: () => (
    <>
      <rect {...P} x="3" y="4" width="18" height="16" rx="2.2" />
      <path {...P} d="M3 8.4h18" />
      <circle cx="5.9" cy="6.2" r=".7" fill="currentColor" />
      <circle cx="8.1" cy="6.2" r=".7" fill="currentColor" />
      <circle cx="10.3" cy="6.2" r=".7" fill="currentColor" />
      <path {...P} d="m9.8 11.6-2.4 2.4 2.4 2.4M14.2 11.6l2.4 2.4-2.4 2.4M12.8 11l-1.6 6" />
    </>
  ),
  home: () => (
    <>
      <path {...P} d="M4 11.2 12 4.5l8 6.7" />
      <path {...P} d="M6.4 9.4v9.8h4.2v-5h2.8v5h4.2V9.4" />
    </>
  ),
  reset: () => (
    <>
      <path {...P} d="M4.6 12a7.4 7.4 0 1 0 2.2-5.3" />
      <path {...P} d="M4.4 4.6v3.8h3.8" />
      <path {...P} d="m9.5 9.5 5 5M14.5 9.5l-5 5" />
    </>
  ),
  close: () => <path {...P} d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
  check: () => <path {...P} d="m5 12.5 4.4 4.4L19 7.4" />,
  warning: () => (
    <>
      <path {...P} d="M12 4.2 2.8 19.5h18.4z" />
      <path {...P} d="M12 10v4.4" />
      <circle cx="12" cy="17" r=".9" fill="currentColor" />
    </>
  ),
  refresh: () => (
    <>
      <path {...P} d="M19.4 12a7.4 7.4 0 1 1-2.2-5.3" />
      <path {...P} d="M19.6 4.6v3.8h-3.8" />
    </>
  ),
  save: () => (
    <>
      <path {...P} d="M5 4h11.4L20 7.6V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" />
      <path {...P} d="M8 4v4.6h7V4M7.5 20v-6h9v6" />
    </>
  ),
  archive: () => (
    <>
      <rect {...P} x="3.5" y="4" width="17" height="4.4" rx="1" />
      <path {...P} d="M5 8.4V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.4" />
      <path {...P} d="M12 11v6M9.6 14.6 12 17l2.4-2.4" />
    </>
  ),
  saveStop: () => (
    <>
      <path {...P} d="M4.5 4h9.4l3 3v4.5" />
      <path {...P} d="M4.5 4v15a1 1 0 0 0 1 1h6" />
      <rect x="14" y="14" width="6.5" height="6.5" rx="1.2" fill="currentColor" />
    </>
  ),
  folder: () => <path {...P} d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4.3l2 2.2H19a1.5 1.5 0 0 1 1.5 1.5V17a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17z" />,
  file: () => (
    <>
      <path {...P} d="M6.5 3.5h7.3l4.2 4.2v12.8H6.5z" />
      <path {...P} d="M13.5 3.5v4.5H18" />
    </>
  ),
  search: () => (
    <>
      <circle {...P} cx="10.5" cy="10.5" r="6" />
      <path {...P} d="m15 15 5 5" />
    </>
  ),
  info: () => (
    <>
      <circle {...P} cx="12" cy="12" r="8.5" />
      <path {...P} d="M12 11v5.5" />
      <circle cx="12" cy="7.8" r=".9" fill="currentColor" />
    </>
  ),
  collapse: () => <path {...P} d="m9 6 6 6-6 6" />,
  expand: () => <path {...P} d="m15 6-6 6 6 6" />,
  widen: () => (
    <>
      <path {...P} d="M4 12h16M7.5 8.5 4 12l3.5 3.5M16.5 8.5 20 12l-3.5 3.5" />
    </>
  ),
  checks: () => (
    <>
      <rect {...P} x="3.5" y="5" width="17" height="14" rx="2" />
      <path {...P} d="m7.5 12 2.6 2.6 5-5" />
      <path {...P} d="M17 9.5v5" strokeDasharray="1.6 1.6" />
    </>
  ),
  scripts: () => (
    <>
      <path {...P} d="M13 3 6.5 13.2H12L10.8 21l6.7-10.4H12z" />
    </>
  ),
  page: () => (
    <>
      <rect {...P} x="5" y="3.5" width="14" height="17" rx="1.6" />
      <path {...P} d="M8.5 8h7M8.5 11.5h7M8.5 15h4" />
    </>
  ),
  undo: () => <path {...P} d="M9 6.5 5 10.5l4 4M5.5 10.5H14a5 5 0 0 1 0 10h-3" />,
  redo: () => <path {...P} d="m15 6.5 4 4-4 4M18.5 10.5H10a5 5 0 0 0 0 10h3" />,
  branch: () => (
    <>
      <circle {...P} cx="7" cy="5.5" r="2" />
      <circle {...P} cx="7" cy="18.5" r="2" />
      <circle {...P} cx="17" cy="9" r="2" />
      <path {...P} d="M7 7.5v9" />
      <path {...P} d="M17 11c0 3-4 3.6-8.6 6" strokeDasharray="2 2" />
    </>
  ),
  console: () => (
    <>
      <rect {...P} x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path {...P} d="m7.5 9.5 3 2.5-3 2.5M12.5 15h4" />
    </>
  ),
} satisfies Record<string, () => ReactElement>;

export type IconName = keyof typeof SHAPES;
export const ICON_NAMES = Object.keys(SHAPES) as IconName[];

export function Icon({ name, size = 22, className }: { name: IconName; size?: number; className?: string }) {
  const Shape = SHAPES[name];
  return (
    <svg className={className ? `s3-icon ${className}` : 's3-icon'} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <Shape />
    </svg>
  );
}

// @node: F16.1
// @node: F17.3 (return: an arrow bending back to the left) and F17.4 (flame: the lit-window mark)
// The Screen 3 icon set. Every icon is drawn here by hand as a small inline SVG (24 x 24 view box, stroke in
// `currentColor`, no colours of its own), so the button's CSS sets its colour. No emoji, no icon font, no image file.
import type { ReactElement } from 'react';

const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** Each entry returns the inner shapes of one icon. */
const SHAPES = {
  play: () => <path {...P} d="M8 5.5v13l10.5-6.5z" fill="currentColor" />,
  stop: () => <rect {...P} x="7" y="7" width="10" height="10" rx="1.6" fill="currentColor" />,
  // @node: F17.11 The Screen 5 Stop / Complete menu: a stop square beside three menu lines.
  stopMenu: () => (
    <>
      <rect x="3.5" y="7.5" width="9" height="9" rx="1.6" fill="currentColor" />
      <path {...P} d="M15.5 8h5M15.5 12h5M15.5 16h5" />
    </>
  ),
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
  return: () => (
    <>
      <path {...P} d="M9.5 7.5 5 12l4.5 4.5" />
      <path {...P} d="M5.4 12H14a5 5 0 0 1 5 5v1.5" />
    </>
  ),
  flame: () => <path {...P} d="M12 20.5c3.3 0 5.6-2.3 5.6-5.4 0-2.8-1.9-4.6-3.1-6.6-.4 1.5-1.2 2.4-2.2 2.9.3-2.9-.9-5.6-3.3-7.9.2 3.2-1.4 4.9-2.7 6.6-.9 1.2-1.9 2.6-1.9 4.9 0 3.1 2.4 5.5 7.6 5.5z" />,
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
  zoomIn: () => (<><circle {...P} cx="10.5" cy="10.5" r="6" /><path {...P} d="m15 15 5 5M10.5 8v5M8 10.5h5" /></>),
  zoomOut: () => (<><circle {...P} cx="10.5" cy="10.5" r="6" /><path {...P} d="m15 15 5 5M8 10.5h5" /></>),
  fitScreen: () => <path {...P} d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M8.5 8.5h7v7h-7z" />,
  hand: () => <path {...P} d="M8 12V6.2a1.4 1.4 0 0 1 2.8 0V11M10.8 10.6V4.8a1.4 1.4 0 0 1 2.8 0v5.8M13.6 10.6V6a1.4 1.4 0 0 1 2.8 0v6M16.4 11.2V9a1.4 1.4 0 0 1 2.8 0v4.6c0 4-2.6 6.9-6.6 6.9-2.6 0-4-1.1-5.4-3L5 15a1.4 1.4 0 0 1 2.2-1.7L8 14.4" />,
  ruler: () => (<><rect {...P} x="3" y="8" width="18" height="8" rx="1.2" /><path {...P} d="M6.5 8v3M9.5 8v2M12.5 8v3M15.5 8v2M18.5 8v3" /></>),
  gridDots: () => (<>{[6, 12, 18].flatMap((x) => [6, 12, 18].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.3" fill="currentColor" />))}<rect {...P} x="3" y="3" width="18" height="18" rx="2" strokeOpacity="0.5" /></>),
  move: () => <path {...P} d="M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5" />,
  boxSelect: () => (<><rect {...P} x="4" y="4" width="16" height="16" rx="1" strokeDasharray="2.6 2.2" /><path {...P} d="m11 11 7 3-3 1-1 3z" /></>),
  handles: () => (<><rect {...P} x="6" y="6" width="12" height="12" /><rect x="3.5" y="3.5" width="4" height="4" fill="currentColor" /><rect x="16.5" y="16.5" width="4" height="4" fill="currentColor" /><path {...P} d="M12 6V2.5" /><circle cx="12" cy="2.5" r="1.4" fill="currentColor" /></>),
  pencil: () => (<><path {...P} d="M4 20l1.2-4.4L16.5 4.3a1.8 1.8 0 0 1 2.6 0l.6.6a1.8 1.8 0 0 1 0 2.6L8.4 18.8z" /><path {...P} d="m14.5 6.3 3.2 3.2" /></>),
  eraser: () => (<><path {...P} d="m9 20-5-5a1.6 1.6 0 0 1 0-2.3l8.7-8.7a1.6 1.6 0 0 1 2.3 0l5 5a1.6 1.6 0 0 1 0 2.3L12 19.3a2 2 0 0 1-1.4.7z" /><path {...P} d="M9 9.7 14.3 15M9 20h11" /></>),
  pen: () => (<><path {...P} d="M12 3 6.5 12.5 12 21l5.5-8.5z" /><circle {...P} cx="12" cy="12.5" r="1.6" /><path {...P} d="M12 3v7.9" /></>),
  rectangle: () => <rect {...P} x="4" y="6" width="16" height="12" rx="1.4" />,
  ellipse: () => <ellipse {...P} cx="12" cy="12" rx="8.5" ry="6.5" />,
  lineTool: () => <path {...P} d="M5 19 19 5" />,
  arrowTool: () => <path {...P} d="M5 19 19 5M10 5h9v9" />,
  polygon: () => <path {...P} d="m12 3.5 8 5.8-3 9.2H7L4 9.3z" />,
  text: () => <path {...P} d="M5 6V4.5h14V6M12 4.5v15M9 19.5h6" />,
  image: () => (<><rect {...P} x="3.5" y="5" width="17" height="14" rx="1.8" /><circle {...P} cx="9" cy="10" r="1.8" /><path {...P} d="m4 17 5-4.5 4 3.5 3-2.5 4 3.5" /></>),
  frame: () => <path {...P} d="M7 3v18M17 3v18M3 7h18M3 17h18" />,
  fill: () => (<><path {...P} d="M5 11.5 11.5 5l7 7L12 18.5a2 2 0 0 1-2.8 0L5 14.3a2 2 0 0 1 0-2.8z" /><path {...P} d="M5 12h13.2" /><path d="M20 15.5s1.6 2.1 1.6 3.2a1.6 1.6 0 0 1-3.2 0c0-1.1 1.6-3.2 1.6-3.2z" fill="currentColor" /></>),
  stroke: () => (<><rect {...P} x="4" y="4" width="16" height="16" rx="2" strokeWidth={3} /><rect {...P} x="9" y="9" width="6" height="6" rx="1" strokeOpacity="0.5" /></>),
  eyedropper: () => (<><path {...P} d="m14 4.5 5.5 5.5M16 8.5 7 17.5 4 20l2.5-3 9-9" /><path {...P} d="m13.5 6 4.5 4.5 1.5-1.5a2.1 2.1 0 0 0-3-3z" /></>),
  effects: () => (<><path {...P} d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /><circle {...P} cx="12" cy="12" r="3" /></>),
  opacity: () => (<><circle {...P} cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" /></>),
  radius: () => <path {...P} d="M4 20V11a7 7 0 0 1 7-7h9" />,
  align: () => (<><path {...P} d="M4 3v18" /><rect {...P} x="7" y="6" width="12" height="4" rx="1" /><rect {...P} x="7" y="14" width="7" height="4" rx="1" /></>),
  group: () => (<><rect {...P} x="3.5" y="3.5" width="17" height="17" rx="2" strokeDasharray="2.6 2.2" /><rect {...P} x="7" y="7" width="5" height="5" rx="0.8" /><rect {...P} x="12" y="12" width="5" height="5" rx="0.8" /></>),
  autolayout: () => (<><rect {...P} x="3.5" y="5" width="17" height="14" rx="2" /><rect {...P} x="6.5" y="8" width="4" height="8" rx="0.8" /><rect {...P} x="13.5" y="8" width="4" height="8" rx="0.8" /></>),
  copy: () => (<><rect {...P} x="8" y="8" width="12" height="12" rx="1.6" /><path {...P} d="M16 8V5.6A1.6 1.6 0 0 0 14.4 4H5.6A1.6 1.6 0 0 0 4 5.6v8.8A1.6 1.6 0 0 0 5.6 16H8" /></>),
  paste: () => (<><path {...P} d="M9 4.5H7A1.5 1.5 0 0 0 5.5 6v13A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V6A1.5 1.5 0 0 0 17 4.5h-2" /><rect {...P} x="9" y="3" width="6" height="3.2" rx="1" /></>),
  duplicate: () => (<><rect {...P} x="8" y="8" width="12" height="12" rx="1.6" /><path {...P} d="M14 11.5v5M11.5 14h5M16 8V5.6A1.6 1.6 0 0 0 14.4 4H5.6A1.6 1.6 0 0 0 4 5.6v8.8A1.6 1.6 0 0 0 5.6 16H8" /></>),
  crop: () => <path {...P} d="M6.5 2.5v14a1 1 0 0 0 1 1h14M2.5 6.5h14a1 1 0 0 1 1 1v14" />,
  flip: () => <path {...P} d="M12 3v18M9 6 3.5 17.5H9zM15 6l5.5 11.5H15z" />,
  rotate: () => (<><path {...P} d="M19.4 13A7.5 7.5 0 1 1 17 6.6" /><path {...P} d="M19.6 3.5v4.2h-4.2" /></>),
  export: () => (<><path {...P} d="M12 15V3.5M7.6 7.9 12 3.5l4.4 4.4" /><path {...P} d="M4.5 13.5v5.2c0 .7.6 1.3 1.3 1.3h12.4c.7 0 1.3-.6 1.3-1.3v-5.2" /></>),
  background: () => (<><rect {...P} x="3" y="4" width="18" height="16" rx="2" /><path {...P} d="m3.5 16 5-5 4 4 2.5-2.5 5.5 5.5" /><circle cx="16" cy="8.5" r="1.6" fill="currentColor" /></>),
  pages: () => (<><rect {...P} x="7" y="3" width="13" height="16" rx="1.6" /><path {...P} d="M4 6.5V20a1 1 0 0 0 1 1h11" /></>),
  eye: () => (<><path {...P} d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle {...P} cx="12" cy="12" r="2.8" /></>),
  eyeOff: () => (<><path {...P} d="M3.5 4.5 20.5 19.5M10 6c.6-.2 1.3-.3 2-.3 6 0 9.5 6.3 9.5 6.3a17 17 0 0 1-3 3.6M6.2 7.6A16 16 0 0 0 2.5 12S6 18.5 12 18.5c1.7 0 3.1-.5 4.4-1.2" /></>),
  lock: () => (<><rect {...P} x="5" y="10.5" width="14" height="10" rx="1.6" /><path {...P} d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></>),
  unlock: () => (<><rect {...P} x="5" y="10.5" width="14" height="10" rx="1.6" /><path {...P} d="M8 10.5V7.5a4 4 0 0 1 7.6-1.7" /></>),
  up: () => <path {...P} d="m6 14 6-6 6 6" />,
  down: () => <path {...P} d="m6 10 6 6 6-6" />,
  trash: () => <path {...P} d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6" />,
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

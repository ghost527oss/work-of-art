// @node: F17.5
// Four thin silk strands from the preview box's right edge to the four windows' sills, drawn over the painted web.
// A lit window's strand glows gold; a dim one stays faint. Paths are pure and rebuilt only when the map changes.
import { SCREEN4_FRAMES, SCREEN4_WINDOWS } from '../../config/screen4Limits';
import type { AreaId } from '../../store/shellView';
import { toScreen, type BgMap } from './bgMap';
import { sillOf } from './windowModel';

/** Where each strand leaves the preview box (picture px down its right edge), in window order. */
export const STRAND_ANCHORS: readonly number[] = [322, 360, 405, 448];

export interface Strand { area: AreaId; d: string; cross: string }

/** A sagging quadratic curve from `a` to `b`, plus two short cross threads at 35% and 70% of it. Pure. */
export function strandPath(a: { x: number; y: number }, b: { x: number; y: number }): { d: string; cross: string } {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2 + 0.06 * len;
  const at = (t: number) => ({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * cx + t * t * b.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * cy + t * t * b.y });
  const r = (v: number) => Math.round(v * 10) / 10;
  const tick = (t: number) => {
    const p = at(t);
    const q = at(t + 0.02);
    const nx = -(q.y - p.y);
    const ny = q.x - p.x;
    const n = Math.hypot(nx, ny) || 1;
    const h = Math.min(12, len * 0.02);
    return `M${r(p.x - (nx / n) * h)} ${r(p.y - (ny / n) * h)}L${r(p.x + (nx / n) * h)} ${r(p.y + (ny / n) * h)}`;
  };
  return { d: `M${r(a.x)} ${r(a.y)}Q${r(cx)} ${r(cy)} ${r(b.x)} ${r(b.y)}`, cross: `${tick(0.35)}${tick(0.7)}` };
}

export function strandsFor(map: BgMap): Strand[] {
  const edge = SCREEN4_FRAMES.preview.x1;
  return SCREEN4_WINDOWS.map((w, i) => {
    const sill = sillOf(w);
    const p = strandPath(toScreen(map, edge, STRAND_ANCHORS[i]!), toScreen(map, sill.x0 + 6, sill.y - 4));
    return { area: w.area, ...p };
  });
}

export function WebStrands({ map, lit }: { map: BgMap; lit: readonly AreaId[] }) {
  return (
    <svg className="s4-strands" aria-hidden="true" focusable="false">
      {strandsFor(map).map((s) => (
        <g key={s.area} className={lit.includes(s.area) ? 's4-strand s4-strand--lit' : 's4-strand'} data-area={s.area}>
          <path className="s4-strand__glow" d={s.d} />
          <path className="s4-strand__line" d={s.d} />
          <path className="s4-strand__cross" d={s.cross} />
        </g>
      ))}
    </svg>
  );
}

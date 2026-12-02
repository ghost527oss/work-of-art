// @node: F16.15
// Export of the Edit canvas board as SVG, PNG or PDF. The SVG is built from plain numbers, validated colours and
// escaped text; PNG draws that SVG onto a canvas; PDF wraps the PNG-quality picture (as JPEG) in a one-page PDF
// written here (no library).

export interface BoardObject { left: number; top: number; width: number; height: number; fill?: string; stroke?: string; radius?: number; text?: string; color?: string; fontSize?: number }
export interface Board { width: number; height: number; background?: string; objects: BoardObject[] }

const HEX = /^#[0-9a-f]{6}$/i;
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v: number) => Math.round((Number.isFinite(v) ? v : 0) * 10) / 10;

export function boardSvg(b: Board): string {
  const w = Math.max(1, Math.min(10000, n(b.width)));
  const h = Math.max(1, Math.min(20000, n(b.height)));
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`];
  parts.push(`<rect width="${w}" height="${h}" fill="${b.background && HEX.test(b.background) ? b.background : '#ffffff'}"/>`);
  for (const o of b.objects.slice(0, 2000)) {
    const fill = o.fill && HEX.test(o.fill) ? o.fill : 'none';
    const stroke = o.stroke && HEX.test(o.stroke) ? ` stroke="${o.stroke}"` : '';
    if (fill !== 'none' || stroke) parts.push(`<rect x="${n(o.left)}" y="${n(o.top)}" width="${n(o.width)}" height="${n(o.height)}" rx="${n(o.radius ?? 0)}" fill="${fill}"${stroke}/>`);
    if (o.text) parts.push(`<text x="${n(o.left + 2)}" y="${n(o.top + (o.fontSize ?? 14))}" font-size="${n(o.fontSize ?? 14)}" fill="${o.color && HEX.test(o.color) ? o.color : '#000000'}" font-family="sans-serif">${esc(o.text.slice(0, 200))}</text>`);
  }
  parts.push('</svg>');
  return parts.join('');
}

/** A one-page PDF that shows one JPEG picture at `w x h` points. */
export function jpegPdf(jpeg: Uint8Array, imgW: number, imgH: number, w: number, h: number): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (b: Uint8Array) => { chunks.push(b); size += b.length; };
  const text = (t: string) => push(enc.encode(t));
  const obj = (id: number, body: () => void) => { offsets[id] = size; text(`${id} 0 obj\n`); body(); text('\nendobj\n'); };
  const content = `q ${n(w)} 0 0 ${n(h)} 0 0 cm /Im1 Do Q`;
  text('%PDF-1.4\n');
  obj(1, () => text('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => text('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
  obj(3, () => text(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(w)} ${n(h)}] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>`));
  obj(4, () => { text(`<< /Type /XObject /Subtype /Image /Width ${Math.round(imgW)} /Height ${Math.round(imgH)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`); push(jpeg); text('\nendstream'); });
  obj(5, () => text(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
  const xref = size;
  text(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map((i) => `${String(offsets[i]).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}

/** Draws the SVG onto a canvas (browser only). Resolves with the canvas, or null. */
export async function svgToCanvas(svg: string, w: number, h: number): Promise<HTMLCanvasElement | null> {
  try {
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const img = new Image();
    await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error('bad svg')); img.src = url; });
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.min(4000, Math.round(w)));
    c.height = Math.max(1, Math.min(8000, Math.round(h)));
    const g = c.getContext('2d');
    if (!g) return null;
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } catch {
    return null;
  }
}

export async function canvasBytes(c: HTMLCanvasElement, type: 'image/png' | 'image/jpeg'): Promise<Uint8Array | null> {
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, type, 0.9));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

import { describe, expect, it } from 'vitest';
import { cleanMeta, MAX_STROKES, MAX_STROKE_POINTS, type Stroke } from '../src/domain/files';
import { eraseAt, pointWidth, simplify, strokeHit } from '../src/media/ink';
import { applyFilter, applyH, buildPdf, checkQuad, defaultQuad, detectCorners, homography, outputSize, warp, type Pixels, type Quad } from '../src/media/scan';

const base = { id: 'file_abc123', noteId: 'note_abc123', name: 'a.png', mime: 'image/png', size: 1, createdAt: 1, kind: 'image' as const };
const stroke = (points: Stroke['points'], extra: Partial<Stroke> = {}): Stroke => ({ color: '#1D5FA8', width: 0.006, points, ...extra });

describe('ink', () => {
  it('pen pressure sets width, a mouse keeps the base width', () => {
    expect(pointWidth(0.01, [0.5, 0.5, 0])).toBeCloseTo(0.0035); expect(pointWidth(0.01, [0.5, 0.5, 1])).toBeCloseTo(0.0165);
    expect(pointWidth(0.01, [0.5, 0.5])).toBe(0.01);
  });
  it('hit test measures distance to the segment, and corrects for the page shape', () => {
    const s = stroke([[0.1, 0.5], [0.9, 0.5]]);
    expect(strokeHit(s, 0.5, 0.52, 0.03, 1)).toBe(true);
    expect(strokeHit(s, 0.5, 0.6, 0.03, 1)).toBe(false);
    expect(strokeHit(s, 0.95, 0.5, 0.03, 1)).toBe(false);
  });
  it('eraseAt removes only the touched stroke and returns the same array when nothing is hit', () => {
    const a = stroke([[0.1, 0.1], [0.2, 0.1]]); const b = stroke([[0.1, 0.8], [0.2, 0.8]]); const list = [a, b];
    expect(eraseAt(list, 0.15, 0.1, 0.02, 1)).toEqual([b]);
    expect(eraseAt(list, 0.5, 0.5, 0.02, 1)).toBe(list);
  });
  it('simplify keeps both ends and drops points closer than the tolerance', () => {
    const out = simplify([[0, 0], [0.0001, 0], [0.0002, 0], [0.3, 0.2, 0.5]]);
    expect(out[0]).toEqual([0, 0]); expect(out[out.length - 1]).toEqual([0.3, 0.2, 0.5]); expect(out.length).toBe(2);
  });
  it('cleanMeta accepts 2- and 3-value points, clamps, rounds and caps', () => {
    const m = cleanMeta({ ...base, ink: [{ color: '#112233', width: 0.5, points: [[0.123456789, 2], [-1, 0.5, 3], [0.5, 0.5, 0.33333333], [1] as never, 'x' as never] }] });
    const s = m!.ink![0];
    expect(s.width).toBe(0.05);
    expect(s.points).toEqual([[0.1235, 1], [0, 0.5, 1], [0.5, 0.5, 0.3333]]);
    const many = cleanMeta({ ...base, ink: Array.from({ length: MAX_STROKES + 50 }, () => stroke([[0, 0]])) });
    expect(many!.ink!.length).toBe(MAX_STROKES);
    const long = cleanMeta({ ...base, ink: [stroke(Array.from({ length: MAX_STROKE_POINTS + 10 }, () => [0.5, 0.5] as [number, number]))] });
    expect(long!.ink![0].points.length).toBe(MAX_STROKE_POINTS);
    expect(cleanMeta({ ...base, ink: [{ color: 'red', width: 0.01, points: [[0, 0]] }] })!.ink![0].color).toMatch(/^#[0-9a-f]{6}$/i);
  });
  it('cleanMeta keeps sketch and a whole-number version only', () => {
    expect(cleanMeta({ ...base, sketch: true, version: 3 })).toMatchObject({ sketch: true, version: 3 });
    const bad = cleanMeta({ ...base, sketch: 'yes' as never, version: 1.5 as never })!;
    expect(bad.sketch).toBeUndefined(); expect(bad.version).toBeUndefined();
  });
});

const solid = (w: number, h: number, v: number): Pixels => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(v) });
function page(w: number, h: number, q: Quad): Pixels { // dark background, white quadrilateral page
  const p = solid(w, h, 30);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let inside = true;
    for (let i = 0; i < 4; i++) { const a = q[i]; const b = q[(i + 1) % 4]; if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) inside = false; }
    if (inside) { const o = (y * w + x) * 4; p.data[o] = p.data[o + 1] = p.data[o + 2] = 240; }
  }
  for (let i = 3; i < p.data.length; i += 4) p.data[i] = 255;
  return p;
}
const Q: Quad = [{ x: 60, y: 40 }, { x: 330, y: 70 }, { x: 350, y: 270 }, { x: 40, y: 250 }];

describe('scanning', () => {
  it('homography maps the four corners exactly', () => {
    const to = [{ x: 0, y: 0 }, { x: 99, y: 0 }, { x: 99, y: 149 }, { x: 0, y: 149 }];
    const H = homography(Q, to);
    Q.forEach((p, i) => { const r = applyH(H, p); expect(r.x).toBeCloseTo(to[i].x, 6); expect(r.y).toBeCloseTo(to[i].y, 6); });
  });
  it('rejects crossed, tiny and collapsed corners, accepts a normal page', () => {
    expect(checkQuad(Q, 400, 300)).toBeNull();
    expect(checkQuad([Q[0], Q[2], Q[1], Q[3]], 400, 300)).toMatch(/cross/);
    expect(checkQuad([Q[0], Q[3], Q[2], Q[1]], 400, 300)).toMatch(/wrong order/); // mirrored page
    expect(checkQuad([{ x: 10, y: 10 }, { x: 40, y: 10 }, { x: 40, y: 40 }, { x: 10, y: 40 }], 400, 300)).toMatch(/small/);
    expect(checkQuad([Q[0], Q[0], Q[2], Q[3]], 400, 300)).not.toBeNull();
    expect(checkQuad([{ x: NaN, y: 0 }, Q[1], Q[2], Q[3]], 400, 300)).not.toBeNull();
    expect(checkQuad(defaultQuad(400, 300), 400, 300)).toBeNull();
  });
  it('caps the output size at 2048 on the long side and keeps the shape', () => {
    const big: Quad = [{ x: 0, y: 0 }, { x: 8000, y: 0 }, { x: 8000, y: 4000 }, { x: 0, y: 4000 }];
    expect(outputSize(big)).toEqual({ w: 2048, h: 1024 });
    expect(outputSize(Q).w).toBeLessThan(2048);
  });
  it('warp flattens the page: output is bright, the background is not pulled in', () => {
    const src = page(400, 300, Q); const out = warp(src, Q, 120, 160);
    let dark = 0; for (let i = 0; i < out.data.length; i += 4) if (out.data[i] < 120) dark++;
    expect(dark / (120 * 160)).toBeLessThan(0.03);
  });
  it('auto-detect finds the corners of a bright page on a dark table', () => {
    const q = detectCorners(page(400, 300, Q))!;
    expect(q).not.toBeNull();
    q.forEach((p, i) => expect(Math.hypot(p.x - Q[i].x, p.y - Q[i].y)).toBeLessThan(18));
    expect(detectCorners(solid(200, 200, 128))).toBeNull();
  });
  it('black and white keeps writing dark on a shadowed page', () => {
    const w = 80; const h = 80; const p = solid(w, h, 0); // brightness ramp (shadow) with a dark mark
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = 120 + x * 1.5; const o = (y * w + x) * 4; p.data[o] = p.data[o + 1] = p.data[o + 2] = v; p.data[o + 3] = 255; }
    for (let x = 30; x < 34; x++) for (let y = 20; y < 60; y++) { const o = (y * w + x) * 4; p.data[o] = p.data[o + 1] = p.data[o + 2] = 60; }
    const bw = applyFilter(p, 'bw');
    expect(bw.data[(40 * w + 32) * 4]).toBe(0); expect(bw.data[(40 * w + 70) * 4]).toBe(255); expect(bw.data[(40 * w + 5) * 4]).toBe(255);
    expect(applyFilter(p, 'grey').data[0]).toBe(applyFilter(p, 'grey').data[1]);
  });
  it('PDF: xref offsets point at the object headers and the page count is right', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const pdf = buildPdf([{ jpeg, w: 100, h: 140 }, { jpeg, w: 100, h: 140 }]);
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    const start = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(start, start + 4)).toBe('xref');
    const rows = [...text.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(rows.length).toBe(8);
    rows.forEach((off, i) => expect(text.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
    expect(text).toContain('/Count 2');
  });
});

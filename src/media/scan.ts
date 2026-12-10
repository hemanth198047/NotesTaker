/** Document scanning maths. Everything works on plain { width, height, data } pixel buffers so it runs in tests as well as the browser. */
export interface Pt { x: number; y: number }
export interface Pixels { width: number; height: number; data: Uint8ClampedArray }
export type Quad = [Pt, Pt, Pt, Pt]; // top-left, top-right, bottom-right, bottom-left
export type Filter = 'color' | 'grey' | 'bw';

export const MAX_SCAN_SIDE = 2048;

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** Why four corners cannot make a page, or null when they can. Corners are in pixels of an image `w` x `h`. */
export function checkQuad(q: Quad, w: number, h: number): string | null {
  if (q.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return 'The corners are not valid.';
  const signs = [cross(q[0], q[1], q[2]), cross(q[1], q[2], q[3]), cross(q[2], q[3], q[0]), cross(q[3], q[0], q[1])];
  if (signs.every((s) => s < 0)) return 'The corners are in the wrong order, so the page would come out mirrored. Put top-left, top-right, bottom-right and bottom-left clockwise.';
  if (!signs.every((s) => s > 0)) return 'The corners cross over or fold back. Drag them to the four corners of the page, in order.';
  const area = (signs[0] + cross(q[0], q[2], q[3])) / 2;
  if (area < w * h * 0.02) return 'The marked area is too small to be a page.';
  if (q.some((p, i) => dist(p, q[(i + 1) % 4]) < 12)) return 'Two corners are on top of each other.';
  return null;
}

/** Size of the flattened page: average of opposite edges, scaled down so the longer side is at most `max`. */
export function outputSize(q: Quad, max = MAX_SCAN_SIDE): { w: number; h: number } {
  const w = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2; const h = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** Solves for the 3x3 projective map taking the four `from` points to the four `to` points (h22 fixed at 1). */
export function homography(from: Pt[], to: Pt[]): number[] {
  const A: number[][] = []; const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i]; const { x: u, y: v } = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  for (let c = 0; c < 8; c++) { // Gaussian elimination with partial pivoting
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    if (Math.abs(A[c][c]) < 1e-12) throw new Error('The corners do not describe a flat page.');
    for (let r = c + 1; r < 8; r++) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
  }
  const x = new Array<number>(8).fill(0);
  for (let r = 7; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < 8; k++) s -= A[r][k] * x[k]; x[r] = s / A[r][r]; }
  return [...x, 1];
}
export const applyH = (H: number[], p: Pt): Pt => { const d = H[6] * p.x + H[7] * p.y + H[8]; return { x: (H[0] * p.x + H[1] * p.y + H[2]) / d, y: (H[3] * p.x + H[4] * p.y + H[5]) / d }; };

/** Flattens the quadrilateral `q` of `src` into a w x h upright page, sampling smoothly. */
export function warp(src: Pixels, q: Quad, w: number, h: number): Pixels {
  const H = homography([{ x: 0, y: 0 }, { x: w - 1, y: 0 }, { x: w - 1, y: h - 1 }, { x: 0, y: h - 1 }], q); // page pixel -> source pixel
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = applyH(H, { x, y });
    const o = (y * w + x) * 4;
    const sx = Math.min(src.width - 1.001, Math.max(0, p.x)); const sy = Math.min(src.height - 1.001, Math.max(0, p.y));
    const x0 = Math.floor(sx); const y0 = Math.floor(sy); const fx = sx - x0; const fy = sy - y0;
    const i00 = (y0 * src.width + x0) * 4; const i10 = i00 + 4; const i01 = i00 + src.width * 4; const i11 = i01 + 4;
    for (let c = 0; c < 3; c++) out[o + c] = src.data[i00 + c] * (1 - fx) * (1 - fy) + src.data[i10 + c] * fx * (1 - fy) + src.data[i01 + c] * (1 - fx) * fy + src.data[i11 + c] * fx * fy;
    out[o + 3] = 255;
  }
  return { width: w, height: h, data: out };
}

const lum = (d: Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/** Colour as shot, grey, or black and white (each pixel compared with the average around it, so shadows do not turn the page black). */
export function applyFilter(src: Pixels, f: Filter): Pixels {
  const { width: w, height: h } = src; const out = new Uint8ClampedArray(src.data);
  if (f === 'color') return { width: w, height: h, data: out };
  const g = new Float32Array(w * h); for (let i = 0; i < w * h; i++) g[i] = lum(src.data, i * 4);
  if (f === 'grey') { for (let i = 0; i < w * h; i++) { out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = g[i]; } return { width: w, height: h, data: out }; }
  const I = new Float64Array((w + 1) * (h + 1)); // integral image
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; } }
  const r = Math.max(4, Math.round(Math.max(w, h) / 24));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - r); const x1 = Math.min(w, x + r + 1); const y0 = Math.max(0, y - r); const y1 = Math.min(h, y + r + 1);
    const mean = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    const v = g[y * w + x] < mean * 0.9 ? 0 : 255; const o = (y * w + x) * 4;
    out[o] = out[o + 1] = out[o + 2] = v;
  }
  return { width: w, height: h, data: out };
}

/** Shrinks to at most `max` on the longer side by averaging (box filter). */
export function downscale(src: Pixels, max: number): Pixels & { k: number } {
  const k = Math.min(1, max / Math.max(src.width, src.height));
  if (k === 1) return { ...src, k: 1 };
  const w = Math.max(1, Math.round(src.width * k)); const h = Math.max(1, Math.round(src.height * k)); const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx0 = Math.floor(x / k); const sx1 = Math.max(sx0 + 1, Math.floor((x + 1) / k)); const sy0 = Math.floor(y / k); const sy1 = Math.max(sy0 + 1, Math.floor((y + 1) / k));
    let r = 0; let g = 0; let b = 0; let n = 0;
    for (let yy = sy0; yy < Math.min(sy1, src.height); yy++) for (let xx = sx0; xx < Math.min(sx1, src.width); xx++) { const i = (yy * src.width + xx) * 4; r += src.data[i]; g += src.data[i + 1]; b += src.data[i + 2]; n++; }
    const o = (y * w + x) * 4; data[o] = r / n; data[o + 1] = g / n; data[o + 2] = b / n; data[o + 3] = 255;
  }
  return { width: w, height: h, data, k };
}

/**
 * Best guess at the four corners of a sheet of paper: the largest bright area, from its extreme points.
 * Returns null when there is no clear page, so the caller can fall back to a rectangle the person adjusts.
 */
export function detectCorners(src: Pixels): Quad | null {
  const s = downscale(src, 200); const { width: w, height: h } = s; const n = w * h;
  const g = new Uint8Array(n); const hist = new Array<number>(256).fill(0);
  for (let i = 0; i < n; i++) { g[i] = lum(s.data, i * 4); hist[g[i]]++; }
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let wB = 0; let sB = 0; let best = 0; let thr = 128; // Otsu's threshold
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB; const mF = (sum - sB) / wF; const v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; thr = t; } }
  const seen = new Uint8Array(n); let comp: number[] = [];
  for (let i = 0; i < n; i++) {
    if (seen[i] || g[i] <= thr) continue;
    const stack = [i]; const cur: number[] = []; seen[i] = 1;
    while (stack.length) {
      const p = stack.pop()!; cur.push(p); const x = p % w; const y = (p - x) / w;
      if (x > 0 && !seen[p - 1] && g[p - 1] > thr) { seen[p - 1] = 1; stack.push(p - 1); }
      if (x < w - 1 && !seen[p + 1] && g[p + 1] > thr) { seen[p + 1] = 1; stack.push(p + 1); }
      if (y > 0 && !seen[p - w] && g[p - w] > thr) { seen[p - w] = 1; stack.push(p - w); }
      if (y < h - 1 && !seen[p + w] && g[p + w] > thr) { seen[p + w] = 1; stack.push(p + w); }
    }
    if (cur.length > comp.length) comp = cur;
  }
  if (comp.length < n * 0.15 || comp.length > n * 0.97) return null;
  let tl = comp[0]; let tr = comp[0]; let br = comp[0]; let bl = comp[0];
  const xy = (p: number): [number, number] => [p % w, Math.floor(p / w)];
  for (const p of comp) {
    const [x, y] = xy(p);
    if (x + y < xy(tl)[0] + xy(tl)[1]) tl = p; if (x - y > xy(tr)[0] - xy(tr)[1]) tr = p;
    if (x + y > xy(br)[0] + xy(br)[1]) br = p; if (x - y < xy(bl)[0] - xy(bl)[1]) bl = p;
  }
  const f = (p: number): Pt => { const [x, y] = xy(p); return { x: ((x + 0.5) / w) * src.width, y: ((y + 0.5) / h) * src.height }; };
  const q: Quad = [f(tl), f(tr), f(br), f(bl)];
  return checkQuad(q, src.width, src.height) ? null : q;
}

export const defaultQuad = (w: number, h: number): Quad => [{ x: w * 0.06, y: h * 0.06 }, { x: w * 0.94, y: h * 0.06 }, { x: w * 0.94, y: h * 0.94 }, { x: w * 0.06, y: h * 0.94 }];

/** A PDF with one JPEG per page. Page width is 595 pt (A4); height follows the picture. Offsets are counted in bytes. */
export function buildPdf(pages: { jpeg: Uint8Array; w: number; h: number }[]): Uint8Array {
  const enc = new TextEncoder(); const chunks: Uint8Array[] = []; const offsets: number[] = []; let len = 0;
  const push = (b: Uint8Array | string) => { const u = typeof b === 'string' ? enc.encode(b) : b; chunks.push(u); len += u.length; };
  const obj = (n: number, body: Uint8Array | string, dict?: string) => {
    offsets[n] = len; push(`${n} 0 obj\n`);
    if (dict !== undefined) { push(`<< ${dict} /Length ${(body as Uint8Array).length} >>\nstream\n`); push(body); push('\nendstream'); } else push(body);
    push('\nendobj\n');
  };
  const total = 2 + pages.length * 3;
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  pages.forEach((p, i) => {
    const pageN = 3 + i * 3; const contentN = pageN + 1; const imgN = pageN + 2;
    const W = 595; const H = Math.round((595 * p.h) / p.w * 100) / 100;
    obj(pageN, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${contentN} 0 R /Resources << /XObject << /Im0 ${imgN} 0 R >> >> >>`);
    const content = enc.encode(`q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`);
    obj(contentN, content, '');
    obj(imgN, p.jpeg, `/Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`);
  });
  const xref = len;
  push(`xref\n0 ${total + 1}\n0000000000 65535 f \n`);
  for (let n = 1; n <= total; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${total + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  const out = new Uint8Array(len); let at = 0; for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

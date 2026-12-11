import type { InkPoint } from './files';

/** E09: turns a rough hand-drawn line, box, ellipse or triangle into the clean shape. Works on one finished stroke; returns null when it is not clearly one of them. */
export type ShapeKind = 'line' | 'rectangle' | 'ellipse' | 'triangle';
export interface Snapped { kind: ShapeKind; points: InkPoint[] }
type P = [number, number];

const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function pathLength(p: P[]) { let s = 0; for (let i = 1; i < p.length; i++) s += dist(p[i - 1], p[i]); return s; }
function segDist(p: P, a: P, b: P) {
  const dx = b[0] - a[0]; const dy = b[1] - a[1]; const l2 = dx * dx + dy * dy; if (!l2) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)); return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}
/** Douglas-Peucker. */
function dp(p: P[], eps: number): P[] {
  if (p.length < 3) return p;
  let idx = 0; let max = 0;
  for (let i = 1; i < p.length - 1; i++) { const d = segDist(p[i], p[0], p[p.length - 1]); if (d > max) { max = d; idx = i; } }
  if (max <= eps) return [p[0], p[p.length - 1]];
  return [...dp(p.slice(0, idx + 1), eps).slice(0, -1), ...dp(p.slice(idx), eps)];
}

/** `aspect` is width divided by height of the page, so a circle drawn on a wide page is still measured as a circle. */
export function snapShape(points: InkPoint[], aspect = 1): Snapped | null {
  if (points.length < 6) return null;
  const pts: P[] = points.map((q) => [q[0] * aspect, q[1]]);
  const xs = pts.map((q) => q[0]); const ys = pts.map((q) => q[1]);
  const x0 = Math.min(...xs); const x1 = Math.max(...xs); const y0 = Math.min(...ys); const y1 = Math.max(...ys);
  const w = x1 - x0; const h = y1 - y0; const D = Math.hypot(w, h); const len = pathLength(pts);
  if (D < 0.04 || len < 0.06) return null;
  const back = (q: P[]): InkPoint[] => q.map(([x, y]) => [x / aspect, y]);
  const first = pts[0]; const last = pts[pts.length - 1];
  const closed = dist(first, last) < 0.22 * len;

  if (!closed) {
    const worst = Math.max(...pts.map((q) => segDist(q, first, last)));
    return len / dist(first, last) < 1.12 && worst < 0.045 * D ? { kind: 'line', points: back([first, last]) } : null;
  }
  if (len < 0.15 * Math.max(1, aspect)) return null; // a tiny scribble, not a shape
  const cx = (x0 + x1) / 2; const cy = (y0 + y1) / 2; const a = Math.max(w / 2, 1e-6); const b = Math.max(h / 2, 1e-6);
  const ellErr = pts.reduce((s, q) => s + Math.abs(Math.hypot((q[0] - cx) / a, (q[1] - cy) / b) - 1), 0) / pts.length;
  const rectErr = pts.reduce((s, q) => s + Math.min(q[0] - x0, x1 - q[0], q[1] - y0, y1 - q[1]), 0) / pts.length / D;
  const tri = dp([...pts, first], 0.07 * D);
  const triOk = tri.length === 4 && dist(tri[0], tri[3]) < 0.25 * D;
  const triErr = triOk ? Math.max(...pts.map((q) => Math.min(segDist(q, tri[0], tri[1]), segDist(q, tri[1], tri[2]), segDist(q, tri[2], tri[0])))) / D : 1;
  if (triOk && triErr < 0.05 && ellErr > 0.1 && rectErr > 0.05) return { kind: 'triangle', points: back([tri[0], tri[1], tri[2], tri[0]]) };
  if (rectErr < 0.045 && rectErr < ellErr * 0.5) return { kind: 'rectangle', points: back([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]) };
  if (ellErr < 0.13) { const out: P[] = []; for (let i = 0; i <= 48; i++) { const t = (i / 48) * Math.PI * 2; out.push([cx + a * Math.cos(t), cy + b * Math.sin(t)]); } return { kind: 'ellipse', points: back(out) }; }
  return null;
}

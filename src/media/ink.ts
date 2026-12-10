import type { InkPoint, Stroke } from '../domain/files';

/** Stroke width for a point: a pen's pressure thickens it; a mouse or finger gives a steady line. */
export function pointWidth(base: number, p: InkPoint): number {
  const pressure = p.length === 3 ? p[2] : null;
  return pressure === null ? base : base * (0.35 + 1.3 * Math.min(1, Math.max(0, pressure)));
}

/** True when a stroke passes within `radius` (in 0..1 units, x scaled by `aspect` = width/height) of the point. */
export function strokeHit(s: Stroke, x: number, y: number, radius: number, aspect = 1): boolean {
  const r2 = radius * radius;
  const d2 = (px: number, py: number) => ((px - x) * aspect) ** 2 + (py - y) ** 2;
  const pts = s.points;
  if (pts.length === 1) return d2(pts[0][0], pts[0][1]) <= r2;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]; const [bx, by] = pts[i];
    const dx = (bx - ax) * aspect; const dy = by - ay; const len2 = dx * dx + dy * dy;
    let t = len2 ? (((x - ax) * aspect) * dx + (y - ay) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = ax * aspect + dx * t; const cy = ay + dy * t;
    if ((x * aspect - cx) ** 2 + (y - cy) ** 2 <= r2) return true;
  }
  return false;
}

/** Removes every stroke the eraser touches. Returns the same array when nothing was hit. */
export function eraseAt(strokes: Stroke[], x: number, y: number, radius: number, aspect = 1): Stroke[] {
  const kept = strokes.filter((s) => !strokeHit(s, x, y, radius, aspect));
  return kept.length === strokes.length ? strokes : kept;
}

/** Draws strokes onto a 2D canvas context of size w x h. Used for the screen and for the picture a sketch becomes. */
export function paintStrokes(ctx: Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'lineTo' | 'stroke' | 'arc' | 'fill' | 'lineCap' | 'lineJoin' | 'strokeStyle' | 'fillStyle' | 'lineWidth'>, strokes: Stroke[], w: number, h: number) {
  void h;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const s of strokes) {
    ctx.strokeStyle = s.color; ctx.fillStyle = s.color;
    const pts = s.points;
    if (pts.length === 1) { ctx.beginPath(); ctx.arc(pts[0][0] * w, pts[0][1] * h, (pointWidth(s.width, pts[0]) * w) / 2, 0, Math.PI * 2); ctx.fill(); continue; }
    for (let i = 1; i < pts.length; i++) {
      ctx.lineWidth = Math.max(1, ((pointWidth(s.width, pts[i - 1]) + pointWidth(s.width, pts[i])) / 2) * w);
      ctx.beginPath(); ctx.moveTo(pts[i - 1][0] * w, pts[i - 1][1] * h); ctx.lineTo(pts[i][0] * w, pts[i][1] * h); ctx.stroke();
    }
  }
}

/** Drops points that are nearly on a straight line, keeping the shape. Keeps pressure. */
export function simplify(points: InkPoint[], tolerance = 0.0006): InkPoint[] {
  if (points.length <= 2) return points;
  const out: InkPoint[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = out[out.length - 1]; const [x, y] = points[i];
    if (Math.hypot(x - px, y - py) >= tolerance) out.push(points[i]);
  }
  out.push(points[points.length - 1]);
  return out;
}

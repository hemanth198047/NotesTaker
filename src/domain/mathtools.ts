import { CalcError, evaluate, formatResult } from './calc';

/** E14: numerical maths tools. This is not an algebra system: it draws, finds roots by sampling and bisection, and estimates slopes and areas. */
export const MAX_SAMPLES = 4000;

export const fn = (src: string, name = 'x') => (x: number): number => { try { return evaluate(src, { [name]: x }); } catch (e) { if (e instanceof CalcError) return NaN; throw e; } };

/** Throws CalcError when the text is not a usable expression of x. */
export function check(src: string): void {
  if (!src.trim()) throw new CalcError('Type an expression, such as x^2 - 4');
  evaluate(src, { x: 1 });
}

export interface Plot { xs: number[]; ys: number[]; ymin: number; ymax: number }
export function plot(src: string, xmin: number, xmax: number, n = 400): Plot {
  if (!(xmax > xmin)) throw new CalcError('The right end must be greater than the left end');
  const f = fn(src); const xs: number[] = []; const ys: number[] = [];
  for (let i = 0; i <= n; i++) { const x = xmin + ((xmax - xmin) * i) / n; xs.push(x); ys.push(f(x)); }
  const fin = ys.filter(Number.isFinite).sort((a, b) => a - b);
  if (!fin.length) throw new CalcError('This expression has no values in that range');
  // Ignore the extreme 1% on each side so a pole does not flatten the rest of the curve.
  const lo = fin[Math.floor(fin.length * 0.01)]; const hi = fin[Math.ceil(fin.length * 0.99) - 1];
  const pad = (hi - lo || 1) * 0.08;
  return { xs, ys, ymin: lo - pad, ymax: hi + pad };
}

/** Splits "lhs = rhs"; a lone expression means "= 0". */
export function sides(src: string): [string, string] {
  const parts = src.split('=');
  if (parts.length > 2) throw new CalcError('Use one equals sign');
  return parts.length === 2 ? [parts[0], parts[1] || '0'] : [src, '0'];
}

/** Real solutions of lhs = rhs between xmin and xmax: sign changes and exact zeros, refined by bisection. Poles are rejected. */
export function solve(src: string, xmin: number, xmax: number): number[] {
  if (!(xmax > xmin)) throw new CalcError('The right end must be greater than the left end');
  const [l, r] = sides(src); const fl = fn(l); const fr = fn(r); const g = (x: number) => fl(x) - fr(x);
  const out: number[] = []; const N = MAX_SAMPLES; const step = (xmax - xmin) / N;
  let ax = xmin; let ay = g(ax);
  const push = (x: number) => { const v = Number(x.toPrecision(10)); if (!out.some((o) => Math.abs(o - v) < Math.max(1e-7, step * 0.5))) out.push(v); };
  if (ay === 0) push(ax);
  for (let i = 1; i <= N; i++) {
    const bx = xmin + step * i; const by = g(bx);
    if (by === 0) push(bx);
    else if (Number.isFinite(ay) && Number.isFinite(by) && ay * by < 0) {
      let lo = ax; let hi = bx; let flo = ay;
      for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2; const fm = g(mid); if (fm === 0) { lo = hi = mid; break; } if (flo * fm < 0) hi = mid; else { lo = mid; flo = fm; } }
      const root = (lo + hi) / 2; const scale = Math.max(1, Math.abs(ay), Math.abs(by));
      if (Math.abs(g(root)) < 1e-6 * scale) push(root); // otherwise the sign flipped across a pole
    } else if (Number.isFinite(ay) && Number.isFinite(by) && Math.abs(ay) < 1e-9 && Math.abs(by) < 1e-9) { /* touching zero on a flat stretch: skip */ }
    ax = bx; ay = by;
  }
  // Double roots (such as x^2 = 0) touch zero without changing sign: look for sampled local minima of |g| that are tiny.
  for (let i = 1; i < N; i++) {
    const x = xmin + step * i; const a = Math.abs(g(x - step)); const b = Math.abs(g(x)); const c = Math.abs(g(x + step));
    if (Number.isFinite(a + b + c) && b <= a && b <= c && b < 1e-5 * Math.max(1, a, c)) { let lo = x - step; let hi = x + step; for (let k = 0; k < 60; k++) { const m1 = lo + (hi - lo) / 3; const m2 = hi - (hi - lo) / 3; if (Math.abs(g(m1)) < Math.abs(g(m2))) hi = m2; else lo = m1; } const root = (lo + hi) / 2; if (Math.abs(g(root)) < 1e-9) push(root); }
  }
  return out.sort((a, b) => a - b).slice(0, 50);
}

/** Slope of the curve at x (central difference). */
export function slopeAt(src: string, x: number): number {
  const f = fn(src); const h = 1e-5 * Math.max(1, Math.abs(x)); const d = (f(x + h) - f(x - h)) / (2 * h);
  if (!Number.isFinite(d)) throw new CalcError('No slope at that point'); return d;
}
/** Area under the curve from a to b (Simpson's rule). Negative where the curve is below the axis. */
export function areaBetween(src: string, a: number, b: number): number {
  const f = fn(src); const n = 2000; const h = (b - a) / n; let s = f(a) + f(b);
  for (let i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2);
  const v = (s * h) / 3; if (!Number.isFinite(v)) throw new CalcError('The curve has no value somewhere in that range'); return v;
}
export const show = (v: number) => formatResult(Math.abs(v) < 1e-9 ? 0 : v);

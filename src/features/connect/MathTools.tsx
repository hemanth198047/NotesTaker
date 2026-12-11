import { useMemo, useState } from 'react';
import { Dialog } from '../../ui/Dialog';
import { closeDialog, toast, tools } from '../../state/actions';
import { areaBetween, check, plot, show, sides, slopeAt, solve } from '../../domain/mathtools';

const W = 560; const H = 320; const PAD = 28;

/** Graph an expression, solve an equation, and estimate slope and area (E14). Numerical, not symbolic: it says so. */
export function MathToolsDialog({ noteId }: { noteId: string }) {
  const [src, setSrc] = useState('x^2 - 3x - 4'); const [xmin, setXmin] = useState('-6'); const [xmax, setXmax] = useState('6');
  const [at, setAt] = useState('1'); const [a, setA] = useState('0'); const [b, setB] = useState('3');
  const lo = Number(xmin); const hi = Number(xmax);
  const result = useMemo(() => {
    try {
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) throw new Error('The range must be numbers');
      const [l, r] = sides(src); check(l); check(r);
      const eq = src.includes('=');
      const curves = eq ? [l, r] : [src];
      const plots = curves.map((c) => plot(c, lo, hi));
      return { plots, roots: solve(src, lo, hi), eq, err: null as string | null };
    } catch (e) { return { plots: [], roots: [] as number[], eq: false, err: e instanceof Error ? e.message : 'Cannot read that' }; }
  }, [src, lo, hi]);
  const { plots, roots } = result;
  const ymin = plots.length ? Math.min(...plots.map((p) => p.ymin)) : -1; const ymax = plots.length ? Math.max(...plots.map((p) => p.ymax)) : 1;
  const sx = (x: number) => PAD + ((x - lo) / (hi - lo)) * (W - 2 * PAD); const sy = (y: number) => H - PAD - ((y - ymin) / (ymax - ymin)) * (H - 2 * PAD);
  const path = (p: { xs: number[]; ys: number[] }) => { let d = ''; let pen = false; p.xs.forEach((x, i) => { const y = p.ys[i]; if (!Number.isFinite(y) || y < ymin - (ymax - ymin) || y > ymax + (ymax - ymin)) { pen = false; return; } d += `${pen ? 'L' : 'M'}${sx(x).toFixed(1)},${sy(y).toFixed(1)} `; pen = true; }); return d; };
  const f1 = src.split('=')[0];
  const slope = (() => { try { return show(slopeAt(f1, Number(at))); } catch (e) { return e instanceof Error ? e.message : '—'; } })();
  const area = (() => { try { return show(areaBetween(f1, Number(a), Number(b))); } catch (e) { return e instanceof Error ? e.message : '—'; } })();
  const summary = result.err ? result.err : `${result.eq ? 'Solutions' : 'Where it crosses zero'}: ${roots.length ? roots.map(show).join(', ') : 'none in this range'}`;
  const insertText = [`${src.trim()}`, `${result.eq ? 'x =' : 'Zeros: x ='} ${roots.length ? roots.map(show).join(', ') : 'none between ' + show(lo) + ' and ' + show(hi)}`, `Slope at x = ${show(Number(at))}: ${slope}`, `Area from ${show(Number(a))} to ${show(Number(b))}: ${area}`];
  const downloadSvg = () => {
    const el = document.getElementById('mt-graph'); if (!el) return;
    const blob = new Blob([`<?xml version="1.0"?>${new XMLSerializer().serializeToString(el).replace(/var\(--[\w-]+\)/g, '#222')}`], { type: 'image/svg+xml' });
    const u = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = u; link.download = 'graph.svg'; link.click(); setTimeout(() => URL.revokeObjectURL(u), 2000);
  };
  return (
    <Dialog title="Maths tools" size="lg" onClose={closeDialog}>
      <p className="muted">Type an expression of x to graph it, or an equation such as <code>x^2 = 2x + 3</code> to solve it. Implicit multiplication works (<code>3x</code>). These are numerical tools: they find real solutions by searching the range you give, and do not rearrange formulas.</p>
      <div className="row-gap">
        <label className="label" htmlFor="mt-src">Expression or equation</label>
        <input id="mt-src" className="field" value={src} onChange={(e) => setSrc(e.target.value)} spellCheck={false} autoComplete="off" />
        <label className="label" htmlFor="mt-min">x from</label><input id="mt-min" className="field mt-num" value={xmin} onChange={(e) => setXmin(e.target.value)} inputMode="decimal" />
        <label className="label" htmlFor="mt-max">to</label><input id="mt-max" className="field mt-num" value={xmax} onChange={(e) => setXmax(e.target.value)} inputMode="decimal" />
      </div>
      {result.err ? <p className="error" role="alert">{result.err}</p> : (
        <svg id="mt-graph" className="mt-graph" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Graph of ${src}. ${summary}.`}>
          <rect x="0" y="0" width={W} height={H} fill="var(--surface, #fff)" />
          {lo < 0 && hi > 0 && <line x1={sx(0)} x2={sx(0)} y1={PAD / 2} y2={H - PAD / 2} stroke="var(--line, #999)" />}
          {ymin < 0 && ymax > 0 && <line x1={PAD / 2} x2={W - PAD / 2} y1={sy(0)} y2={sy(0)} stroke="var(--line, #999)" />}
          {plots.map((p, i) => <path key={i} d={path(p)} fill="none" stroke={i === 0 ? 'var(--accent, #c2410c)' : 'var(--accent-2, #2563eb)'} strokeWidth="2.5" />)}
          {roots.map((r) => <circle key={r} cx={sx(r)} cy={result.eq ? sy(plots[0] ? plots[0].ys[Math.round(((r - lo) / (hi - lo)) * 400)] ?? 0 : 0) : sy(0)} r="5" fill="var(--text, #111)" />)}
          <text x={PAD} y={H - 8} fontSize="12" fill="var(--text-2, #444)">{show(lo)}</text><text x={W - PAD} y={H - 8} fontSize="12" textAnchor="end" fill="var(--text-2, #444)">{show(hi)}</text>
          <text x={4} y={PAD} fontSize="12" fill="var(--text-2, #444)">{show(ymax)}</text><text x={4} y={H - PAD} fontSize="12" fill="var(--text-2, #444)">{show(ymin)}</text>
        </svg>)}
      <p role="status" className="mt-sum"><strong>{summary}</strong></p>
      <div className="row-gap">
        <label className="label" htmlFor="mt-at">Slope at x =</label><input id="mt-at" className="field mt-num" value={at} onChange={(e) => setAt(e.target.value)} inputMode="decimal" /><output aria-label="Slope">{slope}</output>
        <label className="label" htmlFor="mt-a">Area from</label><input id="mt-a" className="field mt-num" value={a} onChange={(e) => setA(e.target.value)} inputMode="decimal" />
        <label className="label" htmlFor="mt-b">to</label><input id="mt-b" className="field mt-num" value={b} onChange={(e) => setB(e.target.value)} inputMode="decimal" /><output aria-label="Area">{area}</output>
      </div>
      <p className="muted">Area counts below the axis as negative. Check results that matter by hand: a narrow dip or a curve that only touches zero can be missed.</p>
      <div className="media-actions">
        <button type="button" className="btn btn-primary" disabled={!!result.err} onClick={() => { tools.insert(noteId, insertText); toast('Added to the end of the note', 'success'); closeDialog(); }}>Add results to the note</button>
        <button type="button" className="btn" disabled={!!result.err} onClick={downloadSvg}>Download graph (SVG)</button>
      </div>
    </Dialog>
  );
}

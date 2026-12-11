import { useCallback, useEffect, useRef, useState } from 'react';
import { INK_COLORS, MAX_STROKES, MAX_STROKE_POINTS, type InkPoint, type Stroke } from '../../domain/files';
import { eraseAt, paintStrokes, simplify } from '../../media/ink';
import { snapShape } from '../../domain/shapes';

const SIZES = [{ id: 'Thin', w: 0.003 }, { id: 'Medium', w: 0.006 }, { id: 'Thick', w: 0.012 }];
const ERASER_RADIUS = 0.02;

interface Props {
  initial: Stroke[];
  onChange: (strokes: Stroke[]) => void;
  /** Picture to draw over. Without one the surface is a blank white sheet. */
  background?: string | null;
  /** Width divided by height of the surface. */
  aspect: number;
  label?: string;
}

/**
 * Freehand drawing with mouse, finger or pen. Pen pressure sets line width; once a pen has been used, touches are ignored
 * (palm rejection). The live stroke is painted straight onto a canvas; React only hears about finished strokes.
 */
export function InkSurface({ initial, onChange, background, aspect, label = 'Drawing area' }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>(initial);
  const undo = useRef<Stroke[][]>([]); const redo = useRef<Stroke[][]>([]);
  const live = useRef<Stroke | null>(null); const erasing = useRef(false);
  const penSeen = useRef(false);
  const erasedFrom = useRef<Stroke[] | null>(null);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [color, setColor] = useState(INK_COLORS[0]);
  const [size, setSize] = useState(SIZES[1].w);
  const [, bump] = useState(0);
  const [note, setNote] = useState('');
  const [snap, setSnap] = useState(false);

  const redraw = useCallback(() => {
    const c = canvas.current; const b = box.current; if (!c || !b) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(b.clientWidth * dpr)); const h = Math.max(1, Math.round(b.clientHeight * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext('2d'); if (!ctx) return;
    ctx.clearRect(0, 0, w, h); paintStrokes(ctx, strokes.current, w, h);
  }, []);
  useEffect(() => { redraw(); const ro = new ResizeObserver(redraw); if (box.current) ro.observe(box.current); return () => ro.disconnect(); }, [redraw]);

  const commit = (next: Stroke[]) => { undo.current.push(strokes.current); if (undo.current.length > 100) undo.current.shift(); redo.current = []; strokes.current = next; redraw(); bump((n) => n + 1); onChange(next); };
  const at = (e: { clientX: number; clientY: number }): InkPoint | null => {
    const r = canvas.current!.getBoundingClientRect(); if (!r.width || !r.height) return null;
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'pen') penSeen.current = true;
    if (e.pointerType === 'touch' && penSeen.current) return; // a resting palm
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0 && !(e.buttons & 32))) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone: draw anyway */ }
    const p = at(e); if (!p) return;
    erasing.current = tool === 'eraser' || (e.buttons & 32) !== 0 || (e.pointerType === 'pen' && e.button === 5);
    if (erasing.current) { erasedFrom.current = strokes.current; const n = eraseAt(strokes.current, p[0], p[1], ERASER_RADIUS, aspect); if (n !== strokes.current) { strokes.current = n; redraw(); } return; }
    if (strokes.current.length >= MAX_STROKES) { setNote(`This page is full (${MAX_STROKES} strokes). Start a new page to keep writing.`); return; }
    const pt: InkPoint = e.pointerType === 'pen' ? [p[0], p[1], e.pressure] : p;
    live.current = { color, width: size, points: [pt] };
    const ctx = canvas.current!.getContext('2d')!; paintStrokes(ctx, [live.current], canvas.current!.width, canvas.current!.height);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch' && penSeen.current) return;
    const events = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [];
    for (const ev of events.length ? events : [e.nativeEvent]) {
      const p = at(ev); if (!p) continue;
      if (erasing.current) { const n = eraseAt(strokes.current, p[0], p[1], ERASER_RADIUS, aspect); if (n !== strokes.current) { strokes.current = n; redraw(); } continue; }
      const s = live.current; if (!s || s.points.length >= MAX_STROKE_POINTS) continue;
      const pt: InkPoint = e.pointerType === 'pen' ? [p[0], p[1], ev.pressure] : p;
      const prev = s.points[s.points.length - 1]; s.points.push(pt);
      const c = canvas.current!; paintStrokes(c.getContext('2d')!, [{ ...s, points: [prev, pt] }], c.width, c.height);
    }
  };
  const up = () => {
    if (erasing.current) {
      erasing.current = false; const before = erasedFrom.current; erasedFrom.current = null;
      if (before && before !== strokes.current) { undo.current.push(before); redo.current = []; bump((n) => n + 1); onChange(strokes.current); }
      return;
    }
    const s = live.current; live.current = null; if (!s) return;
    const snapped = snap ? snapShape(s.points, aspect) : null;
    commit([...strokes.current, { ...s, points: snapped ? snapped.points : simplify(s.points) }]); setNote(snapped ? `Made it a clean ${snapped.kind}. Undo stroke brings back what you drew.` : '');
  };

  const canUndo = undo.current.length > 0; const canRedo = redo.current.length > 0;
  const doUndo = () => { const p = undo.current.pop(); if (!p) return; setNote(''); redo.current.push(strokes.current); strokes.current = p; redraw(); bump((n) => n + 1); onChange(p); };
  const doRedo = () => { const n = redo.current.pop(); if (!n) return; undo.current.push(strokes.current); strokes.current = n; redraw(); bump((x) => x + 1); onChange(n); };

  return (
    <div className="ink">
      <div className="ink-tools" role="toolbar" aria-label="Drawing tools">
        <button type="button" className={`btn btn-sm${tool === 'pen' ? ' btn-primary' : ''}`} aria-pressed={tool === 'pen'} onClick={() => setTool('pen')}>Pen</button>
        <button type="button" className={`btn btn-sm${tool === 'eraser' ? ' btn-primary' : ''}`} aria-pressed={tool === 'eraser'} onClick={() => setTool('eraser')}>Eraser</button>
        <span className="ink-colors" role="group" aria-label="Pen colour">
          {INK_COLORS.map((c) => <button key={c} type="button" className={`swatch${c === color ? ' on' : ''}`} style={{ background: c }} aria-label={`Pen ${c}`} aria-pressed={c === color} onClick={() => { setColor(c); setTool('pen'); }} />)}
        </span>
        <span role="group" aria-label="Pen thickness" className="ink-sizes">
          {SIZES.map((s) => <button key={s.id} type="button" className="btn btn-sm" aria-pressed={size === s.w} onClick={() => { setSize(s.w); setTool('pen'); }}>{s.id}</button>)}
        </span>
        <button type="button" className={`btn btn-sm${snap ? ' btn-primary' : ''}`} aria-pressed={snap} onClick={() => setSnap(!snap)}>Clean shapes</button>
        <button type="button" className="btn btn-sm" disabled={!canUndo} onClick={doUndo}>Undo stroke</button>
        <button type="button" className="btn btn-sm" disabled={!canRedo} onClick={doRedo}>Redo stroke</button>
        <button type="button" className="btn btn-sm" disabled={!strokes.current.length} onClick={() => commit([])}>Clear drawing</button>
      </div>
      <div ref={box} className="ink-stage" style={{ aspectRatio: String(aspect) }}>
        {background && <img src={background} alt="" draggable={false} />}
        <canvas ref={canvas} role="img" aria-label={`${label}. Drawing needs a mouse, finger or pen.`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      </div>
      <p className="muted ink-note" role="status">{note || `${strokes.current.length} stroke${strokes.current.length === 1 ? '' : 's'}. A pen's pressure changes line width; once a pen is used, touches are ignored so a resting palm does not mark the page.`}</p>
    </div>
  );
}

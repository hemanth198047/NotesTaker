import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../state/store';
import { goView, openNote, setDrawer, createCanvas, deleteCanvas, renameCanvas, addCanvasNote, addCanvasText, moveCanvasNode, resizeCanvasNode, removeCanvasNode, setCanvasText, connectCanvas, disconnectCanvas, openDialog } from '../../state/actions';
import { displayTitle } from '../../domain/notes';
import { edgePoint, fitView, zoomAt, MIN_K, MAX_K, type Canvas, type CanvasNode, type View } from '../../domain/canvas';
import { Icon } from '../../ui/Icon';

export function CanvasPane() {
  const id = useStore((s) => (s.route.view.kind === 'canvas' ? s.route.view.id : null));
  const canvas = useStore((s) => (id ? s.canvases[id] : undefined));
  const ready = useStore((s) => s.ready);
  if (!ready) return <div className="main-empty" aria-busy="true"><div className="sk sk-title" style={{ width: '40%' }} /></div>;
  if (id && canvas) return <CanvasEditor key={id} canvas={canvas} />;
  return <CanvasList missing={!!id} />;
}

function CanvasList({ missing }: { missing: boolean }) {
  const canvases = useStore((s) => s.canvases);
  const list = Object.values(canvases).sort((a, b) => b.updatedAt - a.updatedAt);
  const create = async () => { const id = await createCanvas(); goView({ kind: 'canvas', id }); };
  return (
    <section className="db-pane" aria-label="Canvases">
      <header className="list-head">
        <button type="button" className="icon-btn drawer-open" aria-label="Open library menu" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
        <h1 className="list-title">Canvas</h1><span className="spacer" />
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void create()}><Icon name="plus" size={16} /> New canvas</button>
      </header>
      {missing && <p className="field-error" role="alert">That canvas is not on this device.</p>}
      {list.length === 0 ? (
        <div className="empty"><div className="empty-art" aria-hidden="true"><Icon name="graph" size={28} /></div><h2>Lay your notes out on a canvas</h2><p>Place notes and free text on an open page, drag them around and join them with arrows. Good for mapping a topic before you write it up.</p>
          <button type="button" className="btn btn-primary" onClick={() => void create()}>Create a canvas</button></div>
      ) : (
        <ul className="cv-list">{list.map((c) => (
          <li key={c.id}><button type="button" className="pick-item" onClick={() => goView({ kind: 'canvas', id: c.id })}>{c.name} <span className="muted">· {c.nodes.length} {c.nodes.length === 1 ? 'card' : 'cards'}</span></button></li>))}</ul>
      )}
    </section>
  );
}

type Drag = { kind: 'pan'; sx: number; sy: number; vx: number; vy: number } | { kind: 'card'; id: string; sx: number; sy: number; ox: number; oy: number } | { kind: 'size'; id: string; sx: number; sy: number; ow: number; oh: number };

function CanvasEditor({ canvas }: { canvas: Canvas }) {
  const notes = useStore((s) => s.notes);
  const vp = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: -40, y: -40, k: 1 });
  const [sel, setSel] = useState<string | null>(null);
  const [live, setLive] = useState<{ id: string; x?: number; y?: number; w?: number; h?: number } | null>(null);
  const drag = useRef<Drag | null>(null); const pointers = useRef(new Map<number, { x: number; y: number }>()); const pinch = useRef<{ d: number } | null>(null);
  const [q, setQ] = useState('');
  const fit = () => { const r = vp.current?.getBoundingClientRect(); if (r) setView(fitView(canvas, r.width, r.height)); };
  useEffect(() => { fit(); /* once on open */ }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // A card added off-screen (the free spot can be to the right) is brought into view.
  const count = useRef(canvas.nodes.length);
  useEffect(() => {
    const grew = canvas.nodes.length > count.current; count.current = canvas.nodes.length;
    const r = vp.current?.getBoundingClientRect(); const n = canvas.nodes[canvas.nodes.length - 1];
    if (!grew || !r || !n) return;
    setView((v) => {
      const l = (n.x - v.x) * v.k; const t = (n.y - v.y) * v.k;
      const inside = l >= 0 && t >= 0 && l + n.w * v.k <= r.width && t + n.h * v.k <= r.height;
      return inside ? v : { ...v, x: n.x + n.w / 2 - r.width / 2 / v.k, y: n.y + n.h / 2 - r.height / 2 / v.k };
    });
  }, [canvas.nodes]);

  const nodes = useMemo(() => canvas.nodes.map((n) => (live && live.id === n.id ? { ...n, x: live.x ?? n.x, y: live.y ?? n.y, w: live.w ?? n.w, h: live.h ?? n.h } : n)), [canvas.nodes, live]);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const label = (n: CanvasNode) => (n.kind === 'note' ? (notes[n.noteId ?? ''] ? displayTitle(notes[n.noteId!]) : 'Deleted note') : (n.text || 'Empty text card').split('\n')[0].slice(0, 40));
  const results = useMemo(() => {
    const on = new Set(canvas.nodes.filter((n) => n.kind === 'note').map((n) => n.noteId));
    return Object.values(notes).filter((n) => n.state === 'active' && !on.has(n.id) && (!q.trim() || displayTitle(n).toLowerCase().includes(q.trim().toLowerCase()))).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8);
  }, [notes, canvas.nodes, q]);
  const centre = () => { const r = vp.current?.getBoundingClientRect(); return r ? { x: view.x + r.width / 2 / view.k - 120, y: view.y + r.height / 2 / view.k - 50 } : undefined; };

  const down = (e: React.PointerEvent, d: Drag) => { drag.current = d; try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* not capturable */ } };
  const onVpDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) { const [a, b] = [...pointers.current.values()]; pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y) }; drag.current = null; return; }
    if (e.target === vp.current || (e.target as HTMLElement).classList.contains('cv-world') || (e.target as HTMLElement).closest('svg.cv-edges')) { setSel(null); down(e, { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }); }
  };
  const onMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); const r = vp.current!.getBoundingClientRect();
      if (pinch.current.d > 0 && d > 0) setView((v) => zoomAt(v, d / pinch.current!.d, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top)); pinch.current.d = d; return;
    }
    const d = drag.current; if (!d) return;
    if (d.kind === 'pan') setView((v) => ({ ...v, x: d.vx - (e.clientX - d.sx) / v.k, y: d.vy - (e.clientY - d.sy) / v.k }));
    else if (d.kind === 'card') setLive({ id: d.id, x: Math.round(d.ox + (e.clientX - d.sx) / view.k), y: Math.round(d.oy + (e.clientY - d.sy) / view.k) });
    else setLive({ id: d.id, w: Math.round(d.ow + (e.clientX - d.sx) / view.k), h: Math.round(d.oh + (e.clientY - d.sy) / view.k) });
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId); if (pointers.current.size < 2) pinch.current = null;
    const d = drag.current; drag.current = null;
    if (d && live && live.id === (d as { id?: string }).id) { if (d.kind === 'card') moveCanvasNode(canvas.id, live.id, live.x ?? 0, live.y ?? 0); else if (d.kind === 'size') resizeCanvasNode(canvas.id, live.id, live.w ?? 0, live.h ?? 0); }
    setLive(null);
  };
  const onWheel = (e: React.WheelEvent) => {
    const r = vp.current!.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) setView((v) => zoomAt(v, e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top));
    else setView((v) => ({ ...v, x: v.x + e.deltaX / v.k, y: v.y + e.deltaY / v.k }));
  };
  const zoom = (f: number) => { const r = vp.current!.getBoundingClientRect(); setView((v) => zoomAt(v, f, r.width / 2, r.height / 2)); };
  const onVpKey = (e: React.KeyboardEvent) => {
    if (e.target !== vp.current) return;
    const step = (e.shiftKey ? 200 : 50) / view.k;
    if (e.key === 'ArrowLeft') setView((v) => ({ ...v, x: v.x - step })); else if (e.key === 'ArrowRight') setView((v) => ({ ...v, x: v.x + step }));
    else if (e.key === 'ArrowUp') setView((v) => ({ ...v, y: v.y - step })); else if (e.key === 'ArrowDown') setView((v) => ({ ...v, y: v.y + step }));
    else if (e.key === '+' || e.key === '=') zoom(1.2); else if (e.key === '-') zoom(1 / 1.2); else if (e.key === '0') fit(); else return;
    e.preventDefault();
  };
  const onCardKey = (e: React.KeyboardEvent, n: CanvasNode) => {
    if ((e.target as HTMLElement).tagName === 'TEXTAREA') { if (e.key === 'Escape') { (e.target as HTMLElement).blur(); (e.currentTarget as HTMLElement).focus(); e.stopPropagation(); } return; }
    const k = e.shiftKey ? 50 : 10;
    const d: Record<string, [number, number]> = { ArrowLeft: [-k, 0], ArrowRight: [k, 0], ArrowUp: [0, -k], ArrowDown: [0, k] };
    if (d[e.key]) { e.preventDefault(); if (e.altKey) resizeCanvasNode(canvas.id, n.id, n.w + d[e.key][0], n.h + d[e.key][1]); else moveCanvasNode(canvas.id, n.id, n.x + d[e.key][0], n.y + d[e.key][1]); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeCanvasNode(canvas.id, n.id); setSel(null); vp.current?.focus(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (n.kind === 'note' && n.noteId && notes[n.noteId]) openNote(n.noteId); else (e.currentTarget.querySelector('textarea') as HTMLElement | null)?.focus(); }
  };
  const selNode = sel ? byId.get(sel) : undefined;
  const others = nodes.filter((n) => n.id !== sel);

  return (
    <section className="cv-pane" aria-label={`Canvas ${canvas.name}`}>
      <header className="list-head cv-head">
        <button type="button" className="icon-btn" aria-label="All canvases" onClick={() => goView({ kind: 'canvas', id: null })}><Icon name="back" /></button>
        <input className="cv-name" aria-label="Canvas name" defaultValue={canvas.name} maxLength={80} onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== canvas.name) renameCanvas(canvas.id, e.target.value); else e.target.value = canvas.name; }} />
        <span className="spacer" />
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => openDialog({ kind: 'confirm', title: `Delete “${canvas.name}”?`, body: 'The canvas and its arrows are removed. Your notes are not.', confirmLabel: 'Delete canvas', danger: true, run: () => void deleteCanvas(canvas.id) })}>Delete canvas</button>
      </header>
      <div className="cv-tools" role="toolbar" aria-label="Canvas tools">
        <details className="cv-add"><summary>Add a note</summary>
          <div className="cv-add-box"><label>Find a note <input type="search" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            {results.length === 0 ? <p className="muted">No more notes to add.</p> : <ul className="pick-list">{results.map((n) => <li key={n.id}><button type="button" className="pick-item" onClick={() => addCanvasNote(canvas.id, n.id, centre())}>{displayTitle(n)}</button></li>)}</ul>}</div></details>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => { const nid = addCanvasText(canvas.id, '', centre()); setSel(nid); }}>Add text card</button>
        <button type="button" className="btn btn-quiet btn-sm" aria-label="Zoom out" onClick={() => zoom(1 / 1.2)} disabled={view.k <= MIN_K}>−</button>
        <span className="muted" aria-live="polite">{Math.round(view.k * 100)}%</span>
        <button type="button" className="btn btn-quiet btn-sm" aria-label="Zoom in" onClick={() => zoom(1.2)} disabled={view.k >= MAX_K}>+</button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={fit}>Fit all</button>
        {/* Always rendered so that selecting a card never shifts the canvas under the pointer. */}
        <label className="cv-conn">{selNode ? <>Connect “{label(selNode)}” to</> : 'Connect selected card to'}
          <select value="" disabled={!selNode} onChange={(e) => { if (selNode && e.target.value) connectCanvas(canvas.id, selNode.id, e.target.value); }}>
            <option value="">{selNode ? 'Choose a card…' : 'Select a card first'}</option>{others.map((n) => <option key={n.id} value={n.id}>{label(n)}</option>)}
          </select></label>
        <button type="button" className="btn btn-quiet btn-sm" disabled={!selNode} onClick={() => { if (selNode) { removeCanvasNode(canvas.id, selNode.id); setSel(null); } }}>Remove card</button>
      </div>
      <div ref={vp} className="cv-viewport" tabIndex={0} role="group" aria-label="Canvas. Drag the background to move around, scroll to pan, Ctrl and scroll or the plus and minus buttons to zoom. Arrow keys pan when this area is focused."
        onPointerDown={onVpDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel} onKeyDown={onVpKey}>
        <div className="cv-world" style={{ transform: `scale(${view.k}) translate(${-view.x}px, ${-view.y}px)` }}>
          <svg className="cv-edges" width="1" height="1" overflow="visible" aria-hidden="true">
            <defs><marker id="cv-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="currentColor" /></marker></defs>
            {canvas.edges.map((e) => {
              const a = byId.get(e.from); const b = byId.get(e.to); if (!a || !b) return null;
              const p1 = edgePoint(a, { x: b.x + b.w / 2, y: b.y + b.h / 2 }); const p2 = edgePoint(b, { x: a.x + a.w / 2, y: a.y + a.h / 2 });
              return <line key={e.id} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="currentColor" strokeWidth={2 / Math.max(view.k, 0.5)} markerEnd="url(#cv-arrow)" />;
            })}
          </svg>
          {nodes.map((n) => (
            <div key={n.id} className={`cv-card${sel === n.id ? ' on' : ''}${n.kind === 'text' ? ' text' : ''}`} style={{ left: n.x, top: n.y, width: n.w, height: n.h }} tabIndex={0} role="group"
              aria-label={`${n.kind === 'note' ? 'Note' : 'Text'} card: ${label(n)}. Arrow keys move it, Alt with arrows resizes, Enter opens, Delete removes.`} aria-current={sel === n.id || undefined}
              onFocus={() => setSel(n.id)} onKeyDown={(e) => onCardKey(e, n)}
              onPointerDown={(e) => { if ((e.target as HTMLElement).tagName === 'TEXTAREA' || (e.target as HTMLElement).closest('.cv-size, button')) return; e.stopPropagation(); setSel(n.id); down(e, { kind: 'card', id: n.id, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y }); }}>
              {n.kind === 'note' ? (
                <><strong className="cv-title">{label(n)}</strong>
                  {n.noteId && notes[n.noteId] && <p className="cv-snippet">{notes[n.noteId].text.slice(0, 160)}</p>}
                  {n.noteId && notes[n.noteId] && <button type="button" className="link-btn cv-open" onClick={() => openNote(n.noteId!)}>Open note</button>}</>
              ) : <textarea aria-label="Text card" defaultValue={n.text} placeholder="Type here" onBlur={(e) => { if (e.target.value !== (n.text ?? '')) setCanvasText(canvas.id, n.id, e.target.value); }} />}
              <span className="cv-size" aria-hidden="true" onPointerDown={(e) => { e.stopPropagation(); down(e, { kind: 'size', id: n.id, sx: e.clientX, sy: e.clientY, ow: n.w, oh: n.h }); }} />
            </div>))}
        </div>
        {canvas.nodes.length === 0 && <p className="cv-hint muted">Empty canvas. Add a note or a text card from the toolbar.</p>}
      </div>
      <section className="cv-conns" aria-label="Connections">
        <h2 className="h-sm">Connections ({canvas.edges.length})</h2>
        {canvas.edges.length === 0 ? <p className="muted">No arrows yet. Select a card and use “Connect to”.</p> : (
          <ul>{canvas.edges.map((e) => { const a = byId.get(e.from); const b = byId.get(e.to); if (!a || !b) return null; return (
            <li key={e.id}>{label(a)} <span aria-hidden="true">→</span><span className="sr-only"> points to </span> {label(b)} <button type="button" className="link-btn" onClick={() => disconnectCanvas(canvas.id, e.id)}>Remove arrow from {label(a)} to {label(b)}</button></li>); })}</ul>)}
      </section>
    </section>
  );
}

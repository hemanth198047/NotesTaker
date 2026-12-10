import { useMemo, useState } from 'react';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, links, openNote } from '../../state/actions';
import { buildGraph, layout, MAX_GRAPH_NODES, type GNode } from '../../domain/graph';
import { useIsPhone } from '../../ui/useMedia';

const W = 720; const H = 460;
const trunc = (s: string, n = 22) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Notes as dots and [[links]] as lines. Starts local (the open note and its neighbours); the whole library is one click away. */
export function GraphDialog({ noteId }: { noteId?: string }) {
  const notes = useStore((s) => s.notes);
  const phone = useIsPhone();
  const [scope, setScope] = useState<'local' | 'all'>(noteId && notes[noteId] ? 'local' : 'all');
  const [depth, setDepth] = useState<1 | 2>(1);
  const [asList, setAsList] = useState(phone);
  const centre = scope === 'local' && noteId ? noteId : null;
  const g = useMemo(() => layout(buildGraph(Object.values(notes), links, centre, depth), W, H), [notes, centre, depth]);
  const open = (id: string) => { closeDialog(); openNote(id); };
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const neighbours = (id: string) => g.edges.filter((e) => e.from === id || e.to === id).map((e) => byId.get(e.from === id ? e.to : e.from)!).filter(Boolean);
  const hasLinks = g.nodes.length > 0 && (g.edges.length > 0 || centre !== null);

  return (
    <Dialog title="Graph of linked notes" size="lg" onClose={closeDialog}>
      <div className="graph-controls">
        {noteId && notes[noteId] && (
          <div className="seg" role="group" aria-label="What to show">
            <button type="button" className={scope === 'local' ? 'on' : ''} aria-pressed={scope === 'local'} onClick={() => setScope('local')}>This note</button>
            <button type="button" className={scope === 'all' ? 'on' : ''} aria-pressed={scope === 'all'} onClick={() => setScope('all')}>All notes</button>
          </div>
        )}
        {scope === 'local' && (
          <div className="seg" role="group" aria-label="How far to follow links">
            <button type="button" className={depth === 1 ? 'on' : ''} aria-pressed={depth === 1} onClick={() => setDepth(1)}>1 link away</button>
            <button type="button" className={depth === 2 ? 'on' : ''} aria-pressed={depth === 2} onClick={() => setDepth(2)}>2 links away</button>
          </div>
        )}
        <div className="seg" role="group" aria-label="Layout">
          <button type="button" className={!asList ? 'on' : ''} aria-pressed={!asList} onClick={() => setAsList(false)}>Graph</button>
          <button type="button" className={asList ? 'on' : ''} aria-pressed={asList} onClick={() => setAsList(true)}>List</button>
        </div>
      </div>
      {g.truncated && <p className="muted" role="status">Showing the {MAX_GRAPH_NODES} best connected notes. Choose “This note” to explore one area.</p>}
      {!hasLinks ? (
        <div className="empty">
          <h2>No links to show</h2>
          <p>Type <code>[[</code> in a note to link to another one. Linked notes appear here as a map.</p>
        </div>
      ) : asList ? (
        <ul className="graph-list" aria-label="Notes and what they link to">
          {[...g.nodes].sort((a, b) => b.degree - a.degree || a.title.localeCompare(b.title)).map((n) => (
            <li key={n.id}>
              <button type="button" className="link-btn" onClick={() => open(n.id)}>{n.title}</button>
              <span className="muted"> · {n.degree} link{n.degree === 1 ? '' : 's'}</span>
              {neighbours(n.id).length > 0 && <span className="muted small"> with {neighbours(n.id).map((x) => x.title).join(', ')}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <svg className="graph-svg" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Graph with ${g.nodes.length} notes and ${g.edges.length} links. Tab through the notes, Enter opens one.`}>
          {g.edges.map((e) => { const a = byId.get(e.from)!; const b = byId.get(e.to)!; return <line key={`${e.from}-${e.to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="g-edge" />; })}
          {g.nodes.map((n: GNode) => {
            const r = 6 + Math.min(10, n.degree * 1.5);
            return (
              <g key={n.id} className={`g-node${n.center ? ' centre' : ''}`} transform={`translate(${n.x} ${n.y})`} tabIndex={0} role="link" aria-label={`${n.title}, ${n.degree} link${n.degree === 1 ? '' : 's'}`}
                onClick={() => open(n.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(n.id); } }}>
                <circle r={r} />
                <text y={r + 13} textAnchor="middle">{trunc(n.title)}</text>
              </g>
            );
          })}
        </svg>
      )}
    </Dialog>
  );
}

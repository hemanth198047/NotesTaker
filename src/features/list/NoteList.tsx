import { useEffect, useMemo, useRef } from 'react';
import { useStore } from '../../state/store';
import { index, newNote, openDialog, setDrawer, emptyTrash, restoreNote, confirmDeleteForever, go } from '../../state/actions';
import { notesForView } from '../../state/selectors';
import { displayTitle, previewText } from '../../domain/notes';
import { makeSnippet, type Segment } from '../../domain/search';
import { routeHref, viewTitle, type View } from '../../app/route';
import { NOTEBOOK_HUES } from '../../brand';
import type { Note } from '../../domain/types';
import { Icon } from '../../ui/Icon';
import { formatWhen, daysLeft } from '../../ui/format';

export const listIds: { current: string[] } = { current: [] };

function Snippet({ segs }: { segs: Segment[] }) {
  return <>{segs.map((s, i) => (s.m ? <mark key={i}>{s.t}</mark> : <span key={i}>{s.t}</span>))}</>;
}

interface RowProps { note: Note; view: View; selected: boolean; segs?: Segment[]; retention: number }

function NoteRow({ note, view, selected, segs, retention }: RowProps) {
  const book = useStore((s) => (note.notebookId ? s.notebooks[note.notebookId] : undefined));
  const title = displayTitle(note);
  const trashed = note.state === 'trashed';
  return (
    <li>
      <a href={routeHref(view, note.id)} className={`row${selected ? ' selected' : ''}${note.pinned ? ' pinned' : ''}`} data-note-id={note.id}
        aria-current={selected ? 'true' : undefined}>
        {note.pinned && <span className="ribbon" role="img" aria-label="Pinned" />}
        <span className="row-title"><span className="row-title-text">{title}</span>{note.favorite && <Icon name="star" size={13} className="row-star" />}</span>
        <span className="row-preview">{segs ? <Snippet segs={segs} /> : (previewText(note) || <em>No additional text</em>)}</span>
        <span className="row-meta">
          <time dateTime={new Date(note.updatedAt).toISOString()}>{trashed && note.trashedAt ? `${daysLeft(note.trashedAt, retention)} days left` : formatWhen(note.updatedAt)}</time>
          {book && <span className="row-book"><span className="nb-dot" style={{ background: NOTEBOOK_HUES[book.hue % 8].light }} aria-hidden="true" />{book.name}</span>}
          {note.state === 'archived' && <span className="row-tag">Archived</span>}
          {note.tags.slice(0, 2).map((t) => <span className="row-tag" key={t}>#{t}</span>)}
        </span>
      </a>
    </li>
  );
}

function RowSkeleton() {
  return <li className="row skeleton" aria-hidden="true"><span className="sk sk-title" /><span className="sk sk-line" /><span className="sk sk-meta" /></li>;
}

export function NoteList() {
  const ready = useStore((s) => s.ready);
  const notes = useStore((s) => s.notes);
  const notebooks = useStore((s) => s.notebooks);
  const route = useStore((s) => s.route);
  const retention = useStore((s) => s.prefs.retentionDays);
  const welcomeDone = useStore((s) => s.prefs.welcomeDone);
  const lastBrowse = useStore((s) => s.lastBrowseHash);
  const view = route.view;
  const searchRef = useRef<HTMLInputElement>(null);
  const q = view.kind === 'search' ? view.q : '';

  const all = useMemo(() => Object.values(notes), [notes]);
  const results = useMemo(() => {
    if (view.kind !== 'search') return null;
    const hits = index.search(q);
    return hits.map((h) => ({ h, n: notes[h.id] })).filter((x) => x.n && x.n.state !== 'trashed').map(({ h, n }) => ({
      note: n, segs: makeSnippet(n.text || n.title, h.terms.length ? h.terms : q.split(/\s+/)),
    }));
  }, [view, q, notes]);
  const plain = useMemo(() => (view.kind === 'search' ? [] : notesForView(all, view)), [all, view]);
  const rows = results ? results.map((r) => r.note) : plain;
  listIds.current = rows.map((r) => r.id);

  useEffect(() => {
    if (view.kind === 'search' && !route.noteId) searchRef.current?.focus();
  }, [view.kind, route.noteId]);

  const setQuery = (value: string) => {
    if (value) location.replace(routeHref({ kind: 'search', q: value }, route.noteId));
    else location.replace(lastBrowse.includes('search') ? '#/all' : lastBrowse);
  };

  const name = view.kind === 'notebook' ? notebooks[view.id]?.name : undefined;
  const heading = viewTitle(view.kind === 'library' ? { kind: 'all' } : view, name);
  const count = rows.length;

  return (
    <section className="list-pane" aria-label={heading}>
      <header className="list-head">
        <button type="button" className="icon-btn drawer-open" aria-label="Open library menu" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
        <h1 className="list-title">{heading}</h1>
        <span className="list-count" aria-live="polite">{ready ? `${count} ${count === 1 ? 'note' : 'notes'}` : ''}</span>
        {view.kind === 'trash' && count > 0 && <button type="button" className="btn btn-quiet btn-sm" onClick={emptyTrash}>Empty Trash</button>}
        <button type="button" className="icon-btn new-btn" aria-label="New note" title="New note (N)" onClick={() => newNote()}><Icon name="plus" /></button>
      </header>

      <div className="search-box">
        <Icon name="search" size={18} className="search-ico" />
        <input ref={searchRef} id="list-search" type="search" className="search-input" placeholder="Search notes and tags" aria-label="Search notes" value={q}
          autoComplete="off" spellCheck={false} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape' && q) { e.preventDefault(); setQuery(''); } if (e.key === 'ArrowDown') { e.preventDefault(); document.querySelector<HTMLElement>('.row')?.focus(); } }} />
        {q && <button type="button" className="icon-btn small" aria-label="Clear search" onClick={() => { setQuery(''); searchRef.current?.focus(); }}><Icon name="x" size={16} /></button>}
      </div>

      {view.kind === 'trash' && count > 0 && <p className="list-note"><Icon name="info" size={16} /> Notes in Trash are deleted for good after {retention} days.</p>}

      <div className="list-scroll">
        {!ready ? (
          <ul className="rows" aria-busy="true" aria-label="Loading notes">{Array.from({ length: 6 }, (_, i) => <RowSkeleton key={i} />)}</ul>
        ) : count === 0 ? (
          <Empty view={view} q={q} hasAny={all.length > 0 || welcomeDone} />
        ) : (
          <ul className="rows">
            {rows.map((n, i) => <NoteRow key={n.id} note={n} view={view} selected={route.noteId === n.id} segs={results?.[i].segs} retention={retention} />)}
          </ul>
        )}
      </div>
    </section>
  );
}

function Empty({ view, q, hasAny }: { view: View; q: string; hasAny: boolean }) {
  let title = 'Nothing here yet';
  let body = 'Start with a blank page, or pick a template.';
  let action: React.ReactNode = <button type="button" className="btn btn-primary" onClick={() => openDialog({ kind: 'templates' })}><Icon name="plus" size={18} /> New note</button>;
  switch (view.kind) {
    case 'search':
      title = q ? `No notes match “${q}”` : 'Search your notes';
      body = q ? 'Check the spelling, try fewer words, or search for a tag name.' : 'Type a word from a note, its title or a tag. Typos are forgiven.';
      action = q ? <button type="button" className="btn btn-secondary" onClick={() => go('#/all')}>Back to all notes</button> : null;
      break;
    case 'favorites': title = 'No favourites yet'; body = 'Tap the star on a note to keep it close.'; action = null; break;
    case 'archive': title = 'Archive is empty'; body = 'Archive notes you are finished with. They stay searchable and can come back any time.'; action = null; break;
    case 'trash': title = 'Trash is empty'; body = 'Deleted notes wait here for a while so you can change your mind.'; action = null; break;
    case 'inbox': title = 'Inbox is clear'; body = 'New notes without a notebook land here. Sort them when you have a minute.'; break;
    case 'notebook': title = 'This notebook is empty'; body = 'Notes you add while it is open are filed here.'; break;
    case 'tag': title = `Nothing tagged #${view.path}`; body = 'Add the tag from a note and it will show up here.'; action = null; break;
    default: if (!hasAny) { title = 'Your notes will live here'; }
  }
  return (
    <div className="empty">
      <div className="empty-art" aria-hidden="true"><Icon name={view.kind === 'search' ? 'search' : view.kind === 'trash' ? 'trash' : view.kind === 'archive' ? 'archive' : view.kind === 'favorites' ? 'star' : 'notes'} size={28} /></div>
      <h2>{title}</h2>
      <p>{body}</p>
      {action}
    </div>
  );
}

export { restoreNote, confirmDeleteForever };

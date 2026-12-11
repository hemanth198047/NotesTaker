import { t } from '../../i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AGE_LABELS, KIND_LABELS, NO_FILTER, applyFilter, isFiltering, type Age, type ContentKind, type ListFilter } from '../../domain/listFilter';
import { SWATCHES } from '../../domain/colors';
import { MenuButton } from '../../ui/Menu';
import { swatchById } from '../../domain/colors';
import { useStore, type ListView } from '../../state/store';
import { index, newNote, openDialog, setDrawer, emptyTrash, restoreNote, confirmDeleteForever, go, setListView, clearSelection, toggleSelected, selectRange, selectAll, bulkArchive, bulkTrash, bulkPin } from '../../state/actions';
import { notesForView, scopeNotes } from '../../state/selectors';
import { runSaved } from '../../state/queryRun';
import { describeQuery } from '../../domain/queries';
import { displayTitle, previewText } from '../../domain/notes';
import { makeSnippet, type Segment } from '../../domain/search';
import { routeHref, viewTitle, type View } from '../../app/route';

import type { Note } from '../../domain/types';
import { Icon } from '../../ui/Icon';
import { TasksPane } from './TasksPane';
import { CalendarPane } from './CalendarPane';
import { CoursesPane } from './CoursesPane';
import { DatabasePane } from './DatabasePane';
import { CanvasPane } from './CanvasPane';
import { useMedia } from '../../ui/useMedia';
import { formatWhen, daysLeft } from '../../ui/format';

export const listIds: { current: string[] } = { current: [] };

function Snippet({ segs }: { segs: Segment[] }) {
  return <>{segs.map((s, i) => (s.m ? <mark key={i}>{s.t}</mark> : <span key={i}>{s.t}</span>))}</>;
}

interface RowProps { note: Note; view: View; selected: boolean; segs?: Segment[]; retention: number; ticked: boolean; selecting: boolean }

function NoteRow({ note, view, selected, segs, retention, ticked, selecting }: RowProps) {
  const book = useStore((s) => (note.notebookId ? s.notebooks[note.notebookId] : undefined));
  const tagStyles = useStore((s) => s.prefs.tagStyles);
  const title = displayTitle(note);
  const trashed = note.state === 'trashed';
  const sw = swatchById(note.color);
  const press = useRef<{ timer: number; fired: boolean } | null>(null);
  const onClick = (e: React.MouseEvent) => {
    if (press.current?.fired) { e.preventDefault(); press.current.fired = false; return; }
    if (e.shiftKey) { e.preventDefault(); selectRange(note.id, listIds.current); return; }
    if (e.ctrlKey || e.metaKey || selecting) { e.preventDefault(); toggleSelected(note.id); }
  };
  const startPress = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    const st = { fired: false, timer: window.setTimeout(() => { st.fired = true; if (navigator.vibrate) navigator.vibrate(10); toggleSelected(note.id); }, 480) };
    press.current = st;
  };
  const endPress = () => { if (press.current) window.clearTimeout(press.current.timer); };
  return (
    <li className={`row-item${ticked ? ' ticked' : ''}`}>
      <button type="button" role="checkbox" aria-checked={ticked} aria-label={`Select ${title}`} className="row-check" onClick={() => toggleSelected(note.id)}>
        <Icon name="check" size={14} />
      </button>
      <a href={routeHref(view, note.id)} className={`row${selected ? ' selected' : ''}${note.pinned ? ' pinned' : ''}${sw ? ' has-color' : ''}`} data-note-id={note.id}
        style={sw ? ({ '--note-color': `var(--sw-${sw.id})` } as React.CSSProperties) : undefined}
        aria-current={selected ? 'true' : undefined} onClick={onClick} onPointerDown={startPress} onPointerUp={endPress} onPointerLeave={endPress} onPointerCancel={endPress} onContextMenu={(e) => { if (press.current?.fired) e.preventDefault(); }}>
        {note.pinned && <span className="ribbon" role="img" aria-label="Pinned" />}
        <span className="row-title"><span className="row-title-text">{title}</span>{note.favorite && <Icon name="star" size={13} className="row-star" />}{sw && <span className="sr-only">, colour {sw.name}</span>}</span>
        <span className="row-preview">{segs ? <Snippet segs={segs} /> : (previewText(note) || <em>No additional text</em>)}</span>
        <span className="row-meta">
          <time dateTime={new Date(note.updatedAt).toISOString()}>{trashed && note.trashedAt ? `${daysLeft(note.trashedAt, retention)} days left` : formatWhen(note.updatedAt)}</time>
          {book && <span className="row-book"><span className="nb-dot" style={{ background: `var(--hue-${book.hue % 8})` }} aria-hidden="true" />{book.name}</span>}
          {note.state === 'archived' && <span className="row-tag">Archived</span>}
          {note.tags.slice(0, 2).map((t) => {
            const st = tagStyles[t]; const tsw = swatchById(st?.color);
            return <span className="row-tag" key={t} style={tsw ? { color: `var(--sw-${tsw.id})` } : undefined}>{st?.icon ? <Icon name={st.icon} size={11} /> : '#'}{t}{tsw && <span className="sr-only"> ({tsw.name})</span>}</span>;
          })}
        </span>
      </a>
    </li>
  );
}

function RowSkeleton() {
  return <li className="row skeleton" aria-hidden="true"><span className="sk sk-title" /><span className="sk sk-line" /><span className="sk sk-meta" /></li>;
}

export function NoteList() {
  const kind = useStore((s) => s.route.view.kind);
  const narrow = !useMedia('(min-width: 900px)');
  return kind === 'tasks' ? <TasksPane /> : kind === 'calendar' ? <CalendarPane /> : kind === 'courses' ? <CoursesPane /> : kind === 'canvas' && narrow ? <CanvasPane /> : kind === 'database' && narrow ? <DatabasePane /> : <NotesListInner />;
}

function NotesListInner() {
  const ready = useStore((s) => s.ready);
  const notes = useStore((s) => s.notes);
  const notebooks = useStore((s) => s.notebooks);
  const route = useStore((s) => s.route);
  const retention = useStore((s) => s.prefs.retentionDays);
  const welcomeDone = useStore((s) => s.prefs.welcomeDone);
  const lastBrowse = useStore((s) => s.lastBrowseHash);
  const view = route.view;
  const listView = useStore((s) => s.prefs.listView);
  const selection = useStore((s) => s.selection);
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
  const workspace = useStore((s) => s.prefs.workspace);
  const savedQueries = useStore((s) => s.savedQueries);
  const smart = view.kind === 'smart' ? savedQueries.find((x) => x.id === view.id) : undefined;
  const plain = useMemo(() => {
    if (view.kind === 'search') return [];
    if (view.kind === 'smart') return smart ? runSaved(smart.query, all, Object.values(notebooks)) : [];
    return notesForView(scopeNotes(all, workspace, Object.values(notebooks)), view, Object.values(notebooks));
  }, [all, view, notebooks, smart, workspace]);
  const alreadySaved = view.kind === 'search' && savedQueries.some((x) => x.kind === 'search' && x.query.text.toLowerCase() === q.trim().toLowerCase());
  const [filter, setFilter] = useState<ListFilter>(NO_FILTER);
  const [filterOpen, setFilterOpen] = useState(false);
  const rows = useMemo(() => applyFilter(results ? results.map((r) => r.note) : plain, filter), [results, plain, filter]);
  listIds.current = rows.map((r) => r.id);

  // Selection belongs to one list: leaving the view clears it, and Esc clears it.
  const viewKey = JSON.stringify(view);
  useEffect(() => { clearSelection(); setFilter(NO_FILTER); }, [viewKey]);
  useEffect(() => {
    if (!selection.length) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) clearSelection(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [selection.length]);

  useEffect(() => {
    if (view.kind === 'search' && !route.noteId) searchRef.current?.focus();
  }, [view.kind, route.noteId]);

  const setQuery = (value: string) => {
    if (value) location.replace(routeHref({ kind: 'search', q: value }, route.noteId));
    else location.replace(lastBrowse.includes('search') ? '#/all' : lastBrowse);
  };

  const name = view.kind === 'notebook' ? notebooks[view.id]?.name : undefined;
  const heading = viewTitle(view.kind === 'library' ? { kind: 'all' } : view, name, smart?.name);
  const count = rows.length;

  return (
    <section className="list-pane" aria-label={heading}>
      {selection.length > 0 ? (
        <header className="list-head bulk-bar" role="toolbar" aria-label="Bulk actions">
          <button type="button" className="icon-btn" aria-label="Clear selection" title="Clear selection (Esc)" onClick={clearSelection}><Icon name="x" /></button>
          <span className="bulk-count" aria-live="polite">{selection.length} selected</span>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => (selection.length === rows.length ? clearSelection() : selectAll(listIds.current))}>{selection.length === rows.length ? 'Select none' : 'Select all'}</button>
          <span className="spacer" />
          <MenuButton label="Bulk actions" items={[
            { label: 'Pin', icon: 'pin', onSelect: () => bulkPin(selection, true) },
            { label: 'Unpin', icon: 'pin', onSelect: () => bulkPin(selection, false) },
            { label: 'Move to notebook…', icon: 'folder', onSelect: () => openDialog({ kind: 'bulkMove', ids: selection }) },
            { label: 'Add tags…', icon: 'tag', onSelect: () => openDialog({ kind: 'bulkTag', ids: selection }) },
            { label: 'Set colour…', icon: 'highlight', onSelect: () => openDialog({ kind: 'noteColor', ids: selection }) },
            { separator: true, label: '' },
            { label: 'Archive', icon: 'archive', disabled: view.kind === 'trash', onSelect: () => bulkArchive(selection) },
            { label: 'Move to Trash…', icon: 'trash', danger: true, disabled: view.kind === 'trash', onSelect: () => openDialog({
              kind: 'confirm', title: `Move ${selection.length} note${selection.length === 1 ? '' : 's'} to Trash?`, body: 'They stay in Trash for a while, and you can undo straight afterwards.', confirmLabel: 'Move to Trash', danger: true, run: () => bulkTrash(selection),
            }) },
          ]} />
        </header>
      ) : (
      <header className="list-head">
        <button type="button" className="icon-btn drawer-open" aria-label="Open library menu" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
        <h1 className="list-title">{heading}</h1>
        <span className="list-count" aria-live="polite">{ready ? `${count} ${count === 1 ? 'note' : 'notes'}` : ''}</span>
        {view.kind === 'trash' && count > 0 && <button type="button" className="btn btn-quiet btn-sm" onClick={emptyTrash}>Empty Trash</button>}
        {smart && <button type="button" className="btn btn-quiet btn-sm" onClick={() => openDialog({ kind: 'savedQuery', id: smart.id, qkind: 'smart' })}><Icon name="edit" size={16} /> Edit rule</button>}
        {view.kind === 'search' && q.trim() && !alreadySaved && <button type="button" className="btn btn-quiet btn-sm" onClick={() => openDialog({ kind: 'savedQuery', id: null, qkind: 'search', seed: { text: q.trim() } })}><Icon name="bookmark" size={16} /> Save search</button>}
        <MenuButton label="List layout" icon="list" items={(['comfortable', 'compact', 'cards'] as ListView[]).map((v) => ({ label: v === 'comfortable' ? 'Comfortable list' : v === 'compact' ? 'Compact list' : 'Cards', checked: listView === v, onSelect: () => setListView(v) }))} />
        <button type="button" className="icon-btn new-btn" aria-label={t('New note')} title={`${t('New note')} (N)`} onClick={() => newNote()}><Icon name="plus" /></button>
      </header>
      )}

      <div className="search-box">
        <Icon name="search" size={18} className="search-ico" />
        <input ref={searchRef} id="list-search" type="search" className="search-input" placeholder="Search notes and tags" aria-label="Search notes" value={q}
          autoComplete="off" spellCheck={false} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape' && q) { e.preventDefault(); setQuery(''); } if (e.key === 'ArrowDown') { e.preventDefault(); document.querySelector<HTMLElement>('.row')?.focus(); } }} />
        {q && <button type="button" className="icon-btn small" aria-label="Clear search" onClick={() => { setQuery(''); searchRef.current?.focus(); }}><Icon name="x" size={16} /></button>}
      </div>

      <div className="filter-bar">
        <button type="button" className={`fchip${isFiltering(filter) ? ' on' : ''}`} aria-expanded={filterOpen} onClick={() => setFilterOpen(!filterOpen)}><Icon name="filter" size={14} /> Filter{isFiltering(filter) ? ` (${[filter.color, filter.age, filter.kind].filter(Boolean).length})` : ''}</button>
        {isFiltering(filter) && <button type="button" className="fchip" onClick={() => setFilter(NO_FILTER)}><Icon name="x" size={14} /> Clear filters</button>}
      </div>
      {filterOpen && (
        <div className="filter-panel" role="group" aria-label="Filter notes">
          <fieldset><legend>Edited</legend>{(Object.keys(AGE_LABELS) as Age[]).map((a) => <button key={a} type="button" className={`fchip${filter.age === a ? ' on' : ''}`} aria-pressed={filter.age === a} onClick={() => setFilter({ ...filter, age: filter.age === a ? null : a })}>{AGE_LABELS[a]}</button>)}</fieldset>
          <fieldset><legend>Contains</legend>{(Object.keys(KIND_LABELS) as ContentKind[]).map((k) => <button key={k} type="button" className={`fchip${filter.kind === k ? ' on' : ''}`} aria-pressed={filter.kind === k} onClick={() => setFilter({ ...filter, kind: filter.kind === k ? null : k })}>{KIND_LABELS[k]}</button>)}</fieldset>
          <fieldset><legend>{t('Colour')}</legend>{SWATCHES.map((s) => <button key={s.id} type="button" className={`fchip${filter.color === s.id ? ' on' : ''}`} aria-pressed={filter.color === s.id} onClick={() => setFilter({ ...filter, color: filter.color === s.id ? null : s.id })}><span className="nb-dot" style={{ background: `var(--sw-${s.id})` }} aria-hidden="true" />{s.name}</button>)}</fieldset>
        </div>
      )}
      {isFiltering(filter) && count === 0 && ready && all.length > 0 && <p className="list-note"><Icon name="info" size={16} /> No notes match these filters.</p>}

      {view.kind === 'smart' && smart && <p className="list-note"><Icon name="smart" size={16} /> {describeQuery(smart.query, Object.values(notebooks))}</p>}
      {view.kind === 'smart' && !smart && ready && <p className="list-note"><Icon name="alert" size={16} /> This smart folder no longer exists.</p>}
      {view.kind === 'trash' && count > 0 && <p className="list-note"><Icon name="info" size={16} /> Notes in Trash are deleted for good after {retention} days.</p>}

      <div className="list-scroll">
        {!ready ? (
          <ul className="rows" aria-busy="true" aria-label="Loading notes">{Array.from({ length: 6 }, (_, i) => <RowSkeleton key={i} />)}</ul>
        ) : count === 0 ? (
          <Empty view={view} q={q} hasAny={all.length > 0 || welcomeDone} />
        ) : (
          <ul className={`rows rows-${listView}`}>
            {rows.map((n) => <NoteRow key={n.id} note={n} view={view} selected={route.noteId === n.id} segs={results?.find((r) => r.note.id === n.id)?.segs} retention={retention} ticked={selection.includes(n.id)} selecting={selection.length > 0} />)}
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
    case 'smart': title = 'No notes match this rule yet'; body = 'This folder fills itself as notes start to match. Use Edit rule to change what it looks for.'; action = null; break;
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

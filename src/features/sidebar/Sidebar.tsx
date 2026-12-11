import { useMemo, useState } from 'react';
import { useStore } from '../../state/store';
import { countNotes, rolledNotebookCounts, scopeNotes, scopeNotebooks } from '../../state/selectors';
import { buildNotebookTree, type NotebookNode } from '../../domain/notebooks';
import { swatchById } from '../../domain/colors';
import { buildTagTree, type TagNode } from '../../domain/tags';
import { routeHref, sameView, type View } from '../../app/route';
import { BRAND } from '../../brand';
import type { SavedQuery } from '../../domain/queries';
import { t } from '../../i18n';
import { Icon, type IconName } from '../../ui/Icon';
import { MenuButton } from '../../ui/Menu';
import { runSaved } from '../../state/queryRun';
import { tasksOf } from '../../state/taskCache';
import { allCards } from '../../state/cardsCache';
import { buildQueue } from '../../domain/srs';
import { newCardsLeftToday } from '../../state/actions';
import { openToday } from '../../state/actions';
import { deleteQuery, deleteNotebook, newNote, openDialog, setDrawer, setTheme, setWorkspace, toggleNotebookCollapsed } from '../../state/actions';

function NavLink({ view, icon, label, count, current, dot }: { view: View; icon?: IconName; label: string; count?: number; current: View; dot?: string }) {
  const active = sameView(view, current);
  return (
    <a href={routeHref(view)} className={`nav-link${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined}>
      {dot ? <span className="nb-dot" style={{ background: dot }} aria-hidden="true" /> : icon && <Icon name={icon} size={18} />}
      <span className="nav-label">{label}</span>
      {count !== undefined && count > 0 && <span className="nav-count">{count}</span>}
    </a>
  );
}

function TagRow({ node, current, depth }: { node: TagNode; current: View; depth: number }) {
  const [open, setOpen] = useState(true);
  const style = useStore((s) => s.prefs.tagStyles[node.path]);
  const sw = swatchById(style?.color);
  const view: View = { kind: 'tag', path: node.path };
  const active = sameView(view, current);
  return (
    <li>
      <div className="tag-row" style={{ paddingLeft: 8 + depth * 14 }}>
        {node.children.length > 0 ? (
          <button type="button" className="twisty" aria-label={`${open ? 'Collapse' : 'Expand'} ${node.name}`} aria-expanded={open} onClick={() => setOpen(!open)}>
            <Icon name={open ? 'chevD' : 'chevR'} size={14} />
          </button>
        ) : <span className="twisty-spacer" />}
        <a href={routeHref(view)} className={`nav-link tag-link${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined}>
          <span className="tag-hash" aria-hidden="true" style={sw ? { color: `var(--sw-${sw.id})` } : undefined}>{style?.icon ? <Icon name={style.icon} size={14} /> : '#'}</span>
          <span className="nav-label">{node.name}</span>
          {sw && <span className="sr-only">, {sw.name}</span>}
          <span className="nav-count">{node.count}</span>
        </a>
        <MenuButton label={`Options for tag ${node.name}`} buttonClassName="icon-btn small nb-more" items={[
          { label: t('Colour and icon'), icon: 'edit', onSelect: () => openDialog({ kind: 'tagStyle', path: node.path }) },
        ]} />
      </div>
      {open && node.children.length > 0 && <ul className="tag-children">{node.children.map((c) => <TagRow key={c.path} node={c} current={current} depth={depth + 1} />)}</ul>}
    </li>
  );
}

function NotebookRow({ node, current, counts }: { node: NotebookNode; current: View; counts: Record<string, number> }) {
  const b = node.notebook;
  const collapsed = useStore((s) => s.prefs.collapsedNotebooks.includes(b.id));
  const hasKids = node.children.length > 0;
  return (
    <li>
      <div className="nb-row" style={{ paddingLeft: node.depth * 14 }}>
        {hasKids ? (
          <button type="button" className="twisty" aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${b.name}`} aria-expanded={!collapsed} onClick={() => toggleNotebookCollapsed(b.id)}>
            <Icon name={collapsed ? 'chevR' : 'chevD'} size={14} />
          </button>
        ) : <span className="twisty-spacer" />}
        <NavLink view={{ kind: 'notebook', id: b.id }} label={b.name} count={counts[b.id]} current={current} dot={`var(--hue-${b.hue % 8})`} />
        <MenuButton label={`Options for ${b.name}`} buttonClassName="icon-btn small nb-more" items={[
          { label: t('Add sub-notebook'), icon: 'plus', disabled: node.depth + 1 >= 4, hint: node.depth + 1 >= 4 ? 'Max depth' : undefined, onSelect: () => openDialog({ kind: 'notebook', id: null, parentId: b.id }) },
          { label: b.spaceId ? 'Sharing…' : 'Share with people…', icon: 'share', onSelect: () => openDialog({ kind: 'shareNotebook', id: b.id }) },
          { label: t('Rename, recolour or move'), icon: 'edit', onSelect: () => openDialog({ kind: 'notebook', id: b.id }) },
          { label: t('Delete notebook'), icon: 'trash', danger: true, onSelect: () => openDialog({
            kind: 'confirm', title: `Delete “${b.name}”?`, body: hasKids ? 'Its notes and sub-notebooks are kept and move up one level.' : 'The notes inside are kept and moved to your Inbox.', confirmLabel: 'Delete notebook', danger: true, run: () => deleteNotebook(b.id),
          }) },
        ]} />
      </div>
      {hasKids && !collapsed && <ul className="nb-children">{node.children.map((c) => <NotebookRow key={c.notebook.id} node={c} current={current} counts={counts} />)}</ul>}
    </li>
  );
}

function SavedRow({ q, current, count }: { q: SavedQuery; current: View; count?: number }) {
  const smart = q.kind === 'smart';
  const view: View = smart ? { kind: 'smart', id: q.id } : { kind: 'search', q: q.query.text };
  const active = sameView(view, current);
  return (
    <li>
      <div className="nb-row">
        <span className="twisty-spacer" />
        <a href={routeHref(view)} className={`nav-link${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined}>
          <Icon name={smart ? 'smart' : 'bookmark'} size={18} />
          <span className="nav-label">{q.name}</span>
          {count !== undefined && count > 0 && <span className="nav-count">{count}</span>}
        </a>
        <MenuButton label={`Options for ${q.name}`} buttonClassName="icon-btn small nb-more" items={[
          { label: smart ? 'Edit rule' : 'Rename', icon: 'edit', onSelect: () => openDialog({ kind: 'savedQuery', id: q.id, qkind: q.kind }) },
          { label: smart ? 'Delete folder' : 'Delete search', icon: 'trash', danger: true, onSelect: () => openDialog({
            kind: 'confirm', title: `Delete “${q.name}”?`, body: 'Only the saved rule is removed. Your notes are not changed.', confirmLabel: 'Delete', danger: true, run: () => deleteQuery(q.id),
          }) },
        ]} />
      </div>
    </li>
  );
}

export function Sidebar() {
  useStore((st) => st.locale); // re-render when the language changes
  const saved = useStore((s) => s.savedQueries);
  const notes = useStore((s) => s.notes);
  const notebooks = useStore((s) => s.notebooks);
  const route = useStore((s) => s.route);
  const drawerOpen = useStore((s) => s.drawerOpen);
  const theme = useStore((s) => s.prefs.theme);
  const workspace = useStore((s) => s.prefs.workspace); const spacesList = useStore((s) => s.sync.spaces);
  const all = useMemo(() => scopeNotes(Object.values(notes), workspace, Object.values(notebooks)), [notes, workspace, notebooks]);
  const counts = useMemo(() => countNotes(all), [all]);
  const tags = useMemo(() => buildTagTree(all.filter((n) => n.state === 'active')), [all]);
  const tree = useMemo(() => buildNotebookTree(scopeNotebooks(Object.values(notebooks), workspace)), [notebooks, workspace]);
  const rolled = useMemo(() => rolledNotebookCounts(counts.byNotebook, Object.values(notebooks)), [counts, notebooks]);
  const savedCounts = useMemo(() => Object.fromEntries(saved.filter((q) => q.kind === 'smart').map((q) => [q.id, runSaved(q.query, all, Object.values(notebooks)).length])), [saved, all, notebooks]);
  const smartList = saved.filter((q) => q.kind === 'smart');
  const searchList = saved.filter((q) => q.kind === 'search');
  const openTasks = useMemo(() => all.reduce((c, n) => (n.state === 'active' ? c + tasksOf(n).filter((t) => !t.checked).length : c), 0), [all]);
  const cardStates = useStore((s) => s.cardStates);
  const files = useStore((s) => s.files);
  const newToday = useStore((s) => s.newToday);
  const dueCards = useMemo(() => { const q = buildQueue(allCards(all), cardStates, Date.now(), newCardsLeftToday()); return q.due.length + q.fresh.length; }, [all, cardStates, newToday, files]);
  const cur = route.view;
  const nextTheme = theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light';

  return (
    <>
      {drawerOpen && <div className="drawer-scrim" onClick={() => setDrawer(false)} />}
      <nav className={`sidebar${drawerOpen ? ' open' : ''}`} aria-label={t('Library')}>
        <div className="side-head">
          <a className="brand" href="#/all" aria-label={`${BRAND.name}, all notes`}>
            <img src="./icon.svg" alt="" width="28" height="28" />
            <span className="brand-name">{BRAND.name}</span>
          </a>
          <button type="button" className="icon-btn drawer-close" aria-label={t('Close menu')} onClick={() => setDrawer(false)}><Icon name="x" /></button>
        </div>

        <button type="button" className="btn btn-primary side-new" onClick={() => openDialog({ kind: 'templates' })}
          onContextMenu={(e) => { e.preventDefault(); newNote(); }}>
          <Icon name="plus" size={18} /> {t("New note")}
        </button>

        <div className="side-scroll">
          <div className="nav-group nav-main">
            <NavLink view={{ kind: 'all' }} icon="notes" label={t('All notes')} count={counts.all} current={cur.kind === 'library' ? { kind: 'all' } : cur} />
            <NavLink view={{ kind: 'inbox' }} icon="inbox" label={t('Inbox')} count={counts.inbox} current={cur} />
            <NavLink view={{ kind: 'favorites' }} icon="star" label={t('Favourites')} count={counts.favorites} current={cur} />
            <NavLink view={{ kind: 'tasks' }} icon="checklist" label={t('Tasks')} count={openTasks} current={cur} />
            <NavLink view={{ kind: 'calendar' }} icon="calendar" label={t('Calendar')} current={cur} />
            <NavLink view={{ kind: 'courses' }} icon="school" label={t('Courses')} current={cur} />
            <NavLink view={{ kind: 'canvas', id: null }} icon="graph" label={t('Canvas')} current={cur.kind === 'canvas' ? { kind: 'canvas', id: null } : cur} />
            <NavLink view={{ kind: 'database' }} icon="table" label={t('Table and board')} current={cur} />
            <button type="button" className="nav-link nav-review" onClick={() => { openDialog({ kind: 'review' }); setDrawer(false); }}><Icon name="cards" size={18} /><span className="nav-label">{t('Review')}</span>{dueCards > 0 && <span className="nav-count">{dueCards}</span>}</button>
            <button type="button" className="nav-link nav-today" onClick={() => { openToday(); setDrawer(false); }}><Icon name="calendar" size={18} /><span className="nav-label">{t('Today')}</span></button>
          </div>

          {(spacesList.length > 0 || Object.values(notebooks).some((b) => b.spaceId)) && (
            <div className="workspace-switch">
              <label className="label" htmlFor="workspace">Workspace</label>
              <select id="workspace" className="field" value={workspace ?? 'all'} onChange={(e) => setWorkspace(e.target.value)}>
                <option value="all">Everything</option><option value="mine">My notebooks</option>
                {spacesList.map((s) => <option key={s.id} value={s.id}>{s.name} (shared, {s.role === 'owner' ? 'yours' : s.role === 'edit' ? 'you can edit' : 'read only'})</option>)}
              </select>
            </div>
          )}
          <div className="nav-heading">
            <h2>{t('Notebooks')}</h2>
            <button type="button" className="icon-btn small" aria-label={t('New notebook')} title={t('New notebook')} onClick={() => openDialog({ kind: 'notebook', id: null })}><Icon name="plus" size={16} /></button>
          </div>
          <div className="nav-group">
            {tree.length === 0 && <p className="side-hint">Make a notebook for each course or project.</p>}
            <ul className="nb-tree">{tree.map((n) => <NotebookRow key={n.notebook.id} node={n} current={cur} counts={rolled} />)}</ul>
          </div>

          <div className="nav-heading">
            <h2>{t('Smart folders')}</h2>
            <button type="button" className="icon-btn small" aria-label={t('New smart folder')} title={t('New smart folder')} onClick={() => openDialog({ kind: 'savedQuery', id: null, qkind: 'smart' })}><Icon name="plus" size={16} /></button>
          </div>
          <div className="nav-group">
            {smartList.length === 0 && <p className="side-hint">Save a rule, like “tagged exam, edited this week”, and it keeps itself up to date.</p>}
            <ul className="nb-tree">{smartList.map((q) => <SavedRow key={q.id} q={q} current={cur} count={savedCounts[q.id]} />)}</ul>
          </div>

          {searchList.length > 0 && (
            <>
              <div className="nav-heading"><h2>{t('Saved searches')}</h2></div>
              <ul className="nb-tree">{searchList.map((q) => <SavedRow key={q.id} q={q} current={cur} />)}</ul>
            </>
          )}

          {tags.length > 0 && (
            <>
              <div className="nav-heading"><h2>{t('Tags')}</h2></div>
              <ul className="tag-tree">{tags.map((t) => <TagRow key={t.path} node={t} current={cur} depth={0} />)}</ul>
            </>
          )}

          <div className="nav-heading"><h2>{t('Cleanup')}</h2></div>
          <div className="nav-group">
            <NavLink view={{ kind: 'archive' }} icon="archive" label={t('Archive')} count={counts.archive} current={cur} />
            <NavLink view={{ kind: 'trash' }} icon="trash" label={t('Trash')} count={counts.trash} current={cur} />
          </div>
        </div>

        <div className="side-foot">
          <button type="button" className="btn btn-quiet" onClick={() => openDialog({ kind: 'settings' })}><Icon name="settings" size={18} /> Settings</button>
          <button type="button" className="icon-btn" aria-label={t('Study statistics')} title={t('Study statistics')} onClick={() => { openDialog({ kind: 'stats' }); setDrawer(false); }}><Icon name="chart" /></button>
          <button type="button" className="icon-btn" aria-label={t('Study timer')} title={t('Study timer')} onClick={() => { openDialog({ kind: 'timer' }); setDrawer(false); }}><Icon name="timer" /></button>
          <button type="button" className="icon-btn" aria-label={t('Graph of linked notes')} title={t('Graph of linked notes')} onClick={() => { openDialog({ kind: 'graph', noteId: route.noteId ?? undefined }); setDrawer(false); }}><Icon name="graph" /></button>
          <button type="button" className="icon-btn" aria-label={`Theme: ${theme}. Switch to ${nextTheme}`} title={`Theme: ${theme}`} onClick={() => setTheme(nextTheme)}>
            <Icon name={theme === 'dark' ? 'moon' : theme === 'light' ? 'sun' : 'monitor'} />
          </button>
        </div>
      </nav>
    </>
  );
}

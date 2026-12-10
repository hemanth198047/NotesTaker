import { useMemo, useState } from 'react';
import { useStore } from '../../state/store';
import { countNotes, rolledNotebookCounts } from '../../state/selectors';
import { buildNotebookTree, type NotebookNode } from '../../domain/notebooks';
import { swatchById } from '../../domain/colors';
import { buildTagTree, type TagNode } from '../../domain/tags';
import { routeHref, sameView, type View } from '../../app/route';
import { BRAND } from '../../brand';
import { Icon, type IconName } from '../../ui/Icon';
import { MenuButton } from '../../ui/Menu';
import { deleteNotebook, newNote, openDialog, setDrawer, setTheme, toggleNotebookCollapsed } from '../../state/actions';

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
          { label: 'Colour and icon', icon: 'edit', onSelect: () => openDialog({ kind: 'tagStyle', path: node.path }) },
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
          { label: 'Add sub-notebook', icon: 'plus', disabled: node.depth + 1 >= 4, hint: node.depth + 1 >= 4 ? 'Max depth' : undefined, onSelect: () => openDialog({ kind: 'notebook', id: null, parentId: b.id }) },
          { label: 'Rename, recolour or move', icon: 'edit', onSelect: () => openDialog({ kind: 'notebook', id: b.id }) },
          { label: 'Delete notebook', icon: 'trash', danger: true, onSelect: () => openDialog({
            kind: 'confirm', title: `Delete “${b.name}”?`, body: hasKids ? 'Its notes and sub-notebooks are kept and move up one level.' : 'The notes inside are kept and moved to your Inbox.', confirmLabel: 'Delete notebook', danger: true, run: () => deleteNotebook(b.id),
          }) },
        ]} />
      </div>
      {hasKids && !collapsed && <ul className="nb-children">{node.children.map((c) => <NotebookRow key={c.notebook.id} node={c} current={current} counts={counts} />)}</ul>}
    </li>
  );
}

export function Sidebar() {
  const notes = useStore((s) => s.notes);
  const notebooks = useStore((s) => s.notebooks);
  const route = useStore((s) => s.route);
  const drawerOpen = useStore((s) => s.drawerOpen);
  const theme = useStore((s) => s.prefs.theme);
  const all = useMemo(() => Object.values(notes), [notes]);
  const counts = useMemo(() => countNotes(all), [all]);
  const tags = useMemo(() => buildTagTree(all.filter((n) => n.state === 'active')), [all]);
  const tree = useMemo(() => buildNotebookTree(Object.values(notebooks)), [notebooks]);
  const rolled = useMemo(() => rolledNotebookCounts(counts.byNotebook, Object.values(notebooks)), [counts, notebooks]);
  const cur = route.view;
  const nextTheme = theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light';

  return (
    <>
      {drawerOpen && <div className="drawer-scrim" onClick={() => setDrawer(false)} />}
      <nav className={`sidebar${drawerOpen ? ' open' : ''}`} aria-label="Library">
        <div className="side-head">
          <a className="brand" href="#/all" aria-label={`${BRAND.name}, all notes`}>
            <img src="./icon.svg" alt="" width="28" height="28" />
            <span className="brand-name">{BRAND.name}</span>
          </a>
          <button type="button" className="icon-btn drawer-close" aria-label="Close menu" onClick={() => setDrawer(false)}><Icon name="x" /></button>
        </div>

        <button type="button" className="btn btn-primary side-new" onClick={() => openDialog({ kind: 'templates' })}
          onContextMenu={(e) => { e.preventDefault(); newNote(); }}>
          <Icon name="plus" size={18} /> New note
        </button>

        <div className="side-scroll">
          <div className="nav-group">
            <NavLink view={{ kind: 'all' }} icon="notes" label="All notes" count={counts.all} current={cur.kind === 'library' ? { kind: 'all' } : cur} />
            <NavLink view={{ kind: 'inbox' }} icon="inbox" label="Inbox" count={counts.inbox} current={cur} />
            <NavLink view={{ kind: 'favorites' }} icon="star" label="Favourites" count={counts.favorites} current={cur} />
          </div>

          <div className="nav-heading">
            <h2>Notebooks</h2>
            <button type="button" className="icon-btn small" aria-label="New notebook" title="New notebook" onClick={() => openDialog({ kind: 'notebook', id: null })}><Icon name="plus" size={16} /></button>
          </div>
          <div className="nav-group">
            {tree.length === 0 && <p className="side-hint">Make a notebook for each course or project.</p>}
            <ul className="nb-tree">{tree.map((n) => <NotebookRow key={n.notebook.id} node={n} current={cur} counts={rolled} />)}</ul>
          </div>

          {tags.length > 0 && (
            <>
              <div className="nav-heading"><h2>Tags</h2></div>
              <ul className="tag-tree">{tags.map((t) => <TagRow key={t.path} node={t} current={cur} depth={0} />)}</ul>
            </>
          )}

          <div className="nav-heading"><h2>Cleanup</h2></div>
          <div className="nav-group">
            <NavLink view={{ kind: 'archive' }} icon="archive" label="Archive" count={counts.archive} current={cur} />
            <NavLink view={{ kind: 'trash' }} icon="trash" label="Trash" count={counts.trash} current={cur} />
          </div>
        </div>

        <div className="side-foot">
          <button type="button" className="btn btn-quiet" onClick={() => openDialog({ kind: 'settings' })}><Icon name="settings" size={18} /> Settings</button>
          <button type="button" className="icon-btn" aria-label={`Theme: ${theme}. Switch to ${nextTheme}`} title={`Theme: ${theme}`} onClick={() => setTheme(nextTheme)}>
            <Icon name={theme === 'dark' ? 'moon' : theme === 'light' ? 'sun' : 'monitor'} />
          </button>
        </div>
      </nav>
    </>
  );
}

export type View =
  | { kind: 'all' }
  | { kind: 'inbox' }
  | { kind: 'favorites' }
  | { kind: 'archive' }
  | { kind: 'trash' }
  | { kind: 'notebook'; id: string }
  | { kind: 'tag'; path: string }
  | { kind: 'search'; q: string }
  | { kind: 'smart'; id: string }
  | { kind: 'tasks' }
  | { kind: 'calendar' }
  | { kind: 'courses' }
  | { kind: 'database' }
  | { kind: 'canvas'; id: string | null }
  | { kind: 'library' };

export interface Route { view: View; noteId: string | null; create: boolean }

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '');
  const segs = raw.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  let noteId: string | null = null;
  const nIdx = segs.lastIndexOf('n');
  if (nIdx !== -1 && segs[nIdx + 1]) {
    noteId = segs[nIdx + 1];
    segs.splice(nIdx, 2);
  }
  const [head, arg] = segs;
  let view: View;
  switch (head) {
    case 'new': return { view: { kind: 'all' }, noteId: null, create: true };
    case 'inbox': view = { kind: 'inbox' }; break;
    case 'favorites': view = { kind: 'favorites' }; break;
    case 'archive': view = { kind: 'archive' }; break;
    case 'trash': view = { kind: 'trash' }; break;
    case 'library': view = { kind: 'library' }; break;
    case 'notebook': view = arg ? { kind: 'notebook', id: arg } : { kind: 'all' }; break;
    case 'tag': view = arg ? { kind: 'tag', path: segs.slice(1).join('/') } : { kind: 'all' }; break;
    case 'tasks': view = { kind: 'tasks' }; break;
    case 'calendar': view = { kind: 'calendar' }; break;
    case 'courses': view = { kind: 'courses' }; break;
    case 'database': view = { kind: 'database' }; break;
    case 'canvas': view = { kind: 'canvas', id: arg ?? null }; break;
    case 'smart': view = arg ? { kind: 'smart', id: arg } : { kind: 'all' }; break;
    case 'search': view = { kind: 'search', q: segs.slice(1).join('/') }; break;
    default: view = { kind: 'all' };
  }
  return { view, noteId, create: false };
}

const enc = encodeURIComponent;

export function viewPath(v: View): string {
  switch (v.kind) {
    case 'notebook': return `notebook/${enc(v.id)}`;
    case 'smart': return `smart/${enc(v.id)}`;
    case 'canvas': return v.id ? `canvas/${enc(v.id)}` : 'canvas';
    case 'tag': return `tag/${v.path.split('/').map(enc).join('/')}`;
    case 'search': return `search/${enc(v.q)}`;
    default: return v.kind;
  }
}

export function routeHref(view: View, noteId: string | null = null): string {
  return `#/${viewPath(view)}${noteId ? `/n/${enc(noteId)}` : ''}`;
}

export function sameView(a: View, b: View): boolean {
  return viewPath(a) === viewPath(b);
}

export function viewTitle(v: View, notebookName?: string, savedName?: string): string {
  switch (v.kind) {
    case 'all': return 'All notes';
    case 'inbox': return 'Inbox';
    case 'favorites': return 'Favourites';
    case 'archive': return 'Archive';
    case 'trash': return 'Trash';
    case 'notebook': return notebookName ?? 'Notebook';
    case 'tag': return `#${v.path}`;
    case 'search': return 'Search';
    case 'smart': return savedName ?? 'Smart folder';
    case 'tasks': return 'Tasks';
    case 'calendar': return 'Calendar';
    case 'courses': return 'Courses';
    case 'database': return 'Table and board';
    case 'canvas': return 'Canvas';
    case 'library': return 'Library';
  }
}

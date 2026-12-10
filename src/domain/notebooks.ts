import type { Notebook } from './types';

export const MAX_NOTEBOOK_DEPTH = 4;

export interface NotebookNode { notebook: Notebook; depth: number; children: NotebookNode[] }

const bySort = (a: Notebook, b: Notebook) => a.sort - b.sort || a.name.localeCompare(b.name);

/** Builds a forest. Notebooks whose parent is missing, trashed or would form a cycle are shown at the top level. */
export function buildNotebookTree(all: Notebook[]): NotebookNode[] {
  const live = all.filter((b) => b.state === 'active');
  const byId = new Map(live.map((b) => [b.id, b]));
  const hasCycle = (b: Notebook) => {
    const seen = new Set<string>([b.id]);
    for (let p = b.parentId ? byId.get(b.parentId) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) {
      if (seen.has(p.id)) return true;
      seen.add(p.id);
    }
    return false;
  };
  const kids = new Map<string | null, Notebook[]>();
  for (const b of live) {
    const parent = b.parentId && byId.has(b.parentId) && !hasCycle(b) ? b.parentId : null;
    (kids.get(parent) ?? kids.set(parent, []).get(parent)!).push(b);
  }
  const build = (parent: string | null, depth: number): NotebookNode[] =>
    (kids.get(parent) ?? []).sort(bySort).map((b) => ({ notebook: b, depth, children: depth + 1 < MAX_NOTEBOOK_DEPTH ? build(b.id, depth + 1) : [] }));
  return build(null, 0);
}

export function descendantIds(id: string, all: Notebook[]): string[] {
  const out: string[] = [];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const b of all) if (b.parentId === cur && b.id !== id && !out.includes(b.id)) { out.push(b.id); stack.push(b.id); }
  }
  return out;
}

/** Depth of a notebook (1 = top level). */
export function depthOf(id: string | null, all: Notebook[]): number {
  let d = 0;
  const byId = new Map(all.map((b) => [b.id, b]));
  const seen = new Set<string>();
  for (let cur = id ? byId.get(id) : undefined; cur && !seen.has(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined) { d++; seen.add(cur.id); }
  return d;
}

/** Height of the subtree rooted at id (1 = no children). */
function height(id: string, all: Notebook[]): number {
  const kids = all.filter((b) => b.parentId === id && b.id !== id);
  return 1 + Math.max(0, ...kids.map((k) => height(k.id, all)));
}

export type MoveCheck = { ok: true } | { ok: false; reason: string };

export function canMoveNotebook(id: string, newParentId: string | null, all: Notebook[]): MoveCheck {
  if (newParentId === null) return { ok: true };
  if (newParentId === id) return { ok: false, reason: 'A notebook cannot sit inside itself.' };
  if (descendantIds(id, all).includes(newParentId)) return { ok: false, reason: 'A notebook cannot move inside one of its own sub-notebooks.' };
  if (depthOf(newParentId, all) + height(id, all) > MAX_NOTEBOOK_DEPTH) return { ok: false, reason: `Notebooks can be nested ${MAX_NOTEBOOK_DEPTH} levels deep at most.` };
  return { ok: true };
}

/** Ids of the notebook and everything under it. Used so a notebook view shows its sub-notebooks' notes too. */
export function subtreeIds(id: string, all: Notebook[]): Set<string> {
  return new Set([id, ...descendantIds(id, all)]);
}

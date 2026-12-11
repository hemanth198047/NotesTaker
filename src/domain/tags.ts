import { LIMITS, type Note } from './types';

const MAX_DEPTH = 4;

/** "#Chem / Organic" -> "chem/organic". Returns '' if nothing usable remains. */
export function normalizeTag(input: string): string {
  const cleaned = input
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_\-/]/gu, '');
  const parts = cleaned.split('/').filter(Boolean).slice(0, MAX_DEPTH);
  return parts.join('/').slice(0, LIMITS.tag);
}

export function normalizeTags(list: string[]): string[] {
  const out: string[] = [];
  for (const t of list) {
    const n = normalizeTag(t);
    if (n && !out.includes(n)) out.push(n);
    if (out.length >= LIMITS.tags) break;
  }
  return out;
}

/** True if a note tag equals the filter path or sits underneath it. */
export function tagMatches(noteTag: string, filter: string): boolean {
  return noteTag === filter || noteTag.startsWith(filter + '/');
}

export interface TagNode {
  path: string;
  name: string;
  count: number; // notes under this tag, including children
  children: TagNode[];
}

export function buildTagTree(notes: Pick<Note, 'tags'>[]): TagNode[] {
  const nodes = new Map<string, TagNode>();
  const sets = new Map<string, Set<number>>();
  notes.forEach((n, idx) => {
    for (const tag of n.tags) {
      const parts = tag.split('/');
      for (let i = 1; i <= parts.length; i++) {
        const path = parts.slice(0, i).join('/');
        if (!nodes.has(path)) {
          nodes.set(path, { path, name: parts[i - 1], count: 0, children: [] });
          sets.set(path, new Set());
        }
        sets.get(path)!.add(idx);
      }
    }
  });
  const roots: TagNode[] = [];
  for (const [path, node] of nodes) {
    node.count = sets.get(path)!.size;
    const slash = path.lastIndexOf('/');
    if (slash === -1) roots.push(node);
    else nodes.get(path.slice(0, slash))!.children.push(node);
  }
  const sort = (xs: TagNode[]) => {
    xs.sort((a, b) => a.name.localeCompare(b.name));
    xs.forEach((x) => sort(x.children));
  };
  sort(roots);
  return roots;
}

/** Moves a tag and everything under it: "chem" -> "science/chem" turns "chem/organic" into "science/chem/organic". Merges when the target already exists. */
export function renameTagIn(tags: string[], from: string, to: string): string[] {
  const dest = normalizeTag(to);
  if (!dest || !from) return tags;
  return normalizeTags(tags.map((t) => (t === from ? dest : t.startsWith(from + '/') ? dest + t.slice(from.length) : t)));
}
/** Removes a tag and the tags under it. */
export function removeTagIn(tags: string[], path: string): string[] {
  return tags.filter((t) => !(t === path || t.startsWith(path + '/')));
}

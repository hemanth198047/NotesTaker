import type { Note } from './types';
import { LinkIndex } from './links';

export interface GNode { id: string; title: string; x: number; y: number; degree: number; center: boolean }
export interface GEdge { from: string; to: string }
export interface Graph { nodes: GNode[]; edges: GEdge[]; truncated: boolean }

export const MAX_GRAPH_NODES = 150;

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };

/** Notes and the links between them. With `centre` only that note's neighbourhood (up to `depth` links away) is included. */
export function buildGraph(notes: Pick<Note, 'id' | 'title' | 'text' | 'doc' | 'state'>[], index: LinkIndex, centre: string | null, depth = 1): Omit<Graph, 'nodes'> & { nodes: Omit<GNode, 'x' | 'y'>[] } {
  const live = new Map(notes.filter((n) => n.state !== 'trashed').map((n) => [n.id, n]));
  const edgeKey = new Set<string>();
  const edges: GEdge[] = [];
  const add = (a: string, b: string) => { const k = `${a}>${b}`; if (!edgeKey.has(k) && live.has(a) && live.has(b)) { edgeKey.add(k); edges.push({ from: a, to: b }); } };
  let ids: Set<string>;
  if (centre && live.has(centre)) {
    ids = new Set([centre]);
    let frontier = [centre];
    for (let d = 0; d < depth; d++) {
      const next: string[] = [];
      for (const id of frontier) for (const o of [...index.linksFrom(id), ...index.backlinks(id)]) if (live.has(o) && !ids.has(o)) { ids.add(o); next.push(o); }
      frontier = next;
    }
  } else {
    // Global view: only notes that take part in a link, so the picture is not a cloud of loose dots.
    ids = new Set();
    for (const id of live.keys()) if (index.linksFrom(id).length || index.backlinks(id).length) ids.add(id);
  }
  for (const id of ids) for (const t of index.linksFrom(id)) if (ids.has(t)) add(id, t);
  const degree = new Map<string, number>();
  for (const e of edges) { degree.set(e.from, (degree.get(e.from) ?? 0) + 1); degree.set(e.to, (degree.get(e.to) ?? 0) + 1); }
  let list = [...ids];
  let truncated = false;
  if (list.length > MAX_GRAPH_NODES) {
    truncated = true;
    list = list.sort((a, b) => (b === centre ? 1 : 0) - (a === centre ? 1 : 0) || (degree.get(b) ?? 0) - (degree.get(a) ?? 0) || a.localeCompare(b)).slice(0, MAX_GRAPH_NODES);
  }
  const keep = new Set(list);
  const kept = edges.filter((e) => keep.has(e.from) && keep.has(e.to));
  return {
    truncated,
    edges: kept,
    nodes: list.map((id) => ({ id, title: live.get(id)!.title.trim() || live.get(id)!.text.split('\n')[0]?.slice(0, 60) || 'Untitled', degree: degree.get(id) ?? 0, center: id === centre })),
  };
}

/** A force-directed layout that gives the same picture for the same input. Positions are inside 0..width, 0..height. */
export function layout(g: ReturnType<typeof buildGraph>, width: number, height: number, iterations = 220): Graph {
  const n = g.nodes.length;
  const pos = g.nodes.map((nd, i) => {
    if (nd.center) return { x: width / 2, y: height / 2 };
    const a = hash(nd.id) * Math.PI * 2 + i * 0.01; const r = Math.min(width, height) * (0.25 + 0.2 * hash(nd.id + 'r'));
    return { x: width / 2 + Math.cos(a) * r, y: height / 2 + Math.sin(a) * r };
  });
  const idx = new Map(g.nodes.map((nd, i) => [nd.id, i]));
  const k = Math.sqrt((width * height) / Math.max(1, n)) * 0.8;
  const pad = 28;
  for (let it = 0; it < iterations; it++) {
    const t = 1 - it / iterations; // cooling
    const disp = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = pos[i].x - pos[j].x; let dy = pos[i].y - pos[j].y;
        let d = Math.hypot(dx, dy);
        if (d < 0.01) { dx = hash(g.nodes[i].id) - 0.5; dy = hash(g.nodes[j].id) - 0.5; d = Math.hypot(dx, dy) || 0.01; }
        const f = (k * k) / d;
        disp[i].x += (dx / d) * f; disp[i].y += (dy / d) * f;
        disp[j].x -= (dx / d) * f; disp[j].y -= (dy / d) * f;
      }
    }
    for (const e of g.edges) {
      const a = idx.get(e.from)!; const b = idx.get(e.to)!;
      const dx = pos[a].x - pos[b].x; const dy = pos[a].y - pos[b].y;
      const d = Math.hypot(dx, dy) || 0.01;
      const f = (d * d) / k;
      disp[a].x -= (dx / d) * f; disp[a].y -= (dy / d) * f;
      disp[b].x += (dx / d) * f; disp[b].y += (dy / d) * f;
    }
    for (let i = 0; i < n; i++) {
      // A gentle pull to the middle keeps separate islands on screen.
      disp[i].x += (width / 2 - pos[i].x) * 0.05; disp[i].y += (height / 2 - pos[i].y) * 0.05;
      const d = Math.hypot(disp[i].x, disp[i].y) || 1;
      const step = Math.min(d, 24 * t + 1);
      if (!g.nodes[i].center) { pos[i].x += (disp[i].x / d) * step; pos[i].y += (disp[i].y / d) * step; }
      pos[i].x = Math.min(width - pad, Math.max(pad, pos[i].x)); pos[i].y = Math.min(height - pad, Math.max(pad, pos[i].y));
    }
  }
  return { truncated: g.truncated, edges: g.edges, nodes: g.nodes.map((nd, i) => ({ ...nd, x: pos[i].x, y: pos[i].y })) };
}

/** A canvas (C12): cards of notes or free text placed on an unbounded plane, joined by arrows. One record per canvas, so each can sync alone. */
export interface CanvasNode { id: string; kind: 'note' | 'text'; x: number; y: number; w: number; h: number; noteId?: string; text?: string }
export interface CanvasEdge { id: string; from: string; to: string; label: string }
export interface Canvas { id: string; name: string; nodes: CanvasNode[]; edges: CanvasEdge[]; createdAt: number; updatedAt: number }

export const MAX_NODES = 500;
export const MAX_EDGES = 1000;
export const LIMIT = 100000; // coordinates stay within +-LIMIT
export const MIN_W = 120; export const MIN_H = 60; export const MAX_W = 1200; export const MAX_H = 1200;
const ID_RE = /^[0-9A-Za-z_-]{3,40}$/;
const clamp = (n: unknown, lo: number, hi: number, d: number) => { const v = Number(n); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };

export function cleanCanvas(raw: unknown): Canvas | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Canvas>;
  if (typeof r.id !== 'string' || !ID_RE.test(r.id)) return null;
  const ids = new Set<string>(); const nodes: CanvasNode[] = [];
  for (const n of Array.isArray(r.nodes) ? (r.nodes as Partial<CanvasNode>[]) : []) {
    if (nodes.length >= MAX_NODES || !n || typeof n.id !== 'string' || !ID_RE.test(n.id) || ids.has(n.id)) continue;
    const base = { id: n.id, x: Math.round(clamp(n.x, -LIMIT, LIMIT, 0)), y: Math.round(clamp(n.y, -LIMIT, LIMIT, 0)), w: Math.round(clamp(n.w, MIN_W, MAX_W, 240)), h: Math.round(clamp(n.h, MIN_H, MAX_H, 120)) };
    if (n.kind === 'note' && typeof n.noteId === 'string' && n.noteId) { ids.add(n.id); nodes.push({ ...base, kind: 'note', noteId: n.noteId.slice(0, 40) }); }
    else if (n.kind === 'text') { ids.add(n.id); nodes.push({ ...base, kind: 'text', text: typeof n.text === 'string' ? n.text.slice(0, 2000) : '' }); }
  }
  const eids = new Set<string>(); const pair = new Set<string>(); const edges: CanvasEdge[] = [];
  for (const e of Array.isArray(r.edges) ? (r.edges as Partial<CanvasEdge>[]) : []) {
    if (edges.length >= MAX_EDGES || !e || typeof e.id !== 'string' || !ID_RE.test(e.id) || eids.has(e.id)) continue;
    if (typeof e.from !== 'string' || typeof e.to !== 'string' || e.from === e.to || !ids.has(e.from) || !ids.has(e.to) || pair.has(`${e.from}>${e.to}`)) continue;
    eids.add(e.id); pair.add(`${e.from}>${e.to}`); edges.push({ id: e.id, from: e.from, to: e.to, label: typeof e.label === 'string' ? e.label.slice(0, 80) : '' });
  }
  return { id: r.id, name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 80) : 'Untitled canvas', nodes, edges, createdAt: Number(r.createdAt) || 0, updatedAt: Number(r.updatedAt) || 0 };
}

export const moveNode = (c: Canvas, id: string, x: number, y: number): Canvas => ({ ...c, nodes: c.nodes.map((n) => (n.id === id ? { ...n, x: Math.round(clamp(x, -LIMIT, LIMIT, n.x)), y: Math.round(clamp(y, -LIMIT, LIMIT, n.y)) } : n)) });
export const resizeNode = (c: Canvas, id: string, w: number, h: number): Canvas => ({ ...c, nodes: c.nodes.map((n) => (n.id === id ? { ...n, w: Math.round(clamp(w, MIN_W, MAX_W, n.w)), h: Math.round(clamp(h, MIN_H, MAX_H, n.h)) } : n)) });
/** Removes a card and every arrow that touched it. */
export const removeNode = (c: Canvas, id: string): Canvas => ({ ...c, nodes: c.nodes.filter((n) => n.id !== id), edges: c.edges.filter((e) => e.from !== id && e.to !== id) });
/** Adds an arrow unless it would repeat one, point at itself, or touch a missing card. */
export function addEdge(c: Canvas, id: string, from: string, to: string): Canvas {
  const has = (x: string) => c.nodes.some((n) => n.id === x);
  if (from === to || !has(from) || !has(to) || c.edges.some((e) => e.from === from && e.to === to)) return c;
  return c.edges.length >= MAX_EDGES ? c : { ...c, edges: [...c.edges, { id, from, to, label: '' }] };
}

/** Where a new card goes: right of the rightmost card on the first row that is free, so cards never stack on top of each other. */
export function freeSpot(c: Canvas, w = 240, h = 120, near?: { x: number; y: number }): { x: number; y: number } {
  const gap = 24;
  const hits = (x: number, y: number) => c.nodes.some((n) => x < n.x + n.w + gap && x + w + gap > n.x && y < n.y + n.h + gap && y + h + gap > n.y);
  let x = near?.x ?? 0; let y = near?.y ?? 0;
  for (let i = 0; i < 400 && hits(x, y); i++) { x += w + gap; if (i % 8 === 7) { x = near?.x ?? 0; y += h + gap; } }
  return { x: Math.round(x), y: Math.round(y) };
}

export interface View { x: number; y: number; k: number } // screen = (world - origin) * k, origin = (x, y) is the world point at the top-left
export const MIN_K = 0.1; export const MAX_K = 3;
/** Zooms about a screen point so the world point under it stays put. */
export function zoomAt(v: View, factor: number, sx: number, sy: number): View {
  const k = Math.min(MAX_K, Math.max(MIN_K, v.k * factor));
  const wx = v.x + sx / v.k; const wy = v.y + sy / v.k;
  return { k, x: wx - sx / k, y: wy - sy / k };
}
/** A view that shows every card with some margin in a viewport of `w` x `h`. */
export function fitView(c: Canvas, w: number, h: number, pad = 40): View {
  if (!c.nodes.length || w <= 0 || h <= 0) return { x: 0, y: 0, k: 1 };
  const x0 = Math.min(...c.nodes.map((n) => n.x)); const y0 = Math.min(...c.nodes.map((n) => n.y));
  const x1 = Math.max(...c.nodes.map((n) => n.x + n.w)); const y1 = Math.max(...c.nodes.map((n) => n.y + n.h));
  const k = Math.min(1, Math.min(MAX_K, Math.max(MIN_K, Math.min((w - pad * 2) / (x1 - x0), (h - pad * 2) / (y1 - y0)))));
  return { k, x: x0 - (w / k - (x1 - x0)) / 2, y: y0 - (h / k - (y1 - y0)) / 2 };
}
/** Point where the line from a card's centre toward another point leaves the card's edge (for arrow ends). */
export function edgePoint(n: CanvasNode, toward: { x: number; y: number }): { x: number; y: number } {
  const cx = n.x + n.w / 2; const cy = n.y + n.h / 2; const dx = toward.x - cx; const dy = toward.y - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const t = Math.min(dx ? (n.w / 2) / Math.abs(dx) : Infinity, dy ? (n.h / 2) / Math.abs(dy) : Infinity);
  return { x: cx + dx * t, y: cy + dy * t };
}

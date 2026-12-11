import { newId } from './ids';

/** Node types that can be referred to by a stable id (block references, embeds, query results). */
export const BLOCK_TYPES = ['paragraph', 'heading', 'blockquote', 'codeBlock', 'listItem', 'taskItem', 'mathBlock'] as const;
const SET = new Set<string>(BLOCK_TYPES);
export const isBlockType = (t: string) => SET.has(t);
const ID_OK = /^[0-9A-Za-z_-]{6,40}$/;
export const isBlockId = (v: unknown): v is string => typeof v === 'string' && ID_OK.test(v);

interface J { type?: string; attrs?: Record<string, unknown>; content?: J[]; [k: string]: unknown }

/**
 * Gives every referable block in a document (JSON) an id, and a fresh one to any later block that repeats an
 * id already seen (a split, a copy or a paste). The first holder keeps its id. Returns the same object when nothing changed.
 */
export function ensureBlockIds<T extends J>(doc: T, make: () => string = newId): T {
  const seen = new Set<string>();
  let changed = false;
  const walk = (n: J): J => {
    let out = n;
    if (n.type && SET.has(n.type)) {
      const cur = n.attrs?.bid;
      if (!isBlockId(cur) || seen.has(cur)) { let id = make(); while (seen.has(id)) id = make(); seen.add(id); out = { ...n, attrs: { ...(n.attrs ?? {}), bid: id } }; changed = true; }
      else seen.add(cur);
    }
    if (Array.isArray(out.content)) {
      let kids: J[] | null = null;
      out.content.forEach((c, i) => { const w = walk(c); if (w !== c) { kids ??= out.content!.slice(); kids[i] = w; } });
      if (kids) out = { ...out, content: kids };
    }
    return out;
  };
  const res = walk(doc);
  return (changed ? res : doc) as T;
}

/** Finds a block by id; returns the node JSON or null. */
export function findBlock(doc: J, id: string): J | null {
  let hit: J | null = null;
  const walk = (n: J) => { if (hit) return; if (n.attrs?.bid === id && n.type && SET.has(n.type)) { hit = n; return; } n.content?.forEach(walk); };
  walk(doc);
  return hit;
}

/** All block ids in reading order with a short text preview, for pickers. */
export function listBlocks(doc: J): { id: string; type: string; text: string }[] {
  const out: { id: string; type: string; text: string }[] = [];
  const text = (n: J): string => (typeof n.text === 'string' ? n.text : (n.content ?? []).map(text).join(''));
  const walk = (n: J) => { if (n.type && SET.has(n.type) && isBlockId(n.attrs?.bid)) { const t = text(n).trim(); if (t) out.push({ id: n.attrs!.bid as string, type: n.type, text: t.slice(0, 120) }); } n.content?.forEach(walk); };
  walk(doc);
  return out;
}

const textOf = (n: J): string => (typeof n.text === 'string' ? n.text : (n.content ?? []).map(textOf).join(''));

/**
 * After a note is rewritten from outside the editor (Markdown source mode), hands each new block the id of an old block of the same
 * type and identical text, so block embeds and references in other notes keep resolving. Each old id is used once, in reading order.
 */
export function carryBlockIds<T extends J>(oldDoc: J, newDoc: T): T {
  const pool = new Map<string, string[]>();
  const collect = (n: J) => {
    if (n.type && SET.has(n.type) && isBlockId(n.attrs?.bid)) { const k = `${n.type}\u0000${textOf(n)}`; const a = pool.get(k) ?? []; a.push(n.attrs!.bid as string); pool.set(k, a); }
    n.content?.forEach(collect);
  };
  collect(oldDoc);
  const used = new Set<string>();
  const walk = (n: J): J => {
    let out = n;
    if (n.type && SET.has(n.type)) {
      const a = pool.get(`${n.type}\u0000${textOf(n)}`);
      const id = a?.shift();
      if (id && !used.has(id)) { used.add(id); out = { ...n, attrs: { ...(n.attrs ?? {}), bid: id } }; }
    }
    if (Array.isArray(out.content)) out = { ...out, content: out.content.map(walk) };
    return out;
  };
  return walk(newDoc) as T;
}

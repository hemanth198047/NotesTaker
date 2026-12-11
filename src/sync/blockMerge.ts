// H02: when two people edit different paragraphs of one note, both edits are kept. Text is merged per top-level
// block (found by its stable id). Two edits to the SAME plain text block (only text, no images or maths inside) are
// merged character by character when the changed stretches do not touch; touching edits, an edit against a deletion,
// or a block with other inline content fall back to the conflict copy. This is a three-way merge, not live co-editing.
import { canon } from './merge';

interface J { type?: string; attrs?: Record<string, unknown>; content?: J[]; [k: string]: unknown }
type Doc = { content?: J[] } & J;

const firstBid = (n: J): string | null => {
  if (typeof n.attrs?.bid === 'string') return n.attrs.bid;
  for (const c of n.content ?? []) { const b = firstBid(c); if (b) return b; }
  return null;
};
/** Key per top-level block, or null if any block cannot be told apart (then no merge is attempted). */
function keyed(doc: Doc): { keys: string[]; by: Map<string, J> } | null {
  const keys: string[] = []; const by = new Map<string, J>();
  for (const n of doc.content ?? []) { const k = firstBid(n); if (!k || by.has(k)) return null; keys.push(k); by.set(k, n); }
  return { keys, by };
}
// ---- same-block merge ----
interface Ch { c: string; m: string }
const flat = (b: J): Ch[] | null => {
  const out: Ch[] = [];
  for (const n of b.content ?? []) {
    if (n.type !== 'text' || typeof n.text !== 'string') return null;
    const m = JSON.stringify(n.marks ?? []);
    for (const c of Array.from(n.text as string)) out.push({ c, m });
  }
  return out;
};
const same = (a: Ch, b: Ch) => a.c === b.c && a.m === b.m;
interface Hunk { s: number; e: number; ins: Ch[] } // replace base[s,e) with ins
/** Edit script from base to other: common prefix and suffix are trimmed, then an LCS walk finds the changed stretches. */
function hunks(base: Ch[], other: Ch[]): Hunk[] | null {
  let p = 0; while (p < base.length && p < other.length && same(base[p], other[p])) p++;
  let q = 0; while (q < base.length - p && q < other.length - p && same(base[base.length - 1 - q], other[other.length - 1 - q])) q++;
  const a = base.slice(p, base.length - q); const b = other.slice(p, other.length - q);
  if (a.length * b.length > 4_000_000) return null;
  const n = a.length; const m = b.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = same(a[i], b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: Hunk[] = []; let i = 0; let j = 0; let cur: Hunk | null = null;
  const flush = () => { if (cur) { out.push(cur); cur = null; } };
  while (i < n || j < m) {
    if (i < n && j < m && same(a[i], b[j])) { flush(); i++; j++; continue; }
    cur ??= { s: p + i, e: p + i, ins: [] };
    if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) { cur.ins.push(b[j]); j++; } else { i++; cur.e = p + i; }
  }
  flush(); return out;
}
function mergeText(base: J, local: J, remote: J): J | null {
  if (base.type !== local.type || base.type !== remote.type || JSON.stringify(base.attrs) !== JSON.stringify(local.attrs) || JSON.stringify(base.attrs) !== JSON.stringify(remote.attrs)) return null;
  if (!['paragraph', 'heading'].includes(base.type ?? '')) return null;
  const B = flat(base); const L = flat(local); const R = flat(remote); if (!B || !L || !R) return null;
  const hl = hunks(B, L); const hr = hunks(B, R); if (!hl || !hr) return null;
  for (const x of hl) for (const y of hr) if (x.s <= y.e && y.s <= x.e) return null; // touching or overlapping stretches
  const all = [...hl, ...hr].sort((x, y) => x.s - y.s || x.e - y.e);
  const out: Ch[] = []; let at = 0;
  for (const h of all) { out.push(...B.slice(at, h.s), ...h.ins); at = h.e; }
  out.push(...B.slice(at));
  const content: J[] = [];
  for (const c of out) { const last = content[content.length - 1]; const marks = JSON.parse(c.m) as unknown[];
    if (last && JSON.stringify(last.marks ?? []) === c.m) last.text = (last.text as string) + c.c; else content.push(marks.length ? { type: 'text', text: c.c, marks } : { type: 'text', text: c.c }); }
  return { ...local, content };
}
const inOrder = (a: string[], b: string[]) => a.length === b.length && a.every((k, i) => k === b[i]);

export function mergeBlocks(base: Doc | null | undefined, local: Doc, remote: Doc): Doc | null {
  if (!base) return null;
  const B = keyed(base); const L = keyed(local); const R = keyed(remote); if (!B || !L || !R) return null;
  const keep = new Map<string, J>(); // resolved blocks that survive
  for (const k of new Set([...B.keys, ...L.keys, ...R.keys])) {
    const b = B.by.get(k); const l = L.by.get(k); const r = R.by.get(k);
    const cb = b ? canon(b) : null; const cl = l ? canon(l) : null; const cr = r ? canon(r) : null;
    let pick: J | undefined;
    if (cl === cr) pick = l;
    else if (cl === cb) pick = r;
    else if (cr === cb) pick = l;
    else if (b && l && r) { const m = mergeText(b, l, r); if (!m) return null; pick = m; } // both edited the same block
    else return null; // one side deleted what the other edited
    if (pick) keep.set(k, pick);
  }
  const common = B.keys.filter((k) => L.by.has(k) && R.by.has(k));
  const ord = (d: string[]) => d.filter((k) => common.includes(k));
  const lc = ord(L.keys); const rc = ord(R.keys); const bc = common;
  let skeleton: string[]; let other: string[];
  if (inOrder(lc, bc)) { skeleton = R.keys; other = L.keys; } else if (inOrder(rc, bc) || inOrder(lc, rc)) { skeleton = L.keys; other = R.keys; } else return null; // both reordered differently
  const out = skeleton.filter((k) => keep.has(k));
  other.forEach((k, i) => {
    if (!keep.has(k) || out.includes(k)) return;
    let at = 0; for (let j = i - 1; j >= 0; j--) { const p = out.indexOf(other[j]); if (p >= 0) { at = p + 1; break; } }
    out.splice(at, 0, k);
  });
  return { ...remote, content: out.map((k) => keep.get(k)!) };
}

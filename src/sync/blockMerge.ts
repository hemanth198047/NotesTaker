// H02: when two people edit different paragraphs of one note, both edits are kept. Text is merged per top-level
// block (found by its stable id); two edits to the SAME block, or an edit against a deletion, are not merged and the
// caller falls back to the conflict copy. This is not character-level co-editing.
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
    else return null; // both sides changed this block (or one deleted what the other edited)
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

// Pure merge logic for sync. No I/O, so every rule here is unit-tested.
//
// A "base" is the last version of a record both sides agreed on. For each field:
//   only one side changed it  -> take that side
//   both changed it the same  -> take it
//   both changed it          -> the server's value wins and an Activity entry says so,
//                                EXCEPT the note body: the local body is kept and the other
//                                body is saved as a "conflict copy" note, so no text is lost.
// Edits beat deletes in both directions.
import type { Note, Notebook } from '../domain/types';
import { docToText } from '../domain/notes';
import { mergeBlocks } from './blockMerge';

export interface ActivityItem { id: string; at: number; kind: 'conflict-copy' | 'field' | 'delete-vs-edit' | 'skipped'; recId: string; /** For a conflict copy: the note it was kept next to. */ origId?: string; title: string; message: string }

/** JSON with sorted keys, so two equal documents compare equal whatever their key order. */
export function canon(v: unknown): string {
  if (v === undefined) return 'undefined';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`;
}
export const same = (a: unknown, b: unknown) => canon(a) === canon(b);

type Pick = { value: unknown; from: 'local' | 'remote' | 'same'; conflict: boolean };
/** Three-way choice for one value. */
export function pick3(base: unknown, local: unknown, remote: unknown): Pick {
  if (same(local, remote)) return { value: local, from: 'same', conflict: false };
  if (same(local, base)) return { value: remote, from: 'remote', conflict: false };
  if (same(remote, base)) return { value: local, from: 'local', conflict: false };
  return { value: remote, from: 'remote', conflict: true };
}

/** Merges a map key by key (used for properties). Conflicts go to the remote value. */
function mergeMap(base: Record<string, unknown> | undefined, local: Record<string, unknown>, remote: Record<string, unknown>, onConflict: (key: string) => void): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    const p = pick3(base?.[k], local[k], remote[k]);
    if (p.conflict) onConflict(k);
    if (p.value !== undefined) out[k] = p.value;
  }
  return out;
}

const NOTE_FIELDS = ['title', 'notebookId', 'tags', 'pinned', 'favorite', 'state', 'trashedAt', 'color'] as const;
const NOTEBOOK_FIELDS = ['name', 'emoji', 'hue', 'parentId', 'sort', 'examDate', 'state'] as const;

export interface NoteMerge { merged: Note; copy: Note | null; activity: Omit<ActivityItem, 'id' | 'at'>[] }

export function mergeNote(base: Note | null, local: Note, remote: Note, newId: () => string): NoteMerge {
  const activity: NoteMerge['activity'] = [];
  const merged: Note = { ...remote };
  const label = local.title || remote.title || 'Untitled';
  for (const f of NOTE_FIELDS) {
    const p = pick3(base?.[f], local[f], remote[f]);
    (merged as unknown as Record<string, unknown>)[f] = p.value;
    if (p.conflict) activity.push({ kind: 'field', recId: local.id, title: label, message: `“${f}” was changed on two devices. Kept the other device's value.` });
  }
  // properties: key by key, and the `fields` map inside it key by key
  const lp = local.properties ?? {}; const rp = remote.properties ?? {}; const bp = base?.properties;
  const props = mergeMap(bp, lp, rp, (k) => { if (k !== 'fields' && k !== 'comments') activity.push({ kind: 'field', recId: local.id, title: label, message: `Property “${k}” was changed on two devices. Kept the other device's value.` }); });
  const lf = (lp.fields ?? {}) as Record<string, unknown>; const rf = (rp.fields ?? {}) as Record<string, unknown>; const bf = bp?.fields as Record<string, unknown> | undefined;
  if (Object.keys(lf).length || Object.keys(rf).length) props.fields = mergeMap(bf, lf, rf, (k) => activity.push({ kind: 'field', recId: local.id, title: label, message: `Property value “${k}” was changed on two devices. Kept the other device's value.` }));
  const lc = (lp.comments ?? {}) as Record<string, unknown>; const rc = (rp.comments ?? {}) as Record<string, unknown>; const bc = bp?.comments as Record<string, unknown> | undefined;
  if (Object.keys(lc).length || Object.keys(rc).length) props.comments = mergeMap(bc, lc, rc, () => { /* one comment edited on two devices: the other device's version is kept */ });
  merged.properties = props;
  // body
  const d = pick3(base?.doc, local.doc, remote.doc);
  const lk = pick3(base?.lock, local.lock, remote.lock); // a locked note's body is its sealed envelope
  merged.lock = lk.value as Note['lock']; if (merged.lock === undefined) delete merged.lock;
  let copy: Note | null = null;
  const joined = d.conflict && !lk.conflict && !local.lock && !remote.lock ? mergeBlocks(base?.doc as never, local.doc as never, remote.doc as never) : null;
  if (joined) {
    merged.doc = joined as never; merged.text = docToText(joined as never);
    activity.push({ kind: 'field', recId: local.id, title: label, message: 'Edits to different paragraphs were combined. Nothing was lost.' });
  } else if (d.conflict || lk.conflict) {
    merged.doc = local.doc; merged.text = local.text; if (local.lock) merged.lock = local.lock; else delete merged.lock;
    copy = { ...remote, id: newId(), title: `${remote.title || 'Untitled'} (conflict copy)`, pinned: false, favorite: false, rev: 1, deviceId: local.deviceId, createdAt: remote.updatedAt, updatedAt: Math.max(local.updatedAt, remote.updatedAt) + 1 };
    activity.push({ kind: 'conflict-copy', recId: copy.id, origId: local.id, title: label, message: 'The text was edited on two devices. Both versions are kept: yours here, the other as a “conflict copy” note.' });
  } else {
    merged.doc = d.value as Note['doc']; merged.text = d.from === 'local' ? local.text : remote.text;
  }
  merged.createdAt = Math.min(local.createdAt, remote.createdAt);
  merged.updatedAt = Math.max(local.updatedAt, remote.updatedAt);
  merged.rev = Math.max(local.rev, remote.rev) + 1;
  merged.deviceId = local.deviceId;
  return { merged, copy, activity };
}

export function mergeNotebook(base: Notebook | null, local: Notebook, remote: Notebook): { merged: Notebook; activity: NoteMerge['activity'] } {
  const activity: NoteMerge['activity'] = []; const merged: Notebook = { ...remote };
  for (const f of NOTEBOOK_FIELDS) {
    const p = pick3(base?.[f], local[f], remote[f]);
    (merged as unknown as Record<string, unknown>)[f] = p.value;
    if (p.conflict) activity.push({ kind: 'field', recId: local.id, title: local.name, message: `Notebook “${f}” was changed on two devices. Kept the other device's value.` });
  }
  merged.createdAt = Math.min(local.createdAt, remote.createdAt); merged.updatedAt = Math.max(local.updatedAt, remote.updatedAt);
  return { merged, activity };
}

// ---- the other record kinds ---------------------------------------------------------------

type Rec = Record<string, unknown>;
const IGNORED = new Set(['updatedAt']);

/** Field by field, for flat records (property definitions, smart folders, file descriptions). */
export function mergeFlat<T extends { id: string }>(base: T | null, local: T, remote: T, label: string, what: string): { merged: T; activity: NoteMerge['activity'] } {
  const activity: NoteMerge['activity'] = []; const merged: Rec = { ...(remote as Rec) };
  const keys = new Set([...Object.keys(local as Rec), ...Object.keys(remote as Rec)]);
  for (const k of keys) {
    const p = pick3((base as Rec | null)?.[k], (local as Rec)[k], (remote as Rec)[k]);
    if (p.value === undefined) delete merged[k]; else merged[k] = p.value;
    if (p.conflict && !IGNORED.has(k)) activity.push({ kind: 'field', recId: local.id, title: label, message: `${what} “${k}” was changed on two devices. Kept the other device's value.` });
  }
  return { merged: merged as T, activity };
}

/** A flashcard's schedule: the more recent review wins (it already includes the older one's effect as far as we can tell). */
export function mergeCard<T extends { last: number; reps: number }>(local: T, remote: T): T {
  if (local.last !== remote.last) return local.last > remote.last ? local : remote;
  return local.reps > remote.reps ? local : remote;
}

interface CanvasLike { id: string; name: string; nodes: { id: string }[]; edges: { id: string }[]; createdAt: number; updatedAt: number }
function mergeById<T extends { id: string }>(base: T[] | undefined, local: T[], remote: T[], onConflict: (id: string) => void): T[] {
  const b = new Map((base ?? []).map((x) => [x.id, x])); const l = new Map(local.map((x) => [x.id, x])); const r = new Map(remote.map((x) => [x.id, x]));
  const out: T[] = [];
  for (const id of new Set([...l.keys(), ...r.keys()])) {
    const p = pick3(b.get(id), l.get(id), r.get(id));
    if (p.conflict) onConflict(id);
    if (p.value !== undefined) out.push(p.value as T);
  }
  return out;
}
/** Canvas: cards and arrows are merged one by one, so moving different cards on two devices keeps both moves. */
export function mergeCanvas<T extends CanvasLike>(base: T | null, local: T, remote: T): { merged: T; activity: NoteMerge['activity'] } {
  const activity: NoteMerge['activity'] = []; let n = 0;
  const bump = () => { n++; };
  const nodes = mergeById(base?.nodes, local.nodes, remote.nodes, bump); const edges = mergeById(base?.edges, local.edges, remote.edges, bump);
  const name = pick3(base?.name, local.name, remote.name); if (name.conflict) n++;
  if (n) activity.push({ kind: 'field', recId: local.id, title: String(name.value || local.name), message: `${n} card or arrow change${n > 1 ? 's were' : ' was'} made on two devices. Kept the other device's version of ${n > 1 ? 'them' : 'it'}.` });
  return { merged: { ...remote, name: name.value as string, nodes, edges, createdAt: Math.min(local.createdAt, remote.createdAt), updatedAt: Math.max(local.updatedAt, remote.updatedAt) }, activity };
}

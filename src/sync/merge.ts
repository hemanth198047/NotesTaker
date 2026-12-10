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

export interface ActivityItem { id: string; at: number; kind: 'conflict-copy' | 'field' | 'delete-vs-edit'; recId: string; title: string; message: string }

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
  const props = mergeMap(bp, lp, rp, (k) => { if (k !== 'fields') activity.push({ kind: 'field', recId: local.id, title: label, message: `Property “${k}” was changed on two devices. Kept the other device's value.` }); });
  const lf = (lp.fields ?? {}) as Record<string, unknown>; const rf = (rp.fields ?? {}) as Record<string, unknown>; const bf = bp?.fields as Record<string, unknown> | undefined;
  if (Object.keys(lf).length || Object.keys(rf).length) props.fields = mergeMap(bf, lf, rf, (k) => activity.push({ kind: 'field', recId: local.id, title: label, message: `Property value “${k}” was changed on two devices. Kept the other device's value.` }));
  merged.properties = props;
  // body
  const d = pick3(base?.doc, local.doc, remote.doc);
  let copy: Note | null = null;
  if (d.conflict) {
    merged.doc = local.doc; merged.text = local.text;
    copy = { ...remote, id: newId(), title: `${remote.title || 'Untitled'} (conflict copy)`, pinned: false, favorite: false, rev: 1, deviceId: local.deviceId, createdAt: remote.updatedAt, updatedAt: Math.max(local.updatedAt, remote.updatedAt) + 1 };
    activity.push({ kind: 'conflict-copy', recId: copy.id, title: label, message: 'The text was edited on two devices. Both versions are kept: yours here, the other as a “conflict copy” note.' });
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

// Records from the server are untrusted: they are coerced and sanitised before they touch the database.
import type { Note, Notebook } from '../domain/types';
import { sanitizeDoc } from '../domain/sanitize';
import { isSwatchId } from '../domain/colors';

const str = (v: unknown, max: number, fallback = '') => (typeof v === 'string' ? v.slice(0, max) : fallback);
const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const idOrNull = (v: unknown) => (typeof v === 'string' && /^[0-9A-Za-z_-]{3,64}$/.test(v) ? v : null);

import { cleanLock } from '../domain/lock';
export function cleanNote(d: unknown): Note | null {
  const r = d as Record<string, unknown> | null;
  if (!r || typeof r !== 'object' || !idOrNull(r.id)) return null;
  const doc = r.doc as Note['doc'] | undefined;
  if (!doc || typeof doc !== 'object' || doc.type !== 'doc') return null;
  let clean: Note['doc'];
  try { clean = sanitizeDoc(doc); } catch { return null; }
  if (JSON.stringify(clean).length > 4_000_000) return null;
  const state = r.state === 'archived' || r.state === 'trashed' ? r.state : 'active';
  const props = r.properties && typeof r.properties === 'object' && !Array.isArray(r.properties) ? (r.properties as Record<string, unknown>) : {};
  return {
    id: r.id as string, schemaVersion: num(r.schemaVersion, 1), title: str(r.title, 300), doc: clean, text: str(r.text, 400_000),
    notebookId: idOrNull(r.notebookId), tags: Array.isArray(r.tags) ? r.tags.filter((t): t is string => typeof t === 'string').slice(0, 100).map((t) => t.slice(0, 120)) : [],
    pinned: r.pinned === true, favorite: r.favorite === true, state, trashedAt: state === 'trashed' ? num(r.trashedAt, Date.now()) : (typeof r.trashedAt === 'number' ? r.trashedAt : null),
    color: typeof r.color === 'string' && isSwatchId(r.color) ? r.color : null, properties: props,
    createdAt: num(r.createdAt, Date.now()), updatedAt: num(r.updatedAt, Date.now()), rev: Math.max(1, Math.trunc(num(r.rev, 1))), deviceId: str(r.deviceId, 64, 'remote'),
    ...(cleanLock(r.lock) ? { lock: cleanLock(r.lock) } : {}),
  };
}

export function cleanNotebook(d: unknown): Notebook | null {
  const r = d as Record<string, unknown> | null;
  if (!r || typeof r !== 'object' || !idOrNull(r.id)) return null;
  return {
    id: r.id as string, name: str(r.name, 120, 'Notebook') || 'Notebook', emoji: typeof r.emoji === 'string' ? r.emoji.slice(0, 8) : null,
    hue: Math.min(7, Math.max(0, Math.trunc(num(r.hue)))), parentId: idOrNull(r.parentId), sort: num(r.sort), examDate: typeof r.examDate === 'number' ? r.examDate : null,
    createdAt: num(r.createdAt, Date.now()), updatedAt: num(r.updatedAt, Date.now()), state: r.state === 'trashed' ? 'trashed' : 'active',
    ...(typeof r.spaceId === 'string' && /^s[0-9a-f]{24}$/.test(r.spaceId) ? { spaceId: r.spaceId } : {}),
  };
}

import { cleanCanvas } from '../domain/canvas';
import { cleanDefs } from '../domain/props';
import { cleanSavedQueries } from '../domain/queries';
import { cleanCardStates } from '../domain/srs';
import { cleanReviewLog } from '../domain/stats';
import { cleanMeta, type FileMeta } from '../domain/files';

export type FileRec = FileMeta & { blobHash: string };
const HASH = /^[0-9a-f]{64}$/;

export function cleanFileRec(d: unknown): FileRec | null {
  const m = cleanMeta(d); const h = (d as { blobHash?: unknown } | null)?.blobHash;
  return m && typeof h === 'string' && HASH.test(h) ? { ...m, blobHash: h } : null;
}
export const cleanCanvasRec = (d: unknown) => cleanCanvas(d);
export const cleanPropDefRec = (d: unknown) => cleanDefs([d])[0] ?? null;
export const cleanQueryRec = (d: unknown) => cleanSavedQueries([d])[0] ?? null;
export const cleanCardRec = (d: unknown) => cleanCardStates([d])[0] ?? null;
export const cleanReviewRec = (d: unknown) => cleanReviewLog([d])[0] ?? null;

import { isSwatchId } from './colors';
import type { Backup, BackupFile, Note, Notebook } from './types';
import { SCHEMA_VERSION } from './types';
import { docToText, validateNote } from './notes';
import { sanitizeDoc } from './sanitize';
import { normalizeTags } from './tags';
import { cleanSavedQueries, type SavedQuery } from './queries';
import { cleanCardStates, type CardState } from './srs';
import { cleanMeta } from './files';
import { cleanLock } from './lock';
import { cleanCanvas, type Canvas } from './canvas';
import { cleanDefs, cleanFields, type PropDef } from './props';
import { cleanReviewLog, cleanFocusLog, type ReviewLog, type FocusLog } from './stats';

export class BackupError extends Error {}

export function makeBackup(notes: Note[], notebooks: Notebook[], now = Date.now(), savedQueries: SavedQuery[] = [], cardStates: CardState[] = [], study: { reviewLog?: ReviewLog[]; focusLog?: FocusLog[]; files?: BackupFile[]; propDefs?: PropDef[]; canvases?: Canvas[] } = {}): Backup {
  return { app: 'marginalia', version: 1, exportedAt: now, notes, notebooks, savedQueries, cardStates, reviewLog: study.reviewLog ?? [], focusLog: study.focusLog ?? [], files: study.files ?? [], propDefs: study.propDefs ?? [], canvases: study.canvases ?? [] };
}

const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Parse and sanitise a backup file. Throws BackupError with a human-readable reason. */
export function parseBackup(json: string): Backup {
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { throw new BackupError("That file isn't valid JSON, so it can't be a Marginalia backup."); }
  const r = raw as Partial<Backup> | null;
  if (!r || r.app !== 'marginalia' || !Array.isArray(r.notes) || !Array.isArray(r.notebooks)) {
    throw new BackupError("That file doesn't look like a Marginalia backup.");
  }
  if (num(r.version) !== 1) throw new BackupError('This backup was made by a newer version of Marginalia. Update the app and try again.');
  const notes: Note[] = [];
  for (const n of r.notes as Partial<Note>[]) {
    try {
      const doc = sanitizeDoc(n.doc as Note['doc']);
      const created = num(n.createdAt, Date.now());
      notes.push(validateNote({
        id: str(n.id),
        schemaVersion: SCHEMA_VERSION,
        title: str(n.title).slice(0, 300),
        doc,
        text: docToText(doc),
        notebookId: typeof n.notebookId === 'string' ? n.notebookId : null,
        tags: normalizeTags(Array.isArray(n.tags) ? n.tags.filter((t): t is string => typeof t === 'string') : []),
        pinned: n.pinned === true,
        favorite: n.favorite === true,
        state: n.state === 'archived' || n.state === 'trashed' ? n.state : 'active',
        trashedAt: n.state === 'trashed' ? num(n.trashedAt, Date.now()) : null,
        color: isSwatchId(n.color) ? n.color : null,
        properties: n.properties && typeof n.properties === 'object' ? (n.properties as Record<string, unknown>) : {},
        createdAt: created,
        updatedAt: num(n.updatedAt, created),
        rev: Math.max(1, num(n.rev, 1)),
        deviceId: str(n.deviceId, 'imported'),
        ...(cleanLock(n.lock) ? { lock: cleanLock(n.lock) } : {}),
      }));
    } catch { /* skip a bad note, keep the rest */ }
  }
  const notebooks: Notebook[] = (r.notebooks as Partial<Notebook>[])
    .filter((b) => typeof b.id === 'string' && typeof b.name === 'string')
    .map((b, i) => ({
      id: b.id as string,
      name: str(b.name).slice(0, 80) || 'Untitled notebook',
      emoji: typeof b.emoji === 'string' ? b.emoji : null,
      hue: Math.abs(num(b.hue, i)) % 8,
      parentId: typeof b.parentId === 'string' ? b.parentId : null,
      sort: num(b.sort, i),
      examDate: typeof b.examDate === 'number' ? b.examDate : null,
      createdAt: num(b.createdAt, Date.now()),
      updatedAt: num(b.updatedAt, Date.now()),
      state: b.state === 'trashed' ? 'trashed' : 'active',
    }));
  const files: BackupFile[] = [];
  for (const f of Array.isArray(r.files) ? r.files : []) {
    const meta = cleanMeta(f);
    const data = (f as { data?: unknown } | null)?.data;
    if (meta && typeof data === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(data) && data.length > 0) files.push({ ...meta, data });
  }
  const propDefs = cleanDefs(r.propDefs);
  if (propDefs.length) for (const n of notes) { const f = n.properties?.fields; if (f && typeof f === 'object') { const c = cleanFields(propDefs, f); if (Object.keys(c).length) n.properties = { ...n.properties, fields: c }; else { const { fields: _drop, ...rest } = n.properties; n.properties = rest; } } }
  return { app: 'marginalia', version: 1, exportedAt: num(r.exportedAt), files, notes, notebooks, propDefs, canvases: (Array.isArray(r.canvases) ? r.canvases : []).map(cleanCanvas).filter((c): c is Canvas => !!c), savedQueries: cleanSavedQueries(r.savedQueries), cardStates: cleanCardStates(r.cardStates), reviewLog: cleanReviewLog(r.reviewLog), focusLog: cleanFocusLog(r.focusLog) };
}

/** Which incoming records should be written: new ones, and ones newer than what we have. */
export function planRestore(existingNotes: Note[], existingBooks: Notebook[], incoming: Backup) {
  const en = new Map(existingNotes.map((n) => [n.id, n]));
  const eb = new Map(existingBooks.map((b) => [b.id, b]));
  const notes = incoming.notes.filter((n) => !en.has(n.id) || en.get(n.id)!.updatedAt < n.updatedAt);
  const notebooks = incoming.notebooks.filter((b) => !eb.has(b.id) || eb.get(b.id)!.updatedAt < b.updatedAt);
  return { notes, notebooks, skipped: incoming.notes.length - notes.length };
}

/** Import and export rules for the phone: what becomes notes, notebooks, files. Reading and writing device files is in screens/Transfer.tsx. */
import type { Note, Notebook } from '../../src/domain/types';
import { createNote, displayTitle } from '../../src/domain/notes';
import { markdownToDoc, noteToMarkdown, splitFrontMatter } from '../../src/domain/markdown';
import { parseEnex, planMarkdownFiles, exportMarkdownZip, type ImportPlan, type ImportSource } from '../../src/domain/importers';
import { readZip } from '../../src/domain/zip';
import { makeBackup, parseBackup, planRestore } from '../../src/domain/backup';
import { ankiExport } from '../../src/domain/anki';
import { noteToHtml } from '../../src/domain/html';
import { fieldsOf, cleanDefs } from '../../src/domain/props';
import { planSaveNotebook } from './library';
import { normalizeTags } from '../../src/domain/tags';

export const MAX_IMPORT_FILE = 300_000_000;
export interface Picked { name: string; bytes: Uint8Array }

/** Reads chosen files (a zip, .enex, or Markdown/text files) into a plan to look at before anything is created. */
export async function planFromFiles(source: ImportSource, files: Picked[]): Promise<ImportPlan> {
  const dec = new TextDecoder(); const md: { path: string; text: string }[] = []; const skipped: string[] = []; let lost = 0; const notes: ImportPlan['notes'] = [];
  for (const f of files) {
    if (f.bytes.byteLength > MAX_IMPORT_FILE) { skipped.push(`${f.name} (larger than 300 MB)`); continue; }
    if (/\.zip$/i.test(f.name)) {
      const z = await readZip(f.bytes); skipped.push(...z.skipped);
      for (const e of z.files) { if (/\.(md|markdown|txt)$/i.test(e.name)) md.push({ path: e.name, text: dec.decode(e.data) }); else if (/\.enex$/i.test(e.name)) { const p = parseEnex(dec.decode(e.data), []); notes.push(...p.notes); lost += p.attachmentsLost; skipped.push(...p.skipped); } else if (!/\/$/.test(e.name)) lost++; }
    } else if (/\.enex$/i.test(f.name)) { const p = parseEnex(dec.decode(f.bytes), []); notes.push(...p.notes); lost += p.attachmentsLost; skipped.push(...p.skipped); }
    else if (/\.(md|markdown|txt)$/i.test(f.name)) md.push({ path: f.name, text: dec.decode(f.bytes) });
    else skipped.push(`${f.name} (not a Markdown, text, Evernote or zip file)`);
  }
  if (md.length) { const p = planMarkdownFiles(md, source === 'enex' ? 'markdown' : source); notes.push(...p.notes); lost += p.attachmentsLost; skipped.push(...p.skipped); }
  return { notes, skipped, attachmentsLost: lost };
}

/** Turns a plan into notebooks (one per folder, nested) and notes. Returns what to store. */
export function applyPlan(plan: ImportPlan, existing: Notebook[], deviceId: string, into: string | null = null, now = Date.now()): { notes: Note[]; notebooks: Notebook[] } {
  const books: Notebook[] = [...existing]; const added: Notebook[] = []; const made = new Map<string, string | null>([['', into]]);
  const nbFor = (folder: string[]): string | null => {
    if (!folder.length) return into; let parent = into; let key = '';
    for (const seg of folder.slice(0, 3)) {
      key += `/${seg}`; const known = made.get(key); if (known !== undefined) { parent = known; continue; }
      const have = books.find((b) => b.state === 'active' && b.parentId === parent && b.name === seg.slice(0, 80));
      if (have) { made.set(key, have.id); parent = have.id; continue; }
      const r = planSaveNotebook(null, seg, books.length % 8, parent, books, now); if (!r.ok) { made.set(key, parent); continue; }
      books.push(r.notebook); added.push(r.notebook); made.set(key, r.notebook.id); parent = r.notebook.id;
    }
    return parent;
  };
  const notes: Note[] = [];
  for (const p of plan.notes) {
    try {
      const { title, doc } = markdownToDoc(p.md, p.title); const n = createNote({ title: title || p.title, doc, deviceId, notebookId: nbFor(p.folder), tags: normalizeTags(p.tags), properties: {} });
      notes.push(p.created || p.updated ? { ...n, createdAt: p.created ?? p.updated ?? n.createdAt, updatedAt: p.updated ?? p.created ?? n.updatedAt } : n);
    } catch { /* one bad note must not stop the rest */ }
  }
  return { notes, notebooks: added };
}

/** Markdown files as plain text: each note with the same front matter the web exports. Locked and trashed notes are left out. */
export function markdownBundle(notes: Note[], notebooks: Notebook[]): { bytes: Uint8Array; count: number; lockedLeftOut: number } {
  const nbs = new Map(notebooks.map((b) => [b.id, b]));
  const pathOf = (id: string | null): string[] => { const out: string[] = []; let cur = id ? nbs.get(id) : undefined; let guard = 0; while (cur && guard++ < 10) { out.unshift(cur.name); cur = cur.parentId ? nbs.get(cur.parentId) : undefined; } return out; };
  const list = notes.filter((n) => n.state !== 'trashed' && !n.lock).map((n) => ({ id: n.id, title: n.title, text: n.text, tags: n.tags, notebookId: n.notebookId, createdAt: n.createdAt, updatedAt: n.updatedAt, md: noteToMarkdown(n, []) }));
  return { bytes: exportMarkdownZip(list, pathOf), count: list.length, lockedLeftOut: notes.filter((n) => n.lock && n.state !== 'trashed').length };
}
export const noteMarkdown = (n: Note) => noteToMarkdown(n, Object.entries(fieldsOf(n)).map(([k, v]) => [k, v as string]));
export const noteHtml = (n: Note, notes: Note[], imageSrc?: (id: string) => string | null) => noteToHtml({ title: displayTitle(n), doc: n.doc }, { titleOf: (id) => notes.find((x) => x.id === id)?.title ?? null, imageSrc });

export { makeBackup, parseBackup, planRestore, ankiExport };

export const stamp = (d = new Date()) => d.toISOString().slice(0, 10);
export { cleanDefs, splitFrontMatter };

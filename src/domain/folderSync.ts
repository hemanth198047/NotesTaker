import { cleanSeg } from './importers';
import { splitFrontMatter } from './markdown';

/** I06: notes kept as plain Markdown files in a folder on this computer. Each file starts with front matter carrying the note's id, so edits made in another editor find their way back. */
export const FOLDER_ID_KEY = 'marginalia-id';
export interface FolderNote { id: string; title: string; text: string; tags: string[]; notebookId: string | null; createdAt: number; updatedAt: number; md: string }
export interface FolderFile { path: string; text: string; lastModified: number }

export const frontMatter = (n: Pick<FolderNote, 'id' | 'tags' | 'createdAt' | 'updatedAt'>) =>
  ['---', `${FOLDER_ID_KEY}: ${n.id}`, ...(n.tags.length ? [`tags: [${n.tags.map((t) => JSON.stringify(t)).join(', ')}]`] : []), `created: ${new Date(n.createdAt).toISOString()}`, `updated: ${new Date(n.updatedAt).toISOString()}`, '---', ''].join('\n');

/** The files for these notes, with unique names and folders named like the notebooks. */
export function folderFiles(notes: FolderNote[], pathOf: (notebookId: string | null) => string[]): { id: string; path: string; text: string }[] {
  const used = new Set<string>(); const out: { id: string; path: string; text: string }[] = [];
  for (const n of [...notes].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))) {
    const dir = pathOf(n.notebookId).map(cleanSeg).join('/'); const base = cleanSeg(n.title || n.text.slice(0, 40) || 'Untitled');
    let path = `${dir ? `${dir}/` : ''}${base}.md`; let i = 2;
    while (used.has(path.toLowerCase())) path = `${dir ? `${dir}/` : ''}${base} ${i++}.md`;
    used.add(path.toLowerCase());
    out.push({ id: n.id, path, text: `${frontMatter(n)}\n${n.md}\n` });
  }
  return out;
}
export const bodyOf = (text: string) => splitFrontMatter(text).rest.trim();
const idOf = (text: string): string | null => { const v = splitFrontMatter(text).pairs.find(([k]) => k === FOLDER_ID_KEY)?.[1]; return typeof v === 'string' && /^[0-9A-Za-z_-]{6,40}$/.test(v) ? v : null; };

export interface PullPlan {
  updates: { id: string; md: string; path: string }[];
  /** Changed in the folder and in the app since the last write: the folder's text comes in as a new note and nothing is overwritten. */
  conflicts: { id: string; md: string; path: string }[];
  adds: { path: string; md: string; folder: string[]; title: string }[];
  unchanged: number; skipped: number;
}
/** What reading the folder should do. `written` is the text each file had when we last wrote it; comparing with that, not with clocks, says which side changed. */
export function planPull(files: FolderFile[], notes: Record<string, { id: string; state: string }>, written: Record<string, { text: string }>, mdOf: (id: string) => string): PullPlan {
  const plan: PullPlan = { updates: [], conflicts: [], adds: [], unchanged: 0, skipped: 0 };
  const newest = new Map<string, FolderFile>();
  const rest: FolderFile[] = [];
  for (const f of files) { const id = idOf(f.text); if (!id) { rest.push(f); continue; } const cur = newest.get(id); if (!cur || f.lastModified > cur.lastModified) newest.set(id, f); }
  for (const [id, f] of newest) {
    const n = notes[id];
    if (!n || n.state === 'trashed') { plan.skipped++; continue; } // deleted here: a stale file does not bring it back
    const body = bodyOf(f.text); const mine = mdOf(id).trim();
    if (body === mine) { plan.unchanged++; continue; }
    const base = written[id] ? bodyOf(written[id].text) : null;
    const folderChanged = base === null || body !== base; const noteChanged = base === null || mine !== base;
    if (!folderChanged) { plan.unchanged++; continue; } // only the note moved on: the next write will bring the file up to date
    if (noteChanged) plan.conflicts.push({ id, md: body, path: f.path }); else plan.updates.push({ id, md: body, path: f.path });
  }
  for (const f of rest) {
    const parts = f.path.split('/').filter(Boolean); const file = parts.pop() ?? '';
    if (!/\.(md|markdown|txt)$/i.test(file) || parts.some((p) => p.startsWith('.'))) { plan.skipped++; continue; }
    plan.adds.push({ path: f.path, md: bodyOf(f.text), folder: parts, title: file.replace(/\.[^.]+$/, '') });
  }
  return plan;
}

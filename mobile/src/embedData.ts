/** What the editor page is told about other notes so queries, links and rollups can work there. Locked notes give only a title; text is capped. */
import type { Note } from '../../src/domain/types';
const TEXT_CAP = 3000; const DOC_CAP = 200_000; // block embeds need the other note's content; very large notes are left out
const EMPTY = { type: 'doc', content: [] };
const docFor = (n: Note) => { try { return JSON.stringify(n.doc).length <= DOC_CAP ? n.doc : EMPTY; } catch { return EMPTY; } };
export function embedNotes(notes: Note[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const n of notes) out[n.id] = n.lock
    ? { id: n.id, title: n.title, state: n.state, tags: [], text: '', notebookId: n.notebookId, properties: {}, createdAt: n.createdAt, updatedAt: n.updatedAt, doc: { type: 'doc', content: [] } }
    : { id: n.id, title: n.title, state: n.state, tags: n.tags, text: n.text.slice(0, TEXT_CAP), notebookId: n.notebookId, properties: n.properties, createdAt: n.createdAt, updatedAt: n.updatedAt, doc: { type: 'doc', content: [] } };
  return out;
}

/** Text found inside attachments (read from pictures, typed into recordings' transcripts, PDF highlights) so searching the library finds notes by it (D05). */
import type { FileMeta } from '../../src/domain/files';
import { searchableText } from '../../src/domain/files';
export function fileTextByNote(metas: Pick<FileMeta, 'noteId' | 'name' | 'text' | 'highlights'>[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of metas) { const t = searchableText(m); if (t) out[m.noteId] = out[m.noteId] ? `${out[m.noteId]}\n${t}` : t; }
  return out;
}

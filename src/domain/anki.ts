import type { Note } from './types';
import { textLines } from './cards';

const CLOZE_RE = /\{\{c\d{1,2}::.+?\}\}/;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const field = (s: string) => esc(s).replace(/[\t\r\n]+/g, ' ');
/** Anki tags have no spaces, and nested tags use "::". */
const ankiTag = (t: string) => t.trim().replace(/\s+/g, '_').replace(/\//g, '::');

export interface AnkiExport { basic: string | null; cloze: string | null; basicCount: number; clozeCount: number }

/**
 * Anki's text import format: tab separated, with header lines that tell Anki the note type and where the tags are.
 * Basic cards go to one file and cloze cards to another, because Anki imports one note type per file.
 * Cloze markers are already in Anki's own syntax, so they are kept as they are.
 */
export function ankiExport(notes: Pick<Note, 'doc' | 'tags' | 'state'>[]): AnkiExport {
  const basic: string[] = []; const cloze: string[] = [];
  for (const n of notes) {
    if (n.state !== 'active') continue;
    const tags = n.tags.map(ankiTag).filter(Boolean).join(' ');
    for (const line of textLines(n.doc)) {
      if (CLOZE_RE.test(line)) { cloze.push(`${field(line)}\t\t${tags}`); continue; }
      const at = line.indexOf('::');
      if (at > 0) {
        const q = line.slice(0, at).trim(); const a = line.slice(at + 2).trim();
        if (q && a && !a.startsWith(':')) basic.push(`${field(q)}\t${field(a)}\t${tags}`);
      }
    }
  }
  const head = (type: string) => `#separator:tab\n#html:true\n#notetype:${type}\n#tags column:3\n`;
  return {
    basic: basic.length ? head('Basic') + basic.join('\n') + '\n' : null,
    cloze: cloze.length ? head('Cloze') + cloze.join('\n') + '\n' : null,
    basicCount: basic.length, clozeCount: cloze.length,
  };
}

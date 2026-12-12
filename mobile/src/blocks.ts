/** Block links on the phone (C08): show a paragraph, heading or list item from another note here, kept up to date. */
import type { Note, PMNode } from '../../src/domain/types';
import { ensureBlockIds, listBlocks } from '../../src/domain/blockIds';
import { cleanEmbedAttrs, type EmbedAttrs } from '../../src/domain/embeds';

/** The blocks of a note that can be shown elsewhere. A note that was never opened in the editor has no block ids yet; this gives it some and says so. */
export function blocksOf(n: Note): { note: Note; blocks: { id: string; type: string; text: string }[]; added: boolean } {
  let blocks = listBlocks(n.doc as never); if (blocks.length) return { note: n, blocks, added: false };
  const doc = ensureBlockIds(n.doc as never) as PMNode; blocks = listBlocks(doc as never);
  return { note: blocks.length ? { ...n, doc } : n, blocks, added: blocks.length > 0 };
}
export function embedFor(n: Note, block: { id: string; text: string }): EmbedAttrs | null {
  return cleanEmbedAttrs({ noteId: n.id, blockId: block.id, title: n.title, text: block.text });
}
export const embedNode = (a: EmbedAttrs): PMNode => ({ type: 'blockEmbed', attrs: { ...a } }) as PMNode;
export const candidates = (notes: Note[], hostId: string, q: string): Note[] => { const k = q.trim().toLowerCase(); return notes.filter((n) => n.id !== hostId && n.state === 'active' && !n.lock && (!k || n.title.toLowerCase().includes(k))).slice(0, 40); };

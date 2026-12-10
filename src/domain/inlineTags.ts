import type { Note, PMNode } from './types';
import { normalizeTag, normalizeTags } from './tags';

// A tag starts after whitespace or punctuation, never in the middle of a word, URL, path or HTML entity.
const TAG_RE = /(?<![\p{L}\p{N}_/&#:.=?%@-])#(\p{L}[\p{L}\p{N}_-]*(?:\/\p{L}[\p{L}\p{N}_-]*)*)/gu;
const SKIP_NODES = new Set(['codeBlock', 'mathBlock', 'mathInline']);
const SKIP_MARKS = new Set(['code', 'link']);

/** Tags typed as #tag in the text, normalised and de-duplicated. Code, links and URLs are ignored. */
export function extractInlineTags(doc: PMNode): string[] {
  const found: string[] = [];
  const walk = (n: PMNode) => {
    if (SKIP_NODES.has(n.type)) return;
    if (n.type === 'text') {
      if (n.marks?.some((m) => SKIP_MARKS.has(m.type))) return;
      for (const m of (n.text ?? '').matchAll(TAG_RE)) {
        const tag = normalizeTag(m[1]);
        if (tag && !/^\d+$/.test(tag)) found.push(tag);
      }
      return;
    }
    (n.content ?? []).forEach(walk);
  };
  walk(doc);
  return normalizeTags(found);
}

/** Tags that came from the text, remembered so they can disappear when the text does. */
export const inlineTagsOf = (n: Pick<Note, 'properties'>): string[] =>
  Array.isArray(n.properties?.inlineTags) ? (n.properties.inlineTags as unknown[]).filter((t): t is string => typeof t === 'string') : [];

/**
 * Brings `tags` in line with the text: tags that were typed inline and are gone are dropped, new ones are added,
 * and tags the person added by hand are left alone.
 */
export function syncInlineTags(note: Pick<Note, 'doc' | 'tags' | 'properties'>): { tags: string[]; properties: Record<string, unknown> } {
  const previous = inlineTagsOf(note);
  const current = extractInlineTags(note.doc);
  const manual = note.tags.filter((t) => !previous.includes(t));
  const tags = normalizeTags([...manual, ...current]);
  return { tags, properties: { ...note.properties, inlineTags: current } };
}

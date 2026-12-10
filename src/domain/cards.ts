import type { PMNode } from './types';
import type { FileMeta, Rect } from './files';

export type PartKind = 'plain' | 'hidden' | 'answer';
export interface Part { text: string; kind: PartKind }
export interface Card { id: string; noteId: string; kind: 'basic' | 'cloze' | 'occlusion'; front: Part[]; back: Part[]; /** For picture cards: the picture and which rectangle is hidden on the front. */ image?: { fileId: string; rects: Rect[]; target: number } }

const CLOZE_RE = /\{\{c(\d{1,2})::(.+?)(?:::(.+?))?\}\}/g;

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/** Every line of text in reading order (one per paragraph, heading or list item), skipping code. */
export function textLines(doc: PMNode): string[] {
  const out: string[] = [];
  const inline = (n: PMNode, acc: string[]) => {
    if (n.type === 'text') acc.push(n.text ?? '');
    else if (n.type === 'wikiLink') acc.push(String(n.attrs?.title ?? ''));
    else if (n.type === 'mathInline') acc.push(String(n.attrs?.latex ?? ''));
    else if (n.type === 'hardBreak') acc.push('\n');
    else (n.content ?? []).forEach((c) => inline(c, acc));
  };
  const walk = (n: PMNode) => {
    if (n.type === 'codeBlock' || n.type === 'mathBlock') return;
    if (n.type === 'paragraph' || n.type === 'heading' || n.type === 'detailsSummary') {
      const acc: string[] = [];
      inline(n, acc);
      for (const line of acc.join('').split('\n')) if (line.trim()) out.push(line.trim());
      return;
    }
    (n.content ?? []).forEach(walk);
  };
  walk(doc);
  return out;
}

/** Cards written in a note: `Question:: Answer` lines, and `{{c1::hidden}}` cloze deletions (Anki compatible). */
export function extractCards(noteId: string, doc: PMNode): Card[] {
  const cards: Card[] = [];
  const seen = new Set<string>();
  const push = (c: Card) => { if (!seen.has(c.id)) { seen.add(c.id); cards.push(c); } };
  for (const line of textLines(doc)) {
    const nums = [...new Set([...line.matchAll(CLOZE_RE)].map((m) => Number(m[1])))].sort((a, b) => a - b);
    if (nums.length) {
      for (const n of nums) {
        const front: Part[] = []; const back: Part[] = [];
        let last = 0;
        for (const m of line.matchAll(CLOZE_RE)) {
          const idx = m.index ?? 0;
          const before = line.slice(last, idx);
          if (before) { front.push({ text: before, kind: 'plain' }); back.push({ text: before, kind: 'plain' }); }
          if (Number(m[1]) === n) { front.push({ text: m[3] ? `[${m[3]}]` : '[…]', kind: 'hidden' }); back.push({ text: m[2], kind: 'answer' }); }
          else { front.push({ text: m[2], kind: 'plain' }); back.push({ text: m[2], kind: 'plain' }); }
          last = idx + m[0].length;
        }
        const rest = line.slice(last);
        if (rest) { front.push({ text: rest, kind: 'plain' }); back.push({ text: rest, kind: 'plain' }); }
        push({ id: `${noteId}:${fnv(line)}:c${n}`, noteId, kind: 'cloze', front, back });
      }
      continue;
    }
    const at = line.indexOf('::');
    if (at > 0) {
      const q = line.slice(0, at).trim(); const a = line.slice(at + 2).trim();
      if (q && a && !a.startsWith(':')) push({ id: `${noteId}:${fnv(line)}:b`, noteId, kind: 'basic', front: [{ text: q, kind: 'plain' }], back: [{ text: a, kind: 'answer' }] });
    }
  }
  return cards;
}

/** Highest cloze number used in a piece of text, so the next one is max + 1. */
export function nextClozeNumber(text: string): number {
  let max = 0;
  for (const m of text.matchAll(CLOZE_RE)) max = Math.max(max, Number(m[1]));
  return max + 1;
}

/** Ids of pictures in a note, in reading order, without repeats. */
export function imageIds(doc: PMNode): string[] {
  const out: string[] = [];
  const walk = (n: PMNode) => { if (n.type === 'image' && typeof n.attrs?.fileId === 'string' && !out.includes(n.attrs.fileId)) out.push(n.attrs.fileId); (n.content ?? []).forEach(walk); };
  walk(doc);
  return out;
}

/** Picture cards: every covered rectangle on a picture in the note is one card ("hide one, guess one"). */
export function occlusionCards(noteId: string, ids: string[], files: Record<string, Pick<FileMeta, 'occlusions' | 'name'>>): Card[] {
  const out: Card[] = [];
  for (const fid of ids) {
    const occ = files[fid]?.occlusions ?? [];
    occ.forEach((o, i) => out.push({
      id: `${noteId}:occ:${fid}:${o.id}`, noteId, kind: 'occlusion',
      front: [{ text: 'What is hidden under the box?', kind: 'plain' }], back: [{ text: 'Revealed on the picture', kind: 'answer' }],
      image: { fileId: fid, rects: occ.map((x) => x.rect), target: i },
    }));
  }
  return out;
}

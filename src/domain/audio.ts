import type { AudioMark, Segment } from './files';
import type { PMNode } from './types';

/** 83.4 -> "1:23", 3725 -> "1:02:05". */
export function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

/** The first format this browser can record, best first. Safari records MP4/AAC; Chrome and Firefox record WebM/Opus. */
export function pickRecorderMime(isSupported: (mime: string) => boolean): string | null {
  const order = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return order.find((m) => { try { return isSupported(m); } catch { return false; } }) ?? null;
}

export const MAX_RECORDING_SECONDS = 3 * 3600;

/** Plain text of a top-level block, as the reader sees it. */
export function blockText(n: PMNode): string {
  if (n.type === 'text') return n.text ?? '';
  return (n.content ?? []).map(blockText).join(n.type === 'paragraph' || n.type === 'heading' ? '' : ' ');
}

const QUOTE_LEN = 40;
/** The words a block starts with: enough to find the block again later. */
export const quoteOf = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, QUOTE_LEN);

/**
 * While recording, remembers the moment each top-level block was first typed in. `marks` maps block index to time.
 * Returns true when a new mark was added.
 */
export function noteBlockTyped(marks: Map<number, number>, blockIndex: number, text: string, seconds: number): boolean {
  if (blockIndex < 0 || !text.trim() || marks.has(blockIndex)) return false;
  marks.set(blockIndex, Math.round(seconds * 10) / 10);
  return true;
}

/** After recording: turns block indexes into quotes from the finished text. Blocks that ended up empty are dropped. */
export function finishMarks(marks: Map<number, number>, blocks: PMNode[]): AudioMark[] {
  const out: AudioMark[] = [];
  for (const [idx, t] of [...marks.entries()].sort((a, b) => a[1] - b[1])) {
    const q = quoteOf(blockText(blocks[idx] ?? { type: 'paragraph' }));
    if (q) out.push({ t, quote: q });
  }
  return out;
}

/** Which blocks (by index) start with a marked quote. Each mark is used once, earliest block first. */
export function matchMarks(blockTexts: string[], marks: AudioMark[]): { block: number; mark: AudioMark }[] {
  const used = new Set<number>(); const out: { block: number; mark: AudioMark }[] = [];
  blockTexts.forEach((raw, i) => {
    const text = raw.replace(/\s+/g, ' ').trim();
    if (!text) return;
    const k = marks.findIndex((m, j) => !used.has(j) && text.startsWith(m.quote));
    if (k >= 0) { used.add(k); out.push({ block: i, mark: marks[k] }); }
  });
  return out;
}

/** Adds heard speech to the transcript. `t` is seconds into the recording. */
export function addSegment(list: Segment[], t: number, text: string): Segment[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean ? [...list, { t: Math.max(0, Math.round(t * 10) / 10), text: clean }] : list;
}

export const transcriptText = (segs: Segment[]): string => segs.map((s) => s.text).join('\n');

/** The segment being spoken at time `t`: the last one that began at or before it. */
export function segmentAt(segs: Segment[], t: number): number {
  let at = -1;
  segs.forEach((s, i) => { if (s.t <= t) at = i; });
  return at;
}

/** Capitalises and punctuates a dictated phrase lightly. Never changes the words. */
export function tidyDictation(text: string, atSentenceStart: boolean): string {
  let s = text.replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (atSentenceStart) s = s[0].toUpperCase() + s.slice(1);
  return s;
}

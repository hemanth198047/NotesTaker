/** Media rules as plain functions: file records, the note blocks that show them, strokes, recording marks, occlusion boxes. */
import type { PMNode } from '../../src/domain/types';
import { cleanMeta, kindOf, safeName, checkFile, fitSize, cleanRect, type FileMeta, type Rect, type Stroke, type InkPoint, type Occlusion, MAX_STROKES, INK_COLORS } from '../../src/domain/files';
import { noteBlockTyped, finishMarks } from '../../src/domain/audio';
import { snapShape } from '../../src/domain/shapes';
import { newId } from '../../src/domain/ids';
import type { AudioMark } from '../../src/domain/files';

export interface Picked { name: string; mime: string; size: number; w?: number; h?: number; duration?: number; text?: string }
/** The record for a newly added file, or the reason it is refused. */
export function newFileMeta(noteId: string, p: Picked, now = Date.now()): { ok: true; meta: FileMeta } | { ok: false; reason: string } {
  const problem = checkFile({ name: p.name, type: p.mime, size: p.size }); if (problem) return { ok: false, reason: problem };
  const kind = kindOf(p.mime, p.name); const mime = p.mime || (kind === 'pdf' ? 'application/pdf' : 'application/octet-stream');
  const meta = cleanMeta({ id: newId(now), noteId, name: safeName(p.name || (kind === 'image' ? 'picture.jpg' : 'file')), mime, size: p.size, kind, createdAt: now, ...(p.w && p.h ? { w: p.w, h: p.h } : {}), ...(p.duration ? { duration: p.duration } : {}), ...(p.text ? { text: p.text } : {}) });
  return meta ? { ok: true, meta } : { ok: false, reason: `${p.name || 'That file'} could not be added.` };
}
/** The block that shows a file in a note. */
export const nodeFor = (m: Pick<FileMeta, 'id' | 'kind' | 'name' | 'size'>): PMNode => (m.kind === 'image' ? { type: 'image', attrs: { fileId: m.id, alt: '' } } : { type: 'attachment', attrs: { fileId: m.id, name: m.name, size: m.size } });
export const appendNode = (doc: PMNode, node: PMNode): PMNode => ({ ...doc, content: [...(doc.content ?? []), node] });
export function fileIdsIn(doc: PMNode): string[] { const out = new Set<string>(); const walk = (n: PMNode) => { if (typeof n.attrs?.fileId === 'string' && n.attrs.fileId) out.add(n.attrs.fileId as string); (n.content ?? []).forEach(walk); }; walk(doc); return [...out]; }
/** Target pixel size for a picture before it is stored (long side at most 2048). */
export const targetWidth = (w: number, h: number) => fitSize(w, h).w;

/* ---------------------------------------------------------- handwriting */
export const BLANK_SHEET = { w: 1000, h: 1414 };
export function newStroke(color = INK_COLORS[0], width = 0.006): Stroke { return { color, width, points: [] }; }
export function addPoint(s: Stroke, x: number, y: number, w: number, h: number, pressure?: number): Stroke {
  const px = Math.min(1, Math.max(0, x / w)); const py = Math.min(1, Math.max(0, y / h)); const p: InkPoint = pressure && pressure > 0 ? [px, py, Math.min(1, pressure)] : [px, py];
  return { ...s, points: s.points.length >= 6000 ? s.points : [...s.points, p] };
}
export function commitStroke(list: Stroke[], s: Stroke): Stroke[] { return s.points.length ? [...list, s].slice(-MAX_STROKES) : list; }
export const undoStroke = (list: Stroke[]): Stroke[] => list.slice(0, -1);
/** Replaces the last rough stroke by the clean line, box, oval or triangle it was meant to be (when it looks like one). */
export function cleanLast(list: Stroke[], aspect: number): Stroke[] | null {
  const last = list[list.length - 1]; if (!last) return null; const sn = snapShape(last.points, aspect); return sn ? [...list.slice(0, -1), { ...last, points: sn.points }] : null;
}
export const svgPath = (s: Stroke, W: number, H: number): string => s.points.map((p, i) => `${i ? 'L' : 'M'}${(p[0] * W).toFixed(1)} ${(p[1] * H).toFixed(1)}`).join(' ');

/* ----------------------------------------------- recording synced to typing */
/** While recording: note which top-level block was typed at which second, from the document as it changes. */
export function trackMarks(marks: Map<number, number>, doc: PMNode, prev: PMNode | null, seconds: number): boolean {
  const now = doc.content ?? []; const old = prev?.content ?? []; let added = false;
  for (let i = 0; i < now.length; i++) { if (JSON.stringify(now[i]) !== JSON.stringify(old[i])) { const text = JSON.stringify(now[i]).includes('"text"') ? now[i] : null; if (text && noteBlockTyped(marks, i, plain(now[i]), seconds)) added = true; } }
  return added;
}
const plain = (n: PMNode): string => (n.type === 'text' ? n.text ?? '' : (n.content ?? []).map(plain).join(' '));
export const marksFor = (marks: Map<number, number>, doc: PMNode): AudioMark[] => finishMarks(marks, doc.content ?? []);

/* ----------------------------------------------------- picture-card boxes */
export function rectFromDrag(x0: number, y0: number, x1: number, y1: number, W: number, H: number): Rect | null {
  const r = cleanRect({ x: Math.min(x0, x1) / W, y: Math.min(y0, y1) / H, w: Math.abs(x1 - x0) / W, h: Math.abs(y1 - y0) / H }); return r.w < 0.02 || r.h < 0.02 ? null : r;
}
export const addOcclusion = (list: Occlusion[], r: Rect): Occlusion[] => [...list, { id: newId(), rect: r }].slice(-200);
export const removeOcclusion = (list: Occlusion[], id: string): Occlusion[] => list.filter((o) => o.id !== id);

/* ------------------------------------------------------------- location */
export const placeLine = (p: { lat: number; lon: number; acc: number | null }) => `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}${p.acc ? ` (within ${Math.round(p.acc)} m)` : ''}`;

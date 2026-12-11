/** Files kept with notes: images, PDFs and other attachments. The bytes live in IndexedDB; this describes them. */

export type FileKind = 'image' | 'pdf' | 'audio' | 'video' | 'file';
export interface Rect { x: number; y: number; w: number; h: number } // all 0..1, relative to the image or page
export interface PdfHighlight { id: string; page: number; rects: Rect[]; color: 'yellow' | 'green' | 'pink' | 'blue'; note: string; quote: string }
/** A point on a stroke: x and y in 0..1, and pen pressure 0..1 when a pen reported it. */
export type InkPoint = [number, number] | [number, number, number];
export interface Stroke { color: string; width: number; points: InkPoint[] } // width is a fraction of the page width
export const MAX_STROKES = 3000;
export const MAX_STROKE_POINTS = 6000;
export interface Occlusion { id: string; rect: Rect }
/** A moment in a recording when a block of the note was started. `quote` is how that block began, used to find it again. */
export interface AudioMark { t: number; quote: string }
/** A stretch of speech heard at time `t` seconds. */
export interface Segment { t: number; text: string }

export interface FileMeta {
  id: string;
  noteId: string;
  name: string;
  mime: string;
  size: number;
  kind: FileKind;
  createdAt: number;
  w?: number;
  h?: number;
  /** Text found inside: a PDF's text layer, or OCR of an image. Searched with the note. */
  text?: string;
  highlights?: PdfHighlight[];
  ink?: Stroke[];
  occlusions?: Occlusion[];
  /** A handwritten page: the picture is drawn from `ink` on a blank sheet, and `ink` is what is edited. */
  sketch?: boolean;
  /** Bumped when a sketch's picture is redrawn, so open views reload it. */
  version?: number;
  /** Audio only: length in seconds, what was typed when, and what was said when (if transcription was on). */
  duration?: number;
  marks?: AudioMark[];
  segments?: Segment[];
}

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_IMAGE_DIM = 2048;
export const MAX_FILE_TEXT = 400_000;
export const IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const HIGHLIGHT_COLORS = ['yellow', 'green', 'pink', 'blue'] as const;
export const INK_COLORS = ['#B42318', '#1D5FA8', '#1F7A4D', '#1F2A44'];

export function kindOf(mime: string, name: string): FileKind {
  if (IMAGE_MIMES.includes(mime)) return 'image';
  if (/^video\/(webm|mp4|ogg|quicktime)$/.test(mime)) return 'video';
  if (/^audio\//.test(mime) || /\.(m4a|mp3|wav|ogg|oga|opus|webm|aac|flac)$/i.test(name) && !mime) return 'audio';
  if (mime === 'application/pdf' || (!mime && /\.pdf$/i.test(name))) return 'pdf';
  return 'file';
}

/** SVG is refused on purpose: it can carry scripts. Everything else is stored as an opaque download. */
export function checkFile(f: { name: string; type: string; size: number }): string | null {
  if (f.size === 0) return `${f.name || 'That file'} is empty.`;
  if (f.size > MAX_FILE_BYTES) return `${f.name || 'That file'} is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`;
  if (f.type === 'image/svg+xml' || /\.svgz?$/i.test(f.name)) return 'SVG images are not accepted because they can contain scripts. Export it as PNG instead.';
  return null;
}

export function safeName(name: string): string {
  const base = name.replace(/[\\/]/g, '_').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 150);
  return base || 'file';
}

/** Scales (w, h) down so the longer side is at most `max`. Never scales up. */
export function fitSize(w: number, h: number, max = MAX_IMAGE_DIM): { w: number; h: number } {
  const longest = Math.max(w, h);
  if (longest <= max) return { w, h };
  const k = max / longest;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

const unit = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
export const cleanRect = (r: Partial<Rect> | null | undefined): Rect => {
  const x = unit(r?.x); const y = unit(r?.y);
  return { x, y, w: Math.min(unit(r?.w), 1 - x), h: Math.min(unit(r?.h), 1 - y) };
};
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const ID_RE = /^[0-9A-Za-z_-]{6,40}$/;
export const isFileId = (v: unknown): v is string => typeof v === 'string' && ID_RE.test(v);

/** Validates stored or imported metadata. Anything unexpected is dropped, never trusted. */
export function cleanMeta(v: unknown): FileMeta | null {
  const m = v as Partial<FileMeta> | null;
  if (!m || !isFileId(m.id) || !isFileId(m.noteId) || typeof m.size !== 'number' || !(m.size > 0) || m.size > MAX_FILE_BYTES) return null;
  const name = safeName(str(m.name, 150));
  const mime = str(m.mime, 100);
  if (mime === 'image/svg+xml') return null;
  const out: FileMeta = { id: m.id, noteId: m.noteId, name, mime, size: m.size, kind: kindOf(mime, name), createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now() };
  if (typeof m.w === 'number' && typeof m.h === 'number' && m.w > 0 && m.h > 0 && m.w < 30000 && m.h < 30000) { out.w = Math.round(m.w); out.h = Math.round(m.h); }
  if (typeof m.text === 'string' && m.text) out.text = m.text.slice(0, MAX_FILE_TEXT);
  if (Array.isArray(m.highlights)) {
    out.highlights = m.highlights.slice(0, 2000).filter((h) => h && typeof h.id === 'string' && Number.isInteger(h.page) && h.page >= 1 && Array.isArray(h.rects)).map((h) => ({
      id: str(h.id, 40), page: h.page, rects: h.rects.slice(0, 200).map(cleanRect), color: (HIGHLIGHT_COLORS as readonly string[]).includes(h.color) ? h.color : 'yellow', note: str(h.note, 2000), quote: str(h.quote, 2000),
    }));
  }
  if (Array.isArray(m.ink)) {
    const r4 = (v: number) => Math.round(v * 10000) / 10000;
    out.ink = m.ink.slice(0, MAX_STROKES).filter((s) => s && Array.isArray(s.points)).map((s) => ({
      color: /^#[0-9a-fA-F]{6}$/.test(String(s.color)) ? String(s.color) : INK_COLORS[0],
      width: typeof s.width === 'number' && Number.isFinite(s.width) ? Math.min(0.05, Math.max(0.001, s.width)) : 0.006,
      points: s.points.slice(0, MAX_STROKE_POINTS).filter((p) => Array.isArray(p) && (p.length === 2 || p.length === 3)).map((p) => (p.length === 3 ? [r4(unit(p[0])), r4(unit(p[1])), r4(unit(p[2]))] : [r4(unit(p[0])), r4(unit(p[1]))]) as InkPoint),
    })).filter((s) => s.points.length > 0);
  }
  if (m.sketch === true) out.sketch = true;
  if (typeof m.version === 'number' && Number.isInteger(m.version) && m.version >= 0 && m.version < 1e9) out.version = m.version;
  if (Array.isArray(m.occlusions)) {
    out.occlusions = m.occlusions.slice(0, 200).filter((o) => o && typeof o.id === 'string').map((o) => ({ id: str(o.id, 40), rect: cleanRect(o.rect) })).filter((o) => o.rect.w > 0.005 && o.rect.h > 0.005);
  }
  if (typeof m.duration === 'number' && Number.isFinite(m.duration) && m.duration > 0 && m.duration < 86400) out.duration = Math.round(m.duration * 10) / 10;
  const t = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 86400 ? Math.round(v * 10) / 10 : null);
  if (Array.isArray(m.marks)) out.marks = m.marks.slice(0, 2000).map((k) => ({ t: t(k?.t), quote: str(k?.quote, 80) })).filter((k): k is { t: number; quote: string } => k.t !== null && k.quote.trim().length > 0);
  if (Array.isArray(m.segments)) out.segments = m.segments.slice(0, 20000).map((k) => ({ t: t(k?.t), text: str(k?.text, 1000) })).filter((k): k is { t: number; text: string } => k.t !== null && k.text.trim().length > 0);
  return out;
}

/** Text of a file that is worth searching, trimmed to a sane size. */
export const searchableText = (m: Pick<FileMeta, 'name' | 'text' | 'highlights'>): string =>
  [m.name, m.text ?? '', ...(m.highlights ?? []).flatMap((h) => [h.quote, h.note])].filter(Boolean).join('\n').slice(0, MAX_FILE_TEXT);

/** Normalises a drag between two points into a rectangle. */
export function rectFromPoints(a: [number, number], b: [number, number]): Rect {
  return cleanRect({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) });
}

import { describe, expect, it } from 'vitest';
import { newFileMeta, nodeFor, appendNode, fileIdsIn, newStroke, addPoint, commitStroke, undoStroke, cleanLast, svgPath, trackMarks, marksFor, rectFromDrag, addOcclusion, removeOcclusion, placeLine } from '../mobile/src/media';
import { PhoneBlob, toBase64, fromBase64, bytesOfBlob } from '../mobile/src/blobs';

const P = (t: string) => ({ type: 'paragraph', content: t ? [{ type: 'text', text: t }] : [] });
describe('phone media rules', () => {
  it('accepts pictures and files, refuses empty, too large and SVG', () => {
    const ok = newFileMeta('note12345', { name: 'a.jpg', mime: 'image/jpeg', size: 1000, w: 800, h: 600 }); expect(ok.ok && ok.meta.kind).toBe('image');
    expect(newFileMeta('note12345', { name: 'x.pdf', mime: 'application/pdf', size: 10 }).ok).toBe(true);
    expect(newFileMeta('note12345', { name: 'e', mime: '', size: 0 }).ok).toBe(false); expect(newFileMeta('note12345', { name: 'i.svg', mime: 'image/svg+xml', size: 5 }).ok).toBe(false); expect(newFileMeta('note12345', { name: 'big', mime: 'video/mp4', size: 60e6 }).ok).toBe(false);
  });
  it('adds the right block for a file and finds files used in a note', () => {
    const img = newFileMeta('note12345', { name: 'a.png', mime: 'image/png', size: 5 }); const pdf = newFileMeta('note12345', { name: 'b.pdf', mime: 'application/pdf', size: 5 });
    if (!img.ok || !pdf.ok) throw new Error('setup'); let doc = appendNode({ type: 'doc', content: [P('hi')] }, nodeFor(img.meta)); doc = appendNode(doc, nodeFor(pdf.meta));
    expect(doc.content!.map((n) => n.type)).toEqual(['paragraph', 'image', 'attachment']); expect(fileIdsIn(doc).sort()).toEqual([img.meta.id, pdf.meta.id].sort());
  });
  it('builds strokes with relative points, undo and shape cleaning', () => {
    let s = newStroke(); for (let i = 0; i <= 20; i++) s = addPoint(s, 100 + i * 10, 200, 1000, 1000, 0.5); let list = commitStroke([], s);
    expect(list).toHaveLength(1); expect(s.points[0]).toEqual([0.1, 0.2, 0.5]); expect(svgPath(s, 100, 100).startsWith('M10.0 20.0 L')).toBe(true);
    const clean = cleanLast(list, 1); expect(clean).not.toBeNull(); expect(clean![0].points.length).toBeLessThanOrEqual(s.points.length); expect(undoStroke(list)).toEqual([]); expect(commitStroke(list, newStroke())).toBe(list);
    expect(addPoint(newStroke(), -50, 5000, 100, 100).points[0]).toEqual([0, 1]);
  });
  it('marks the moment each block was typed during a recording', () => {
    const marks = new Map<number, number>(); const d1 = { type: 'doc', content: [P('Photosynthesis basics')] }; const d2 = { type: 'doc', content: [P('Photosynthesis basics'), P('Light reactions')] };
    expect(trackMarks(marks, d1, null, 3)).toBe(true); expect(trackMarks(marks, d1, d1, 4)).toBe(false); expect(trackMarks(marks, d2, d1, 12.34)).toBe(true);
    expect(marksFor(marks, d2)).toEqual([{ t: 3, quote: 'Photosynthesis basics' }, { t: 12.3, quote: 'Light reactions' }]);
  });
  it('draws picture-card boxes from a drag, ignoring taps, and removes them', () => {
    expect(rectFromDrag(10, 10, 11, 11, 100, 100)).toBeNull(); const r = rectFromDrag(50, 60, 10, 20, 100, 100)!; expect(r).toEqual({ x: 0.1, y: 0.2, w: 0.4, h: 0.4 });
    const list = addOcclusion([], r); expect(list).toHaveLength(1); expect(removeOcclusion(list, list[0].id)).toEqual([]);
  });
  it('formats a place and round-trips file bytes through base64 and the phone blob', async () => {
    expect(placeLine({ lat: 12.97161, lon: 77.59461, acc: 12.4 })).toBe('12.97161, 77.59461 (within 12 m)');
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 255]); expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes)); expect(toBase64(new Uint8Array([77, 97]))).toBe('TWE=');
    const b = new PhoneBlob(bytes, 'image/png'); expect(b.size).toBe(7); expect(b.type).toBe('image/png'); expect(Array.from(await bytesOfBlob(b))).toEqual(Array.from(bytes)); expect(b.slice(1, 3).size).toBe(2);
  });
});
import { buildPdf } from '../mobile/src/pdf';
describe('phone PDF writer', () => {
  it('writes a valid cross-reference table for a two-page scan', () => {
    const pdf = buildPdf([{ bytes: new Uint8Array([255, 216, 255, 217]), w: 100, h: 200 }, { bytes: new Uint8Array([255, 216, 1, 2, 3, 255, 217]), w: 300, h: 150 }]); const txt = new TextDecoder('latin1').decode(pdf);
    expect(txt.startsWith('%PDF-1.4')).toBe(true); expect(txt).toContain('/Count 2'); const xs = Number(/startxref\n(\d+)/.exec(txt)![1]); expect(txt.slice(xs, xs + 4)).toBe('xref');
    const rows = txt.slice(xs).split('\n').filter((l) => /^\d{10} 00000 n/.test(l)); expect(rows).toHaveLength(8);
    rows.forEach((r, i) => expect(txt.slice(Number(r.slice(0, 10))).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });
});

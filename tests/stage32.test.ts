import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { openRepo } from '../src/data/repo';
import { checkFile, cleanMeta, fitSize, formatBytes, kindOf, rectFromPoints, safeName, searchableText, MAX_FILE_BYTES, type FileMeta } from '../src/domain/files';
import { imageIds, occlusionCards, extractCards } from '../src/domain/cards';
import { sanitizeDoc } from '../src/domain/sanitize';
import { docToText, createNote } from '../src/domain/notes';
import { noteToHtml as noteHtml } from '../src/domain/html';
import { noteToMarkdown } from '../src/domain/markdown';
import { SearchIndex } from '../src/domain/search';
import { makeBackup, parseBackup } from '../src/domain/backup';
import type { PMNode } from '../src/domain/types';

const meta = (o: Partial<FileMeta> = {}): FileMeta => ({ id: 'file0001', noteId: 'note0001', name: 'a.png', mime: 'image/png', size: 10, kind: 'image', createdAt: 1, ...o });
const doc = (...content: PMNode[]): PMNode => ({ type: 'doc', content });
const img = (fileId = 'file0001', alt = 'cell'): PMNode => ({ type: 'image', attrs: { fileId, alt } });

describe('file checks', () => {
  it('rejects empty, huge and SVG files', () => {
    expect(checkFile({ name: 'a.png', type: 'image/png', size: 0 })).toMatch(/empty/);
    expect(checkFile({ name: 'a.pdf', type: 'application/pdf', size: MAX_FILE_BYTES + 1 })).toMatch(/larger/);
    expect(checkFile({ name: 'x.svg', type: 'image/svg+xml', size: 5 })).toMatch(/SVG/);
    expect(checkFile({ name: 'x.SVG', type: '', size: 5 })).toMatch(/SVG/);
    expect(checkFile({ name: 'a.png', type: 'image/png', size: 5 })).toBeNull();
  });
  it('classifies kinds', () => {
    expect(kindOf('image/jpeg', 'a.jpg')).toBe('image');
    expect(kindOf('application/pdf', 'a.pdf')).toBe('pdf');
    expect(kindOf('', 'Notes.PDF')).toBe('pdf');
    expect(kindOf('application/zip', 'a.zip')).toBe('file');
  });
  it('cleans names and sizes', () => {
    expect(safeName('../../etc/passwd')).toBe('.._.._etc_passwd');
    expect(safeName('  ')).toBe('file');
    expect(fitSize(4000, 1000, 2000)).toEqual({ w: 2000, h: 500 });
    expect(fitSize(100, 50)).toEqual({ w: 100, h: 50 });
    expect(formatBytes(1536)).toMatch(/1\.5 KB|1\.5KB/);
  });
  it('builds a rectangle from two corners in any order', () => {
    expect(rectFromPoints([0.8, 0.9], [0.2, 0.1])).toEqual({ x: 0.2, y: 0.1, w: 0.6000000000000001, h: 0.8 });
  });
});

describe('metadata validation', () => {
  it('keeps good data and drops bad data', () => {
    const m = cleanMeta({ ...meta(), highlights: [{ id: 'h1', page: 2, rects: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.05 }], color: 'bogus', note: 'n', quote: 'q' }, { id: 'h2', page: 0, rects: [] }], ink: [{ color: 'red', width: 99, points: [[0.1, 0.1], [2, -1], 'x'] }, { color: '#112233', width: 0.01, points: [] }], occlusions: [{ id: 'o1', rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 } }, { id: 'o2', rect: { x: 0, y: 0, w: 0, h: 0 } }] })!;
    expect(m.highlights).toHaveLength(1);
    expect(m.highlights![0].color).toBe('yellow');
    expect(m.ink).toHaveLength(1);
    expect(m.ink![0].width).toBeLessThanOrEqual(0.05);
    expect(m.ink![0].points).toEqual([[0.1, 0.1], [1, 0]]);
    expect(m.occlusions).toHaveLength(1);
  });
  it('refuses bad ids, svg and absurd sizes', () => {
    expect(cleanMeta({ ...meta(), id: '../x' })).toBeNull();
    expect(cleanMeta({ ...meta(), noteId: '' })).toBeNull();
    expect(cleanMeta({ ...meta(), mime: 'image/svg+xml' })).toBeNull();
    expect(cleanMeta({ ...meta(), size: -1 })).toBeNull();
    expect(cleanMeta(null)).toBeNull();
  });
  it('searchable text joins name, text and highlight quotes', () => {
    const t = searchableText({ name: 'bio.pdf', text: 'mitochondria', highlights: [{ id: 'h', page: 1, rects: [], color: 'yellow', note: 'exam', quote: 'ATP synthase' }] });
    expect(t).toContain('bio.pdf'); expect(t).toContain('mitochondria'); expect(t).toContain('ATP synthase'); expect(t).toContain('exam');
  });
});

describe('document nodes', () => {
  it('sanitiser keeps valid image and attachment nodes only', () => {
    const out = sanitizeDoc(doc(img('file0001', 'ok'), img('../bad', 'x'), { type: 'attachment', attrs: { fileId: 'file0002', name: 'n.pdf', size: 5 } }, { type: 'attachment', attrs: { fileId: 'bad id', name: 'n', size: 1 } }));
    const types = (out.content ?? []).map((n) => n.type + ':' + n.attrs?.fileId);
    expect(types).toContain('image:file0001');
    expect(types).toContain('attachment:file0002');
    expect(types.join()).not.toContain('bad');
  });
  it('plain text and exports mention pictures by name or description', () => {
    const d = doc(img('file0001', 'Cell diagram'), { type: 'attachment', attrs: { fileId: 'file0002', name: 'slides.pdf', size: 5 } });
    expect(docToText(d)).toContain('Cell diagram');
    expect(docToText(d)).toContain('slides.pdf');
    const md = noteToMarkdown({ ...createNote({ title: 'T', doc: d, deviceId: 'd' }) });
    expect(md).toContain('[Picture: Cell diagram]');
    expect(md).toContain('[Attached file: slides.pdf]');
  });
  it('html export embeds only data or blob pictures', () => {
    const d = doc(img('file0001', 'Cell'));
    expect(noteHtml({ title: 'T', doc: d } as never, { imageSrc: () => 'data:image/png;base64,AAAA' })).toContain('<img');
    expect(noteHtml({ title: 'T', doc: d } as never, { imageSrc: () => 'https://evil.example/x.png' })).not.toContain('evil.example');
    expect(noteHtml({ title: 'T', doc: d } as never, { imageSrc: () => 'javascript:alert(1)' })).not.toContain('javascript:');
  });
});

describe('picture-hiding flashcards', () => {
  const files = { file0001: { name: 'a', occlusions: [{ id: 'a', rect: { x: 0, y: 0, w: 0.2, h: 0.1 } }, { id: 'b', rect: { x: 0.5, y: 0.5, w: 0.2, h: 0.1 } }] } };
  it('finds pictures in a note', () => { expect(imageIds(doc(img('file0001'), img('file0001'), img('file0009')))).toEqual(['file0001', 'file0009']); });
  it('makes one card per box, hiding one and showing the rest', () => {
    const cards = occlusionCards('note0001', ['file0001', 'file0009'], files);
    expect(cards).toHaveLength(2);
    expect(cards[0].id).not.toBe(cards[1].id);
    expect(cards[1].image).toMatchObject({ fileId: 'file0001', target: 1 });
    expect(cards[1].image!.rects).toHaveLength(2);
  });
  it('ids are stable when other boxes change', () => {
    const a = occlusionCards('n', ['file0001'], files);
    const b = occlusionCards('n', ['file0001'], { file0001: { name: 'a', occlusions: [files.file0001.occlusions[1]] } });
    expect(b[0].id).toBe(a[1].id);
  });
  it('writes no occlusion cards for ordinary notes', () => { expect(extractCards('n', doc({ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] })).length).toBe(0); });
});

describe('search inside attachments', () => {
  it('finds a note by text only present in a file, and forgets it when removed', () => {
    const n = createNote({ title: 'Lecture', doc: doc({ type: 'paragraph', content: [{ type: 'text', text: 'nothing here' }] }), deviceId: 'd' });
    const idx = new SearchIndex();
    idx.rebuild([n], {});
    expect(idx.search('photosynthesis').length).toBe(0);
    idx.setFileText(n.id, 'photosynthesis happens in chloroplasts');
    expect(idx.search('photosynthesis').map((h) => h.id)).toContain(n.id);
    idx.setFileText(n.id, '');
    expect(idx.search('photosynthesis').length).toBe(0);
  });
});

describe('files store', () => {
  it('stores bytes with metadata, lists metadata without bytes, deletes by note', async () => {
    const repo = await openRepo('files-test');
    await repo.putFile({ ...meta(), blob: new Blob(['hello']) });
    await repo.putFile({ ...meta({ id: 'file0002', noteId: 'note0002' }), blob: new Blob(['x']) });
    const metas = await repo.allFileMetas();
    expect(metas).toHaveLength(2);
    expect((metas[0] as unknown as { blob?: Blob }).blob).toBeUndefined();
    const got = await repo.getFile('file0001');
    expect(got?.blob.size).toBe(5);
    await repo.deleteFilesForNotes(['note0001']);
    expect((await repo.allFileMetas()).map((m) => m.id)).toEqual(['file0002']);
    await repo.deleteFiles(['file0002']);
    expect(await repo.allFileMetas()).toHaveLength(0);
  });
});

describe('backup with files', () => {
  it('round-trips and rejects bad file records', () => {
    const n = createNote({ title: 'T', doc: doc(img()), deviceId: 'd' });
    const b = makeBackup([n], [], 1, [], [], { files: [{ ...meta({ noteId: n.id }), data: btoa('hello world') }] });
    const back = parseBackup(JSON.stringify(b));
    expect(back.files).toHaveLength(1);
    expect(atob(back.files![0].data)).toBe('hello world');
    const bad = JSON.parse(JSON.stringify(b));
    bad.files.push({ ...meta({ id: 'file0003', mime: 'image/svg+xml' }), data: 'AAAA' }, { ...meta({ id: 'file0004' }), data: '<script>' }, { ...meta({ id: '../x' }), data: 'AAAA' });
    expect(parseBackup(JSON.stringify(bad)).files).toHaveLength(1);
  });
  it('old backups without files still load', () => {
    const b = makeBackup([], [], 1);
    delete (b as { files?: unknown }).files;
    expect(parseBackup(JSON.stringify(b)).files).toEqual([]);
  });
});

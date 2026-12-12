import { describe, expect, it } from 'vitest';
import { noteForShare, titleFor, linkIn } from '../mobile/src/shareIn';
const f = (name: string) => ({ path: `/x/${name}`, fileName: name, mimeType: 'image/jpeg', size: 10, width: 1, height: 1, duration: null });
describe('share into the app', () => {
  it('finds links and picks sensible titles', () => {
    expect(linkIn('Read this (https://example.com/a?b=1).')).toBe('https://example.com/a?b=1'); expect(linkIn('no link')).toBeNull();
    expect(titleFor({ title: ' Page title ', text: '', webUrl: null, files: [] })).toBe('Page title'); expect(titleFor({ text: 'https://x.org/a\nA line', webUrl: null, files: [] })).toBe('A line');
    expect(titleFor({ text: '', webUrl: 'https://www.example.com/p', files: [] })).toBe('example.com'); expect(titleFor({ text: '', webUrl: null, files: [f('trip.jpg')] })).toBe('trip');
  });
  it('turns a shared link into a note with a real link and a shared tag', () => {
    const r = noteForShare({ type: 'weburl', webUrl: 'https://example.com/a', title: 'An article', text: 'https://example.com/a', files: [] }, 'd')!;
    expect(r.note.title).toBe('An article'); expect(r.note.tags).toEqual(['shared']); expect(JSON.stringify(r.note.doc)).toContain('"href":"https://example.com/a"'); expect(r.note.doc.content).toHaveLength(1);
  });
  it('keeps shared text line by line, and passes files back for attaching', () => {
    const r = noteForShare({ type: 'text', text: 'First\n\nSecond', files: [f('a.jpg')] }, 'd')!; expect(r.note.doc.content).toHaveLength(2); expect(r.files).toHaveLength(1); expect(r.note.title).toBe('First');
  });
  it('ignores an empty share', () => { expect(noteForShare({ type: null, text: '  ', files: [] }, 'd')).toBeNull(); });
});

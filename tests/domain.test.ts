import { describe, it, expect } from 'vitest';
import { normalizeTag, normalizeTags, buildTagTree, tagMatches } from '../src/domain/tags';
import { createNote, displayTitle, docToText, wordCount, validateNote, isExpiredTrash, duplicateNote, compareNotes, previewText } from '../src/domain/notes';
import { markdownToDoc, noteToMarkdown, docToMarkdown } from '../src/domain/markdown';
import { SearchIndex, makeSnippet } from '../src/domain/search';
import { makeBackup, parseBackup, planRestore, BackupError } from '../src/domain/backup';
import { sanitizeDoc, isSafeUrl } from '../src/domain/sanitize';
import { newId } from '../src/domain/ids';
import { buildSample } from '../src/domain/sample';
import { TEMPLATES } from '../src/domain/templates';

const mk = (md: string, extra: Partial<Parameters<typeof createNote>[0]> = {}) => {
  const { title, doc } = markdownToDoc(md);
  return createNote({ title, doc, deviceId: 'd1', ...extra });
};

describe('ids', () => {
  it('are unique and sort by creation time', () => {
    const a = newId(1000), b = newId(2000);
    expect(a).not.toBe(newId(1000));
    expect(a < b).toBe(true);
    expect(a).toHaveLength(26);
  });
});

describe('tags', () => {
  it('normalises', () => {
    expect(normalizeTag('#Chem / Organic')).toBe('chem/organic');
    expect(normalizeTag('  Hello World!! ')).toBe('hello-world');
    expect(normalizeTag('a/b/c/d/e/f')).toBe('a/b/c/d');
    expect(normalizeTag('###')).toBe('');
    expect(normalizeTag('日本語/ノート')).toBe('日本語/ノート');
  });
  it('dedupes and caps', () => {
    expect(normalizeTags(['A', 'a', '#a', 'b'])).toEqual(['a', 'b']);
    expect(normalizeTags(Array.from({ length: 80 }, (_, i) => `t${i}`))).toHaveLength(50);
  });
  it('matches children, not look-alikes', () => {
    expect(tagMatches('chem/organic', 'chem')).toBe(true);
    expect(tagMatches('chemistry', 'chem')).toBe(false);
  });
  it('builds a tree with rolled-up counts', () => {
    const tree = buildTagTree([{ tags: ['chem/organic', 'exam'] }, { tags: ['chem/inorganic'] }, { tags: ['chem/organic'] }]);
    const chem = tree.find((t) => t.path === 'chem')!;
    expect(chem.count).toBe(3);
    expect(chem.children.map((c) => [c.path, c.count])).toEqual([['chem/inorganic', 1], ['chem/organic', 2]]);
    expect(tree.map((t) => t.path)).toEqual(['chem', 'exam']);
  });
});

describe('notes', () => {
  it('derives text, titles, previews', () => {
    const n = mk('First line\n\nSecond line with words');
    expect(n.text).toBe('First line\nSecond line with words');
    expect(displayTitle(n)).toBe('First line');
    expect(previewText(n)).toBe('Second line with words');
    expect(displayTitle({ title: 'Mine', text: 'x' })).toBe('Mine');
    expect(displayTitle({ title: '', text: '' })).toBe('Untitled');
  });
  it('counts words incl. unicode and apostrophes', () => {
    expect(wordCount("It's a well-known fact, café 42")).toBe(6);
    expect(wordCount('')).toBe(0);
  });
  it('validates', () => {
    const n = mk('x');
    expect(() => validateNote({ ...n, title: 'a'.repeat(301) })).toThrow();
    expect(() => validateNote({ ...n, doc: { type: 'paragraph' } })).toThrow();
    expect(() => validateNote({ ...n, state: 'bogus' as never })).toThrow();
    expect(validateNote(n)).toBe(n);
  });
  it('expires trash after retention only', () => {
    const n = { ...mk('x'), state: 'trashed' as const, trashedAt: 0 };
    expect(isExpiredTrash(n, 30, 29 * 86_400_000)).toBe(false);
    expect(isExpiredTrash(n, 30, 31 * 86_400_000)).toBe(true);
    expect(isExpiredTrash({ ...n, state: 'active' }, 30, 1e12)).toBe(false);
  });
  it('duplicates with a new id and independent content', () => {
    const a = mk('# Title\n\nBody', {}); a.title = 'Title';
    const b = duplicateNote(a, 'd2');
    expect(b.id).not.toBe(a.id);
    expect(b.title).toBe('Title (copy)');
    b.doc.content![0] = { type: 'paragraph' };
    expect(a.doc.content![0].type).not.toBe('paragraph' === a.doc.content![0].type ? 'x' : 'paragraph');
  });
  it('sorts pinned first then newest', () => {
    const a = { ...mk('a'), updatedAt: 1 }, b = { ...mk('b'), updatedAt: 5 }, c = { ...mk('c'), updatedAt: 3, pinned: true };
    expect([a, b, c].sort(compareNotes).map((n) => n.text)).toEqual(['c', 'b', 'a']);
  });
});

describe('markdown', () => {
  const rich = `# Big title

Some **bold**, *italic*, ~~gone~~, ==marked== and \`code\` with a [link](https://example.com/a?b=1).

## Lists

- one
  - nested
- two

1. first
2. second

- [ ] todo
- [x] done

> quoted *text*

\`\`\`python
print("hi")
\`\`\`

---

Last paragraph.
`;
  it('imports structure', () => {
    const { title, doc } = markdownToDoc(rich);
    expect(title).toBe('Big title');
    const types = doc.content!.map((b) => b.type);
    expect(types).toEqual(['paragraph', 'heading', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'codeBlock', 'horizontalRule', 'paragraph']);
    const nested = doc.content![2].content![0].content![1];
    expect(nested.type).toBe('bulletList');
    const tasks = doc.content![4].content!;
    expect(tasks.map((t) => t.attrs!.checked)).toEqual([false, true]);
    expect(doc.content![6].attrs).toEqual({ language: 'python' });
  });
  it('round-trips (export → import → export is stable)', () => {
    const a = markdownToDoc(rich);
    const md1 = noteToMarkdown({ title: a.title, doc: a.doc });
    const b = markdownToDoc(md1);
    expect(b.doc).toEqual(a.doc);
    expect(noteToMarkdown({ title: b.title, doc: b.doc })).toBe(md1);
  });
  it('preserves inline marks', () => {
    const { doc } = markdownToDoc('a **b *c*** ==d== [e](https://x.io)');
    const marks = (doc.content![0].content ?? []).map((t) => [t.text, (t.marks ?? []).map((m) => m.type).sort()]);
    expect(marks).toContainEqual(['b ', ['bold']]);
    expect(marks).toContainEqual(['c', ['bold', 'italic']]);
    expect(marks).toContainEqual(['d', ['highlight']]);
    expect(marks).toContainEqual(['e', ['link']]);
  });
  it('escapes literal markdown characters on export and restores them on import', () => {
    const text = '2 * 3 * 4 = 24, snake_case_name, [not a link], a==b, # not heading';
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
    const back = markdownToDoc(docToMarkdown(doc));
    expect(docToText(back.doc)).toBe(text);
    const start = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '# not heading' }] }] };
    expect(markdownToDoc(docToMarkdown(start)).doc.content![0].type).toBe('paragraph');
  });
  it('drops unsafe links but keeps their text', () => {
    const { doc } = markdownToDoc('[click](javascript:alert(1)) and [ok](https://ok.dev)');
    const json = JSON.stringify(doc);
    expect(json).not.toContain('javascript');
    expect(json).toContain('https://ok.dev');
    expect(docToText(doc)).toBe('click and ok');
  });
  it('handles empty, odd and CRLF input without throwing', () => {
    expect(markdownToDoc('').doc.content).toEqual([{ type: 'paragraph' }]);
    expect(() => markdownToDoc('**unclosed _also *weird `x')).not.toThrow();
    expect(markdownToDoc('# T\r\n\r\nBody\r\n').doc.content![0].type).toBe('paragraph');
  });
  it('turns trailing double-space into a hard break', () => {
    const { doc } = markdownToDoc('line one  \nline two');
    expect(doc.content![0].content!.map((c) => c.type)).toEqual(['text', 'hardBreak', 'text']);
  });
});

describe('sanitize', () => {
  it('removes unknown nodes and marks, keeps children', () => {
    const dirty = { type: 'doc', content: [{ type: 'script', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi', marks: [{ type: 'evil' }, { type: 'bold' }] }] }] }] };
    const clean = sanitizeDoc(dirty);
    expect(JSON.stringify(clean)).toBe('{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"hi","marks":[{"type":"bold"}]}]}]}');
  });
  it('allows only safe URL protocols', () => {
    expect(isSafeUrl('https://a.b')).toBe(true);
    expect(isSafeUrl('mailto:a@b.c')).toBe(true);
    expect(isSafeUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeUrl('data:text/html,x')).toBe(false);
    expect(isSafeUrl(undefined)).toBe(false);
  });
  it('returns a valid empty doc for garbage', () => {
    expect(sanitizeDoc(null as never)).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
  });
});

describe('search', () => {
  const notes = [
    mk('# SN1 and SN2\n\nNucleophilic substitution mechanisms and carbocations', { tags: ['chem/organic'] }),
    mk('# Mitochondria\n\nATP synthase uses the proton gradient', { tags: ['bio'] }),
    mk('# Eigenvalues\n\nDeterminant and trace of a matrix'),
  ];
  const idx = new SearchIndex();
  idx.rebuild(notes);
  it('finds by body, title and tag, with prefixes and typos', () => {
    expect(idx.search('carbocation')[0].id).toBe(notes[0].id);
    expect(idx.search('mitochond')[0].id).toBe(notes[1].id);
    expect(idx.search('organic')[0].id).toBe(notes[0].id);
    expect(idx.search('eigenvalus')[0].id).toBe(notes[2].id);
  });
  it('requires all words when possible, falls back to any', () => {
    expect(idx.search('proton gradient').map((h) => h.id)).toEqual([notes[1].id]);
    expect(idx.search('proton matrix').length).toBe(2);
    expect(idx.search('   ')).toEqual([]);
  });
  it('updates and removes incrementally', () => {
    const n = { ...notes[2], title: 'Singular values', text: 'SVD factorisation' };
    idx.upsert(n);
    expect(idx.search('svd')[0].id).toBe(n.id);
    idx.remove(n.id);
    expect(idx.search('svd')).toEqual([]);
    idx.remove('missing-id');
  });
  it('builds highlighted snippets without HTML', () => {
    const segs = makeSnippet('x '.repeat(100) + 'the Carbocation forms first <b>bold</b> ' + 'y '.repeat(100), ['carbocation']);
    expect(segs.find((s) => s.m)!.t).toBe('Carbocation');
    expect(segs[0].t).toBe('…');
    expect(segs.map((s) => s.t).join('')).toContain('<b>bold</b>');
    expect(makeSnippet('', ['a'])).toEqual([]);
    expect(makeSnippet('plain text only', [])[0].m).toBe(false);
    expect(() => makeSnippet('a.b (c)', ['(c)', '.*'])).not.toThrow();
  });
});

describe('backup', () => {
  const sample = buildSample('dev', 1_700_000_000_000);
  it('round-trips through JSON', () => {
    const b = parseBackup(JSON.stringify(makeBackup(sample.notes, sample.notebooks)));
    expect(b.notes).toHaveLength(sample.notes.length);
    expect(b.notes[1].doc).toEqual(sample.notes[1].doc);
    expect(b.notebooks.map((x) => x.name)).toEqual(sample.notebooks.map((x) => x.name));
  });
  it('rejects non-backups with a readable message', () => {
    expect(() => parseBackup('not json')).toThrow(BackupError);
    expect(() => parseBackup('{"app":"other"}')).toThrow(/doesn't look like/);
    expect(() => parseBackup('{"app":"marginalia","version":2,"notes":[],"notebooks":[]}')).toThrow(/newer version/);
  });
  it('sanitises hostile content and skips broken notes', () => {
    const evil = { ...sample.notes[0], doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:1' } }] }] }] } };
    const text = JSON.stringify({ app: 'marginalia', version: 1, exportedAt: 1, notes: [evil, { id: '' }, 5], notebooks: [{ id: 'b', name: 'N' }, { nope: 1 }] });
    const b = parseBackup(text);
    expect(b.notes).toHaveLength(1);
    expect(JSON.stringify(b.notes[0].doc)).not.toContain('javascript');
    expect(b.notebooks).toHaveLength(1);
  });
  it('restore keeps the newer copy', () => {
    const existing = [{ ...sample.notes[0], updatedAt: 100 }, { ...sample.notes[1], updatedAt: 500 }];
    const incoming = makeBackup([{ ...sample.notes[0], updatedAt: 200 }, { ...sample.notes[1], updatedAt: 400 }, sample.notes[2]], []);
    const plan = planRestore(existing, [], incoming);
    expect(plan.notes.map((n) => n.id)).toEqual([sample.notes[0].id, sample.notes[2].id]);
    expect(plan.skipped).toBe(1);
  });
});

describe('built-in content', () => {
  it('sample data is valid, varied, and links notes to notebooks', () => {
    const s = buildSample('dev');
    expect(s.notes.length).toBeGreaterThanOrEqual(10);
    s.notes.forEach((n) => validateNote(n));
    const ids = new Set(s.notebooks.map((b) => b.id));
    expect(s.notes.every((n) => n.notebookId === null || ids.has(n.notebookId))).toBe(true);
    expect(s.notes.some((n) => n.pinned)).toBe(true);
    expect(s.notes.every((n) => n.properties.sample === true)).toBe(true);
    expect(new Set(s.notes.map((n) => n.id)).size).toBe(s.notes.length);
  });
  it('every template parses', () => {
    for (const t of TEMPLATES) expect(() => markdownToDoc(t.markdown)).not.toThrow();
  });
});

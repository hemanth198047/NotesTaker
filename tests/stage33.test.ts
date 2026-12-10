import { describe, it, expect, vi, afterEach } from 'vitest';
import { formatClock, pickRecorderMime, noteBlockTyped, finishMarks, matchMarks, addSegment, segmentAt, tidyDictation, quoteOf, transcriptText } from '../src/domain/audio';
import { cleanMeta, kindOf, searchableText } from '../src/domain/files';
import { SearchIndex } from '../src/domain/search';
import { createNote } from '../src/domain/notes';
import { makeBackup, parseBackup } from '../src/domain/backup';
import type { PMNode } from '../src/domain/types';

const p = (text: string): PMNode => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });
const base = { id: 'file0001', noteId: 'note0001', name: 'Recording.webm', mime: 'audio/webm;codecs=opus', size: 500, createdAt: 1 };

describe('clock and format', () => {
  it('formats times', () => {
    expect(formatClock(0)).toBe('0:00'); expect(formatClock(83.4)).toBe('1:23'); expect(formatClock(3725)).toBe('1:02:05');
    expect(formatClock(-5)).toBe('0:00'); expect(formatClock(NaN)).toBe('0:00');
  });
  it('picks the first recordable format, and none when there is none', () => {
    expect(pickRecorderMime((m) => m.startsWith('audio/mp4'))).toBe('audio/mp4;codecs=mp4a.40.2');
    expect(pickRecorderMime((m) => m === 'audio/webm;codecs=opus')).toBe('audio/webm;codecs=opus');
    expect(pickRecorderMime(() => false)).toBeNull();
    expect(pickRecorderMime(() => { throw new Error('x'); })).toBeNull();
  });
});

describe('typing marks', () => {
  it('marks a block once, at the time it was first typed in, and ignores empty text', () => {
    const m = new Map<number, number>();
    expect(noteBlockTyped(m, 1, '   ', 3)).toBe(false);
    expect(noteBlockTyped(m, 1, 'Mito', 12.34)).toBe(true);
    expect(noteBlockTyped(m, 1, 'Mitochondria', 30)).toBe(false);
    expect(noteBlockTyped(m, -1, 'x', 1)).toBe(false);
    expect(m.get(1)).toBe(12.3);
  });
  it('turns block numbers into quotes from the finished text and drops emptied blocks', () => {
    const m = new Map([[0, 5], [1, 20], [2, 9]]);
    const out = finishMarks(m, [p('Intro to cells'), p('Mitochondria make ATP'), p('')]);
    expect(out).toEqual([{ t: 5, quote: 'Intro to cells' }, { t: 20, quote: 'Mitochondria make ATP' }]);
  });
  it('finds the blocks again, each mark used once, even if text was added after', () => {
    const marks = [{ t: 5, quote: 'Intro' }, { t: 9, quote: 'Intro' }, { t: 20, quote: 'ATP is' }];
    const hits = matchMarks(['Intro and more', '', 'Intro again', 'ATP is energy', 'Unrelated'], marks);
    expect(hits.map((h) => [h.block, h.mark.t])).toEqual([[0, 5], [2, 9], [3, 20]]);
  });
  it('keeps quotes short', () => { expect(quoteOf('a'.repeat(100))).toHaveLength(40); expect(quoteOf('  a   b ')).toBe('a b'); });
});

describe('transcript helpers', () => {
  it('collects segments, ignores blanks, finds the one being spoken', () => {
    let s = addSegment([], 1.26, ' hello   world ');
    s = addSegment(s, 5, '   '); s = addSegment(s, 8, 'second'); s = addSegment(s, 15, 'third');
    expect(s).toEqual([{ t: 1.3, text: 'hello world' }, { t: 8, text: 'second' }, { t: 15, text: 'third' }]);
    expect(segmentAt(s, 0)).toBe(-1); expect(segmentAt(s, 8)).toBe(1); expect(segmentAt(s, 100)).toBe(2);
    expect(transcriptText(s)).toBe('hello world\nsecond\nthird');
  });
  it('dictation tidy only capitalises, never rewrites', () => {
    expect(tidyDictation(' the cell wall ', true)).toBe('The cell wall');
    expect(tidyDictation('the cell wall', false)).toBe('the cell wall');
    expect(tidyDictation('   ', true)).toBe('');
  });
});

describe('audio file records', () => {
  it('is recognised as audio, even with codec parameters', () => {
    expect(kindOf('audio/webm;codecs=opus', 'a.webm')).toBe('audio'); expect(kindOf('audio/mp4', 'a.m4a')).toBe('audio');
    expect(kindOf('', 'lecture.mp3')).toBe('audio'); expect(kindOf('application/pdf', 'a.pdf')).toBe('pdf');
  });
  it('validates duration, marks and segments', () => {
    const m = cleanMeta({ ...base, kind: 'audio', duration: 61.234, marks: [{ t: 3, quote: 'ok' }, { t: -1, quote: 'neg' }, { t: 4, quote: '  ' }, { t: 'x', quote: 'bad' }], segments: [{ t: 2, text: 'hi' }, { t: 1e9, text: 'far' }, null] })!;
    expect(m.kind).toBe('audio'); expect(m.duration).toBe(61.2);
    expect(m.marks).toEqual([{ t: 3, quote: 'ok' }]); expect(m.segments).toEqual([{ t: 2, text: 'hi' }]);
    expect(cleanMeta({ ...base, duration: Infinity })!.duration).toBeUndefined();
  });
  it('transcript text is searchable', () => {
    const n = createNote({ title: 'Lecture', doc: { type: 'doc', content: [p('x')] }, deviceId: 'd' });
    const idx = new SearchIndex(); idx.rebuild([n], {});
    idx.setFileText(n.id, searchableText({ name: 'Recording', text: 'the Krebs cycle happens in the matrix' }));
    expect(idx.search('krebs').map((h) => h.id)).toContain(n.id);
  });
  it('survives a backup round trip', () => {
    const b = makeBackup([], [], 1, [], [], { files: [{ ...base, kind: 'audio', duration: 5, marks: [{ t: 1, quote: 'q' }], segments: [{ t: 1, text: 'hi' }], data: btoa('abc') }] });
    const f = parseBackup(JSON.stringify(b)).files![0];
    expect(f.kind).toBe('audio'); expect(f.marks).toHaveLength(1); expect(f.segments).toHaveLength(1);
  });
});

/* ---- the recorder, with a stand-in MediaRecorder and a hand-wound clock */
class FakeMR {
  static isTypeSupported = (m: string) => m === 'audio/webm;codecs=opus';
  state: 'inactive' | 'recording' | 'paused' = 'inactive';
  ondataavailable: ((e: { data: Blob }) => void) | null = null; onstop: (() => void) | null = null; onerror: (() => void) | null = null;
  constructor(public stream: unknown, public opts: { mimeType: string }) {}
  start() { this.state = 'recording'; } pause() { this.state = 'paused'; } resume() { this.state = 'recording'; }
  stop() { this.ondataavailable?.({ data: new Blob(['abcdef']) }); this.state = 'inactive'; this.onstop?.(); }
}
const stubBrowser = (opts: { deny?: string } = {}) => {
  const tracks = [{ stop: vi.fn() }];
  vi.stubGlobal('MediaRecorder', FakeMR);
  vi.stubGlobal('window', { isSecureContext: true, setInterval: (f: () => void, n: number) => setInterval(f, n) });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(async () => { if (opts.deny) throw Object.assign(new Error('x'), { name: opts.deny }); return { getTracks: () => tracks }; }) } });
  return tracks;
};
afterEach(() => vi.unstubAllGlobals());

describe('recorder', () => {
  it('counts only recorded time, not paused time, and frees the microphone', async () => {
    const tracks = stubBrowser(); const { Recorder } = await import('../src/media/recorder');
    let t = 0; const r = new Recorder(() => {}, () => t);
    await r.start(); t = 10_000; expect(r.seconds()).toBe(10);
    r.pause(); t = 70_000; expect(r.seconds()).toBe(10); expect(r.state).toBe('paused');
    r.resume(); t = 75_000; expect(r.seconds()).toBe(15);
    const done = await r.stop();
    expect(done.seconds).toBe(15); expect(done.blob.size).toBe(6); expect(done.mime).toBe('audio/webm;codecs=opus'); expect(done.reason).toBe('stopped');
    expect(tracks[0].stop).toHaveBeenCalled(); expect(r.state).toBe('idle');
  });
  it('explains a blocked or missing microphone', async () => {
    const { Recorder } = await import('../src/media/recorder');
    stubBrowser({ deny: 'NotAllowedError' }); await expect(new Recorder(() => {}).start()).rejects.toThrow(/blocked/);
    stubBrowser({ deny: 'NotFoundError' }); await expect(new Recorder(() => {}).start()).rejects.toThrow(/No microphone/);
  });
  it('refuses when the page is not secure', async () => {
    stubBrowser(); vi.stubGlobal('window', { isSecureContext: false });
    const { recordingSupport } = await import('../src/media/recorder');
    const s = recordingSupport(); expect(s.ok).toBe(false); expect(!s.ok && s.why).toMatch(/secure/);
  });
});

describe('speech listener', () => {
  type Rec = { onresult: ((e: unknown) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null; start: () => void; stop: () => void; lang: string };
  const made: Rec[] = [];
  const stubSpeech = () => {
    class FakeSR implements Rec { onresult: Rec['onresult'] = null; onerror: Rec['onerror'] = null; onend: Rec['onend'] = null; lang = ''; continuous = false; interimResults = false; constructor() { made.push(this); } start() {} stop() { this.onend?.(); } abort() {} }
    made.length = 0; vi.stubGlobal('window', { SpeechRecognition: FakeSR }); vi.stubGlobal('navigator', { language: 'en-IN' });
  };
  const result = (finalText: string | null, interim = '') => ({ resultIndex: 0, results: [finalText !== null ? { isFinal: true, 0: { transcript: finalText } } : { isFinal: false, 0: { transcript: interim } }] });
  it('passes on final and interim text, and uses the browser language', async () => {
    stubSpeech(); const { listen } = await import('../src/media/speech'); const got: string[] = []; const interim: string[] = [];
    listen({ onFinal: (t) => got.push(t), onInterim: (t) => interim.push(t), onError: () => {}, onEnd: () => {} });
    made[0].onresult!(result(null, 'hel')); made[0].onresult!(result('hello world'));
    expect(got).toEqual(['hello world']); expect(interim).toContain('hel'); expect(made[0].lang).toBe('en-IN');
  });
  it('restarts after the browser ends a session, but stops when asked', async () => {
    stubSpeech(); const { listen } = await import('../src/media/speech'); let ended = 0;
    const h = listen({ onFinal: () => {}, onInterim: () => {}, onError: () => {}, onEnd: () => { ended++; } });
    made[0].onend!(); expect(made).toHaveLength(2); expect(ended).toBe(0);
    h.stop(); expect(ended).toBe(1); expect(made).toHaveLength(2);
  });
  it('a blocked microphone is reported once and does not restart', async () => {
    stubSpeech(); const { listen } = await import('../src/media/speech'); const errs: string[] = [];
    listen({ onFinal: () => {}, onInterim: () => {}, onError: (m) => errs.push(m), onEnd: () => {} });
    made[0].onerror!({ error: 'not-allowed' }); made[0].onend!();
    expect(errs).toHaveLength(1); expect(errs[0]).toMatch(/blocked/); expect(made).toHaveLength(1);
  });
  it('a pause in speech (no-speech) is not an error', async () => {
    stubSpeech(); const { listen } = await import('../src/media/speech'); const errs: string[] = [];
    listen({ onFinal: () => {}, onInterim: () => {}, onError: (m) => errs.push(m), onEnd: () => {} });
    made[0].onerror!({ error: 'no-speech' }); made[0].onend!();
    expect(errs).toHaveLength(0); expect(made).toHaveLength(2);
  });
  it('says so when the browser has no speech recognition', async () => {
    vi.stubGlobal('window', {}); vi.stubGlobal('navigator', { language: 'en' });
    const { listen, speechSupported } = await import('../src/media/speech'); const errs: string[] = [];
    expect(speechSupported()).toBe(false); listen({ onFinal: () => {}, onInterim: () => {}, onError: (m) => errs.push(m), onEnd: () => {} });
    expect(errs[0]).toMatch(/no speech recognition/);
  });
});

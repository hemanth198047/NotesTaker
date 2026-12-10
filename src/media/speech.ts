/** Browser speech recognition. In Chrome and Edge the audio goes to the browser maker's service, so callers must have the person's consent. */
interface SpeechResultLike { isFinal: boolean; 0: { transcript: string } }
interface SpeechEventLike { resultIndex: number; results: ArrayLike<SpeechResultLike> }
interface RecognitionLike {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: SpeechEventLike) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type Ctor = new () => RecognitionLike;

export const speechCtor = (): Ctor | null => {
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
export const speechSupported = () => speechCtor() !== null;

const MESSAGES: Record<string, string> = {
  'not-allowed': 'Speech recognition was blocked. Allow the microphone in the browser’s site settings.',
  'service-not-allowed': 'The browser’s speech service is not available here.',
  'audio-capture': 'No microphone was found.',
  network: 'Speech recognition needs an internet connection. Nothing is transcribed while offline.',
  'language-not-supported': 'This language is not supported by the browser’s speech service.',
};

export interface SpeechHandlers { onFinal: (text: string) => void; onInterim: (text: string) => void; onError: (message: string) => void; onEnd: () => void }

/** Keeps listening until stopped: browsers end a session after a pause, so it restarts itself. */
export function listen(h: SpeechHandlers, lang = navigator.language || 'en-US'): { stop: () => void } {
  const C = speechCtor();
  if (!C) { h.onError('This browser has no speech recognition.'); h.onEnd(); return { stop() {} }; }
  let wanted = true; let fatal = false; let r: RecognitionLike;
  const make = () => {
    r = new C(); r.lang = lang; r.continuous = true; r.interimResults = true;
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]; const text = res[0].transcript;
        if (res.isFinal) h.onFinal(text); else interim += text;
      }
      h.onInterim(interim);
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      fatal = true; wanted = false; h.onError(MESSAGES[e.error] ?? `Speech recognition stopped (${e.error}).`);
    };
    r.onend = () => {
      h.onInterim('');
      if (wanted && !fatal) { try { make(); r.start(); } catch { wanted = false; h.onEnd(); } } else h.onEnd();
    };
  };
  make();
  try { r!.start(); } catch { h.onError('Speech recognition could not start.'); h.onEnd(); }
  return { stop: () => { wanted = false; try { r.stop(); } catch { /* not running */ } } };
}

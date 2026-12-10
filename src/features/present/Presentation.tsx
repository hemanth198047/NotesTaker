import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../state/store';
import { fileUrl, fileUrlNow, stopPresenting } from '../../state/actions';
import { splitSlides } from '../../domain/slides';
import { slideHtml } from '../../domain/html';
import { imageIds } from '../../domain/cards';
import { displayTitle } from '../../domain/notes';
import { Icon } from '../../ui/Icon';

/** Full-screen slides made from a note. Headings and dividers start new slides. */
export function Presentation({ noteId }: { noteId: string }) {
  const note = useStore((s) => s.notes[noteId]);
  const notes = useStore((s) => s.notes);
  const slides = useMemo(() => (note ? splitSlides(note.doc, note.title.trim() || displayTitle(note)) : []), [note]);
  const [i, setI] = useState(0);
  const [fs, setFs] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const last = Math.max(0, slides.length - 1);
  const idx = Math.min(i, last);

  useEffect(() => {
    root.current?.focus();
    // Fullscreen is a bonus: iPhone Safari refuses it, so the overlay already fills the screen without it.
    const el = root.current;
    if (el?.requestFullscreen) void el.requestFullscreen().catch(() => { /* not allowed here: stay in the overlay */ });
    const onFs = () => setFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => { document.removeEventListener('fullscreenchange', onFs); if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); };
  }, []);

  const [, setPics] = useState(0);
  useEffect(() => {
    // Pictures load from local storage; ask for the ones this and the next slide need, then redraw.
    const ids = [...new Set([...imageIds({ type: 'doc', content: slides[idx]?.nodes ?? [] } as never), ...imageIds({ type: 'doc', content: slides[idx + 1]?.nodes ?? [] } as never)])];
    void Promise.all(ids.map((f) => fileUrl(f))).then(() => setPics((n) => n + 1));
  }, [slides, idx]);

  const go = (n: number) => setI(Math.max(0, Math.min(last, n)));
  const onKey = (e: React.KeyboardEvent) => {
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); go(idx + 1); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); go(idx - 1); }
    else if (e.key === 'Home') { e.preventDefault(); go(0); }
    else if (e.key === 'End') { e.preventDefault(); go(last); }
    else if (e.key === 'Escape') { e.preventDefault(); stopPresenting(); }
    else if (e.key.toLowerCase() === 'f') { e.preventDefault(); if (document.fullscreenElement) void document.exitFullscreen(); else void root.current?.requestFullscreen?.().catch(() => undefined); }
  };

  if (!note || !slides.length) return null;
  const html = slideHtml(slides[idx].nodes, { titleOf: (id) => notes[id]?.title.trim() || null, imageSrc: (f) => fileUrlNow(f) });
  return (
    <div ref={root} className="present" role="dialog" aria-modal="true" aria-label={`Slides: ${displayTitle(note)}`} tabIndex={-1} onKeyDown={onKey}>
      <div className="present-bar">
        <span className="present-title">{displayTitle(note)}</span>
        <span className="present-count" aria-live="polite">Slide {idx + 1} of {slides.length}</span>
        <button type="button" className="icon-btn" onClick={() => stopPresenting()} aria-label="Exit slides (Escape)"><Icon name="x" /></button>
      </div>
      <div className="present-stage" aria-roledescription="slide" aria-label={`Slide ${idx + 1} of ${slides.length}`}>
        {slides[idx].nodes.length === 0 && slides[idx].title && <h1 className="present-cover">{slides[idx].title}</h1>}
        {/* The slide HTML comes from the same escaping exporter as HTML download: text is escaped and links are checked. */}
        <div className="present-body" dangerouslySetInnerHTML={{ __html: html }} />
      </div>
      <div className="present-nav">
        <button type="button" className="btn btn-secondary" disabled={idx === 0} onClick={() => go(idx - 1)}><Icon name="back" size={18} /> Previous</button>
        <progress className="present-progress" max={slides.length} value={idx + 1} aria-label="Progress through the slides" />
        <button type="button" className="btn btn-primary" disabled={idx === last} onClick={() => go(idx + 1)}>Next <Icon name="chevR" size={18} /></button>
        <button type="button" className="btn btn-quiet" onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void root.current?.requestFullscreen?.().catch(() => undefined))} aria-pressed={fs} hidden={!document.fullscreenEnabled}>{fs ? 'Leave full screen' : 'Full screen'}</button>
      </div>
    </div>
  );
}

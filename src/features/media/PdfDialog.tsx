import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import 'pdfjs-dist/web/pdf_viewer.css';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, downloadFile, fileBlob, toast, updateFile, removeFile } from '../../state/actions';
import { HIGHLIGHT_COLORS, cleanRect, type PdfHighlight, type Rect } from '../../domain/files';
import { openPdf, pdfjs } from '../../media/pdf';

const uid = () => Math.random().toString(36).slice(2, 10);

/** Reads a PDF page by page and lets the reader highlight passages. The PDF file itself is never changed; highlights are kept beside it. */
export function PdfDialog({ fileId }: { fileId: string }) {
  const meta = useStore((s) => s.files[fileId]);
  if (!meta) return <Dialog title="PDF" onClose={closeDialog}><p>This PDF is no longer stored on this device.</p></Dialog>;
  return <Dialog title={meta.name} size="lg" className="pdf-dialog" onClose={closeDialog}><PdfReader fileId={fileId} /></Dialog>;
}

/** The page viewer on its own, so lecture mode can show it beside the notes. */
export function PdfReader({ fileId, embedded = false }: { fileId: string; embedded?: boolean }) {
  const meta = useStore((s) => s.files[fileId]);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1.2);
  const [color, setColor] = useState<(typeof HIGHLIGHT_COLORS)[number]>('yellow');
  const [note, setNote] = useState('');
  const [hasSel, setHasSel] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLHeadingElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fitted = useRef(false);
  const sel = useRef<{ rects: Rect[]; quote: string } | null>(null);

  useEffect(() => {
    let close = () => {}; let live = true;
    (async () => {
      const blob = await fileBlob(fileId);
      if (!blob) { setError('This PDF is no longer stored on this device.'); return; }
      try {
        const o = await openPdf(blob);
        close = o.close;
        if (live) setDoc(o.doc); else o.close();
      } catch (e) { if (live) setError(`This PDF could not be opened: ${e instanceof Error ? e.message : 'unknown error'}.`); }
    })();
    return () => { live = false; close(); };
  }, [fileId]);

  useEffect(() => {
    if (!doc) return;
    let task: RenderTask | null = null; let live = true;
    (async () => {
      const m = await pdfjs();
      const p = await doc.getPage(page);
      if (!live) return;
      if (!fitted.current) {
        // First page: fit the width of the window so a phone does not open on a zoomed-in corner.
        fitted.current = true;
        const avail = (scrollRef.current?.clientWidth ?? 0) - 24;
        const z = avail > 0 ? Math.max(0.6, Math.min(1.4, Math.floor((avail / p.getViewport({ scale: 1 }).width) * 10) / 10)) : zoom;
        if (z !== zoom) { setZoom(z); return; }
      }
      const viewport = p.getViewport({ scale: zoom });
      const dpr = window.devicePixelRatio || 1;
      const canvas = canvasRef.current!; const wrap = pageRef.current!; const text = textRef.current!;
      canvas.width = Math.floor(viewport.width * dpr); canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${viewport.width}px`; canvas.style.height = `${viewport.height}px`;
      wrap.style.width = `${viewport.width}px`; wrap.style.height = `${viewport.height}px`;
      task = p.render({ canvas, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      text.replaceChildren();
      m.setLayerDimensions(text, viewport);
      const layer = new m.TextLayer({ textContentSource: p.streamTextContent(), container: text, viewport });
      try { await Promise.all([task.promise, layer.render()]); } catch { /* a newer render replaced this one */ }
    })();
    return () => { live = false; task?.cancel(); };
  }, [doc, page, zoom]);

  // Remember the current text selection so the colour buttons still work after taking focus.
  useEffect(() => {
    const h = () => {
      const s = window.getSelection(); const wrap = pageRef.current;
      if (!s || s.isCollapsed || !s.rangeCount || !wrap || !wrap.contains(s.anchorNode)) { return; }
      const box = wrap.getBoundingClientRect();
      const rects = [...s.getRangeAt(0).getClientRects()].filter((r) => r.width > 1 && r.height > 1)
        .map((r) => cleanRect({ x: (r.left - box.left) / box.width, y: (r.top - box.top) / box.height, w: r.width / box.width, h: r.height / box.height }));
      sel.current = rects.length ? { rects: rects.slice(0, 80), quote: s.toString().replace(/\s+/g, ' ').trim().slice(0, 1000) } : null;
      setHasSel(!!sel.current);
    };
    document.addEventListener('selectionchange', h);
    return () => document.removeEventListener('selectionchange', h);
  }, []);

  const highlights = meta?.highlights ?? [];
  const add = useCallback(() => {
    if (!sel.current) { toast('Select some text on the page first.', 'info'); return; }
    const h: PdfHighlight = { id: uid(), page, rects: sel.current.rects, color, note: note.trim().slice(0, 500), quote: sel.current.quote };
    void updateFile(fileId, { highlights: [...highlights, h].slice(-500) });
    sel.current = null; setHasSel(false); setNote(''); window.getSelection()?.removeAllRanges();
  }, [color, fileId, highlights, note, page]);

  if (!meta) return <p>This PDF is no longer stored on this device.</p>;
  const n = doc?.numPages ?? 0;
  const here = highlights.filter((h) => h.page === page);

  return (
    <>
      {error ? <p className="field-error" role="alert">{error}</p> : (
        <div className="media-dialog">
          <div className="pdf-bar">
            <button type="button" className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous page</button>
            <span aria-live="polite" className="pdf-page">Page {page} of {n || '…'}</span>
            <button type="button" className="btn" disabled={!n || page >= n} onClick={() => setPage(page + 1)}>Next page</button>
            <button type="button" className="btn" aria-label="Zoom out" disabled={zoom <= 0.6} onClick={() => setZoom(Math.max(0.6, +(zoom - 0.2).toFixed(1)))}>−</button>
            <button type="button" className="btn" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(Math.min(3, +(zoom + 0.2).toFixed(1)))}>+</button>
          </div>
          <div className="pdf-scroll" ref={scrollRef} tabIndex={0} role="region" aria-label="PDF page">
            {!doc && <p className="muted" role="status">Opening PDF…</p>}
            <div className="pdf-page-wrap" ref={pageRef} hidden={!doc}>
              <canvas ref={canvasRef} aria-hidden="true" />
              <div className="pdf-hl-layer" aria-hidden="true">
                {here.flatMap((h) => h.rects.map((r, i) => <span key={`${h.id}${i}`} className={`pdf-hl hl-${h.color}`} style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }} />))}
              </div>
              <div className="textLayer" ref={textRef} />
            </div>
          </div>
          <div className="pdf-tools">
            <div className="ink-colors" role="group" aria-label="Highlight colour">
              {HIGHLIGHT_COLORS.map((c) => <button key={c} type="button" className={`swatch hl-${c}${c === color ? ' on' : ''}`} aria-label={`Highlight ${c}`} aria-pressed={c === color} onClick={() => setColor(c)} />)}
            </div>
            <input className="input" aria-label="Note for this highlight (optional)" placeholder="Note (optional)" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            <button type="button" className="btn btn-primary" disabled={!hasSel} onClick={add}>Highlight selection</button>
          </div>
          <section aria-label="Highlights">
            <h3 className="pdf-h" ref={headRef} tabIndex={-1}>Highlights ({highlights.length})</h3>
            {highlights.length === 0 ? <p className="muted">Select text on the page, then press Highlight selection. Highlights are searchable with the note.</p> : (
              <ul className="pdf-hls">
                {highlights.map((h) => (
                  <li key={h.id}>
                    <span className={`pdf-dot hl-${h.color}`} aria-hidden="true" />
                    <button type="button" className="link-btn" onClick={() => setPage(h.page)}>Page {h.page}</button>
                    <span className="pdf-quote">{h.quote}{h.note && <em> — {h.note}</em>}</span>
                    <button type="button" className="link-btn" aria-label={`Remove highlight on page ${h.page}`} onClick={() => { void updateFile(fileId, { highlights: highlights.filter((x) => x.id !== h.id) }); headRef.current?.focus(); }}>{t('Remove')}</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {!embedded && <div className="media-actions">
            <button type="button" className="btn" onClick={() => void downloadFile(fileId)}>Download original</button>
            <button type="button" className="btn btn-danger" onClick={() => { void removeFile(fileId); closeDialog(); }}>Delete PDF</button>
          </div>}
        </div>
      )}
    </>
  );
}

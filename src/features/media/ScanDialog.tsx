import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from '../../ui/Dialog';
import { addFiles, closeDialog, toast, updateFile } from '../../state/actions';
import { applyFilter, buildPdf, checkQuad, defaultQuad, detectCorners, outputSize, warp, type Filter, type Pixels, type Pt, type Quad } from '../../media/scan';

interface Source { url: string; px: Pixels; w: number; h: number; name: string }
interface Page { url: string; jpeg: Uint8Array; w: number; h: number; blob: Blob }
const CORNER = ['Top-left', 'Top-right', 'Bottom-right', 'Bottom-left'];
const WORK_MAX = 2400; // the picture the corners are measured on; the output is capped separately

const toBlob = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode the picture.'))), type, q));
function toCanvas(p: Pixels): HTMLCanvasElement { const c = document.createElement('canvas'); c.width = p.width; c.height = p.height; c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0); return c; }

/** Camera or picture -> four corners -> flat page -> PDF stored in the note. */
export function ScanDialog({ noteId }: { noteId: string }) {
  const [src, setSrc] = useState<Source | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [auto, setAuto] = useState<'found' | 'none' | null>(null);
  const [filter, setFilter] = useState<Filter>('color');
  const [pages, setPages] = useState<Page[]>([]);
  const [busy, setBusy] = useState('');
  const [searchable, setSearchable] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const problem = useMemo(() => (src && quad ? checkQuad(quad, src.w, src.h) : null), [src, quad]);

  const load = async (file: File) => {
    setBusy('Reading the picture…');
    try {
      const { processImage } = await import('../../media/image');
      const p = await processImage(file, file.type || 'image/jpeg'); // applies the camera's rotation
      const url = URL.createObjectURL(p.blob); urls.current.push(url);
      const bmp = await createImageBitmap(p.blob);
      const k = Math.min(1, WORK_MAX / Math.max(bmp.width, bmp.height));
      const w = Math.round(bmp.width * k); const h = Math.round(bmp.height * k);
      const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d', { willReadFrequently: true })!; ctx.drawImage(bmp, 0, 0, w, h); bmp.close();
      const px = ctx.getImageData(0, 0, w, h);
      const found = detectCorners({ width: w, height: h, data: px.data });
      setSrc({ url, px: { width: w, height: h, data: px.data }, w, h, name: file.name });
      setQuad(found ?? defaultQuad(w, h)); setAuto(found ? 'found' : 'none'); setFilter('color');
    } catch (e) { toast(e instanceof Error ? e.message : 'That picture could not be read.', 'error'); } finally { setBusy(''); }
  };

  const move = (i: number, dx: number, dy: number) => setQuad((q) => (q && src ? (q.map((p, j) => (j === i ? { x: Math.min(src.w, Math.max(0, p.x + dx)), y: Math.min(src.h, Math.max(0, p.y + dy)) } : p)) as Quad) : q));
  const onPointer = (e: React.PointerEvent) => {
    if (drag.current === null || !src || !stage.current) return;
    const r = stage.current.getBoundingClientRect();
    const x = Math.min(src.w, Math.max(0, ((e.clientX - r.left) / r.width) * src.w)); const y = Math.min(src.h, Math.max(0, ((e.clientY - r.top) / r.height) * src.h));
    setQuad((q) => (q ? (q.map((p, j) => (j === drag.current ? { x, y } : p)) as Quad) : q));
  };

  const addPage = async () => {
    if (!src || !quad || problem) return;
    setBusy('Flattening the page…');
    await new Promise((r) => setTimeout(r, 20)); // let the message paint before the heavy loop
    try {
      const { w, h } = outputSize(quad);
      const flat = applyFilter(warp(src.px, quad, w, h), filter);
      const blob = await toBlob(toCanvas(flat), 'image/jpeg', 0.85);
      const url = URL.createObjectURL(blob); urls.current.push(url);
      const jpeg = new Uint8Array(await blob.arrayBuffer());
      setPages((p) => [...p, { url, jpeg, w, h, blob }]);
      setSrc(null); setQuad(null); setAuto(null);
    } catch (e) { toast(e instanceof Error ? e.message : 'The page could not be flattened.', 'error'); } finally { setBusy(''); }
  };

  const save = async () => {
    if (!pages.length) return;
    setBusy('Making the PDF…');
    try {
      const pdf = buildPdf(pages.map((p) => ({ jpeg: p.jpeg, w: p.w, h: p.h })));
      const n = Date.now();
      const stamp = new Date(n).toISOString().slice(0, 16).replace('T', ' ').replace(':', '.');
      const file = new File([pdf as BlobPart], `Scan ${stamp}.pdf`, { type: 'application/pdf' });
      const [meta] = await addFiles(noteId, [file]);
      if (!meta) return;
      window.dispatchEvent(new CustomEvent('marginalia:insert-attach', { detail: { noteId, fileId: meta.id, name: meta.name, size: meta.size } }));
      if (searchable) {
        const { recognize } = await import('../../media/ocr');
        const texts: string[] = [];
        for (let i = 0; i < pages.length; i++) { setBusy(`Reading page ${i + 1} of ${pages.length}…`); texts.push(await recognize(pages[i].blob, () => undefined)); }
        await updateFile(meta.id, { text: texts.join('\n\n') });
      }
      toast('Scan saved in the note.', 'success'); closeDialog();
    } catch (e) { toast(e instanceof Error ? e.message : 'The scan could not be saved.', 'error'); } finally { setBusy(''); }
  };

  const pct = (p: Pt) => ({ left: `${(p.x / src!.w) * 100}%`, top: `${(p.y / src!.h) * 100}%` });
  return (
    <Dialog title="Scan a document" size="lg" onClose={closeDialog}>
      <div className="media-dialog">
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="Take a photo of a page" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void load(f); }} />
        <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Choose a photo of a page" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void load(f); }} />
        {busy && <p className="muted" role="status">{busy}</p>}
        {!src && (
          <>
            <p className="muted">Photograph a page, or choose a photo. You then mark its four corners and Marginalia flattens it, like a scanner. Pictures stay on this device.</p>
            <div className="media-actions">
              <button type="button" className="btn btn-primary" onClick={() => camera.current?.click()}>Take a photo</button>
              <button type="button" className="btn" onClick={() => picker.current?.click()}>Choose a photo</button>
            </div>
          </>
        )}
        {src && quad && (
          <>
            <p className="muted" role="status">{auto === 'found' ? 'Corners found automatically. Drag them, or focus one and use the arrow keys (Shift for bigger steps), to fit the page.' : 'The page edges could not be found automatically. Drag the four corners onto the page corners.'}</p>
            <div className="scan-stage" ref={stage} onPointerMove={onPointer} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
              <img src={src.url} alt="The photo, with the page corners marked" draggable={false} />
              <svg className="scan-corners" viewBox={`0 0 ${src.w} ${src.h}`} preserveAspectRatio="none" aria-hidden="true">
                <polygon points={quad.map((p) => `${p.x},${p.y}`).join(' ')} fill="rgba(31,95,168,.15)" stroke="#fff" strokeWidth={Math.max(2, src.w / 300)} vectorEffect="non-scaling-stroke" />
              </svg>
              {quad.map((p, i) => (
                <button key={i} type="button" className="scan-handle" style={pct(p)} aria-label={`${CORNER[i]} corner`}
                  onPointerDown={(e) => { drag.current = i; try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* not capturable */ } e.preventDefault(); }}
                  onKeyDown={(e) => {
                    const step = (e.shiftKey ? 0.03 : 0.005) * Math.max(src.w, src.h);
                    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
                    if (d[e.key]) { e.preventDefault(); move(i, d[e.key][0], d[e.key][1]); }
                  }} />
              ))}
            </div>
            {problem && <p className="field-error" role="alert">{problem}</p>}
            <fieldset className="radio-row"><legend>Look</legend>
              {([['color', 'Colour'], ['grey', 'Grey'], ['bw', 'Black & white']] as [Filter, string][]).map(([k, l]) => (
                <label key={k}><input type="radio" name="scan-filter" checked={filter === k} onChange={() => setFilter(k)} /> {l}</label>
              ))}
            </fieldset>
            <div className="media-actions">
              <button type="button" className="btn btn-primary" disabled={!!problem || !!busy} onClick={() => void addPage()}>Add this page</button>
              <button type="button" className="btn" onClick={() => { setSrc(null); setQuad(null); }}>Choose another photo</button>
            </div>
          </>
        )}
        {pages.length > 0 && (
          <section aria-label="Scanned pages">
            <h3 className="h-sm">{pages.length} {pages.length === 1 ? 'page' : 'pages'} ready</h3>
            <ul className="scan-pages">
              {pages.map((p, i) => (
                <li key={p.url}><img src={p.url} alt={`Page ${i + 1}`} />
                  <button type="button" className="link-btn" onClick={() => setPages((l) => l.filter((_, j) => j !== i))}>Remove page {i + 1}</button></li>
              ))}
            </ul>
            {!src && (
              <div className="media-actions">
                <button type="button" className="btn" onClick={() => camera.current?.click()}>Add another page</button>
                <button type="button" className="btn" onClick={() => picker.current?.click()}>Choose another photo</button>
              </div>
            )}
            <label className="check-row"><input type="checkbox" checked={searchable} onChange={(e) => setSearchable(e.target.checked)} /> Make searchable (reads the text on this device so note search finds it; takes a little longer)</label>
            <div className="media-actions">
              <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => void save()}>Save as PDF in this note</button>
            </div>
          </section>
        )}
      </div>
    </Dialog>
  );
}

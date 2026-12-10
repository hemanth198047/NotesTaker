import type { PDFDocumentProxy } from 'pdfjs-dist';
import { MAX_FILE_TEXT } from '../domain/files';

let lib: Promise<typeof import('pdfjs-dist')> | null = null;

/** pdf.js is large, so it is only fetched the first time a PDF is opened or attached. */
export function pdfjs() {
  if (!lib) {
    lib = Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(([m, w]) => {
      m.GlobalWorkerOptions.workerSrc = w.default;
      return m;
    });
  }
  return lib;
}

export interface OpenPdf { doc: PDFDocumentProxy; close: () => void }
export async function openPdf(blob: Blob): Promise<OpenPdf> {
  const m = await pdfjs();
  const data = new Uint8Array(await blob.arrayBuffer());
  const task = m.getDocument({ data, wasmUrl: `${import.meta.env.BASE_URL}pdfjs/wasm/` });
  const doc = await task.promise;
  return { doc, close: () => { void task.destroy(); } };
}

/** Plain text of the first pages, for searching. Scanned PDFs give little or nothing (see OCR). */
export async function extractPdfText(blob: Blob, maxPages = 300): Promise<{ text: string; pages: number }> {
  const { doc, close } = await openPdf(blob);
  try {
    const parts: string[] = [];
    let len = 0;
    const n = Math.min(doc.numPages, maxPages);
    for (let i = 1; i <= n && len < MAX_FILE_TEXT; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      const t = tc.items.map((it) => ('str' in it ? it.str : '')).join(' ').replace(/\s+/g, ' ').trim();
      if (t) { parts.push(t); len += t.length; }
      page.cleanup();
    }
    return { text: parts.join('\n').slice(0, MAX_FILE_TEXT), pages: doc.numPages };
  } finally { close(); }
}

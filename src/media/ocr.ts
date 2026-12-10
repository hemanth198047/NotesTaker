/** On-device text recognition. The engine and English data are served from this app (public/ocr), so nothing is uploaded. */
export async function recognize(blob: Blob, onProgress: (fraction: number) => void): Promise<string> {
  const T = await import('tesseract.js');
  const base = `${new URL(import.meta.env.BASE_URL, location.href).href}ocr/`;
  const worker = await T.createWorker('eng', 1, {
    workerPath: `${base}worker.min.js`,
    corePath: base,
    langPath: `${base}lang`,
    gzip: true,
    workerBlobURL: false,
    logger: (m: { status: string; progress: number }) => { if (m.status === 'recognizing text') onProgress(m.progress); },
  });
  try {
    const { data } = await worker.recognize(blob);
    return data.text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  } finally { await worker.terminate(); }
}

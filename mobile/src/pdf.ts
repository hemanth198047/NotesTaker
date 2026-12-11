/** A PDF holding one JPEG per page, written by hand so no library is needed. */
export function buildPdf(pages: { bytes: Uint8Array; w: number; h: number }[]): Uint8Array {
  const enc = new TextEncoder(); const chunks: Uint8Array[] = []; const offsets: number[] = []; let len = 0;
  const put = (d: Uint8Array | string) => { const b = typeof d === 'string' ? enc.encode(d) : d; chunks.push(b); len += b.length; };
  const obj = (n: number, body: string | Uint8Array[]) => { offsets[n] = len; put(`${n} 0 obj\n`); if (typeof body === 'string') put(body); else body.forEach((x) => put(x)); put('\nendobj\n'); };
  put('%PDF-1.4\n'); const n = pages.length;
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${n} >>`);
  pages.forEach((p, i) => {
    const pg = 3 + i * 3; const W = 595; const Hh = Math.round((W * p.h) / p.w); const content = `q ${W} 0 0 ${Hh} 0 0 cm /Im0 Do Q`;
    obj(pg, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${Hh}] /Resources << /XObject << /Im0 ${pg + 1} 0 R >> >> /Contents ${pg + 2} 0 R >>`);
    obj(pg + 1, [enc.encode(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`), p.bytes, enc.encode('\nendstream')]);
    obj(pg + 2, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  const total = 3 + n * 3; const xref = len; put(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let i = 1; i < total; i++) put(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; } return out;
}

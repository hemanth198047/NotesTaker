// Minimal ZIP reader and writer (no dependencies). Reading is defensive: zip files come from outside.
export interface ZipEntry { name: string; data: Uint8Array }
export class ZipError extends Error {}

export const ZIP_LIMITS = { entries: 10_000, entryBytes: 50_000_000, totalBytes: 300_000_000 };

const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

const enc = new TextEncoder();

/** Stores files without compression, which every unzip tool opens. */
export function writeZip(files: ZipEntry[], when = new Date()): Uint8Array {
  const dosTime = ((when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1)) & 0xffff;
  const dosDate = (((Math.max(1980, when.getFullYear()) - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()) & 0xffff;
  const parts: Uint8Array[] = []; const central: Uint8Array[] = []; let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name); const crc = crc32(f.data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true); lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, f.data.length, true); lh.setUint32(22, f.data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, f.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, f.data.length, true); ch.setUint32(24, f.data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)]; const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0)); let o = 0;
  for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

const safeName = (n: string): string | null => {
  const p = n.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!p || p.endsWith('/') || p.split('/').some((s) => s === '..')) return null;
  if (p.startsWith('__MACOSX/') || p.split('/').pop() === '.DS_Store') return null;
  return p;
};

async function inflateRaw(data: Uint8Array, max: number): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader(); const chunks: Uint8Array[] = []; let total = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; total += value.length; if (total > max) { await reader.cancel(); throw new ZipError('A file inside the archive is too large.'); } chunks.push(value); }
  const out = new Uint8Array(total); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; } return out;
}

/** Reads every file of a zip. Folders, path tricks (`..`) and macOS clutter are dropped. */
export async function readZip(buf: Uint8Array, limits = ZIP_LIMITS): Promise<{ files: ZipEntry[]; skipped: string[] }> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ZipError('This is not a zip file.');
  const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  if (count > limits.entries) throw new ZipError(`The archive has more than ${limits.entries} files.`);
  const files: ZipEntry[] = []; const skipped: string[] = []; let total = 0; const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) throw new ZipError('The zip file is damaged.');
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    const rawName = dec.decode(buf.subarray(p + 46, p + 46 + nl)); p += 46 + nl + el + cl;
    const name = safeName(rawName); if (!name) continue;
    if (flags & 1) { skipped.push(`${name} (password protected)`); continue; }
    if (usize > limits.entryBytes) { skipped.push(`${name} (too large)`); continue; }
    total += usize; if (total > limits.totalBytes) throw new ZipError('The archive is too large to open here.');
    if (lho + 30 > buf.length || dv.getUint32(lho, true) !== 0x04034b50) throw new ZipError('The zip file is damaged.');
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    if (start + csize > buf.length) throw new ZipError('The zip file is damaged.');
    const raw = buf.subarray(start, start + csize);
    if (method === 0) files.push({ name, data: raw.slice() });
    else if (method === 8) files.push({ name, data: await inflateRaw(raw, limits.entryBytes) });
    else skipped.push(`${name} (unsupported compression)`);
  }
  return { files, skipped };
}

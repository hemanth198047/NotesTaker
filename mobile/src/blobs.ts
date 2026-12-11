/** Bytes-in-memory Blob for React Native, whose own Blob cannot be built from bytes. Stored files, hashing and uploads all go through this. */
export class PhoneBlob extends Blob {
  readonly u8: Uint8Array; private readonly mime: string;
  constructor(bytes: Uint8Array, type = '') { super([], { type }); this.u8 = bytes; this.mime = type; }
  get size() { return this.u8.byteLength; }
  get type() { return this.mime; }
  async arrayBuffer() { return this.u8.buffer.slice(this.u8.byteOffset, this.u8.byteOffset + this.u8.byteLength) as ArrayBuffer; }
  async bytes() { return this.u8 as Uint8Array<ArrayBuffer>; }
  slice(start?: number, end?: number, type?: string): Blob { return new PhoneBlob(this.u8.slice(start ?? 0, end ?? this.u8.byteLength), type ?? this.mime); }
  async text() { let s = ''; for (let i = 0; i < this.u8.length; i += 8192) s += String.fromCharCode(...this.u8.subarray(i, i + 8192)); return decodeURIComponent(escape(s)); }
}
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(u8: Uint8Array): string {
  let out = ''; for (let i = 0; i < u8.length; i += 3) { const n = (u8[i] << 16) | ((u8[i + 1] ?? 0) << 8) | (u8[i + 2] ?? 0); out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < u8.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < u8.length ? B64[n & 63] : '='); }
  return out;
}
export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, ''); const out = new Uint8Array(Math.floor((clean.length * 3) / 4)); let o = 0;
  for (let i = 0; i < clean.length; i += 4) { const n = (B64.indexOf(clean[i]) << 18) | (B64.indexOf(clean[i + 1]) << 12) | ((B64.indexOf(clean[i + 2]) & 63) << 6) | (B64.indexOf(clean[i + 3]) & 63); out[o++] = (n >> 16) & 255; if (i + 2 < clean.length) out[o++] = (n >> 8) & 255; if (i + 3 < clean.length) out[o++] = n & 255; }
  return out.subarray(0, o);
}
/** Bytes of any blob: ours directly, otherwise whichever reader this platform has. */
export async function bytesOfBlob(b: Blob): Promise<Uint8Array> {
  if (b instanceof PhoneBlob) return b.u8;
  const any = b as unknown as { arrayBuffer?: () => Promise<ArrayBuffer> };
  if (typeof any.arrayBuffer === 'function') { try { return new Uint8Array(await any.arrayBuffer()); } catch { /* try the next way */ } }
  try { return new Uint8Array(await new Response(b).arrayBuffer()); } catch { /* try the next way */ }
  return new Promise((res, rej) => { const r = new FileReader(); r.onerror = () => rej(new Error('Could not read the file')); r.onload = () => res(fromBase64(String(r.result).split(',')[1] ?? '')); r.readAsDataURL(b); });
}
/** fetch for the sync engine: uploads send bytes, downloads hand back a blob made of bytes. */
export function phoneFetch(f: typeof fetch): typeof fetch {
  return (async (input, init) => {
    let next = init;
    if (init?.body instanceof PhoneBlob) next = { ...init, body: init.body.u8 as unknown as BodyInit };
    const res = await f(input, next);
    return new Proxy(res, { get(t, k) { if (k === 'blob') return async () => new PhoneBlob(new Uint8Array(await t.clone().arrayBuffer()), t.headers.get('content-type') ?? ''); const v = Reflect.get(t, k, t); return typeof v === 'function' ? v.bind(t) : v; } });
  }) as typeof fetch;
}

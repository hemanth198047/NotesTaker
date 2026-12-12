// H02 on the phone: the editor page cannot (and should not) hold the network connection itself, so a stand-in socket passes the bytes to the phone app,
// which owns the real connection. The page still runs the same Yjs code as the web app.
import type { LiveSocket } from '../live/provider';
import { post } from './bridge';

const b64 = (u: Uint8Array): string => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string): ArrayBuffer => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };

let current: BridgeSocket | null = null;
export class BridgeSocket implements LiveSocket {
  readyState = 0; binaryType = 'arraybuffer';
  onopen: (() => void) | null = null; onmessage: ((e: { data: unknown }) => void) | null = null; onclose: ((e: { code: number }) => void) | null = null; onerror: (() => void) | null = null;
  constructor(url: string) { current = this; post({ t: 'live-open', url }); }
  send(d: Uint8Array | string) { if (this.readyState !== 1) return; post(typeof d === 'string' ? { t: 'live-send', text: d } : { t: 'live-send', bin: b64(d) }); }
  close() { if (current === this) current = null; if (this.readyState !== 3) { this.readyState = 3; post({ t: 'live-close' }); } }
  /** From the phone app. */
  static status(open: boolean, code = 1006) { const s = current; if (!s) return; if (open) { s.readyState = 1; s.onopen?.(); } else { s.readyState = 3; current = null; s.onclose?.({ code }); } }
  static data(m: { text?: string; bin?: string }) { const s = current; if (!s || s.readyState !== 1) return; s.onmessage?.({ data: m.text !== undefined ? m.text : unb64(String(m.bin ?? '')) }); }
}
export const bridgeFactory = (url: string): LiveSocket => new BridgeSocket(url);

// H02: the client half of live co-editing. Platform neutral: the web page gives it a browser WebSocket, the phone's editor page gives it
// a stand-in that talks to the phone app, which owns the real connection. It speaks the standard Yjs sync and awareness messages
// plus two small text messages from the server (hello: who am I and should I seed the note; writer: should I save the note).
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as aw from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';

export interface LiveSocket {
  readyState: number; binaryType: string; send(d: Uint8Array | string): void; close(): void;
  onopen: (() => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onclose: ((e: { code: number }) => void) | null; onerror: (() => void) | null;
}
export type SocketFactory = (url: string) => LiveSocket;
export type LiveStatus = 'connecting' | 'live' | 'offline' | 'refused';
export interface LiveOptions { url: string; token: string; space: string; note: string; factory: SocketFactory; retry?: boolean }
type Ev = 'status' | 'writer' | 'ready';

/** Colours for cursors, all readable as a small flag with dark text on it. */
export const CURSOR_COLOURS = ['#F5A97F', '#A6DA95', '#8BD5CA', '#8AADF4', '#C6A0F6', '#F5BDE6', '#EED49F', '#91D7E3'];
export const colourFor = (name: string): string => { let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return CURSOR_COLOURS[h % CURSOR_COLOURS.length]; };
const REFUSED = new Set([4400, 4401, 4403, 4413, 4503]);
export const refusalText = (code: number): string => code === 4401 ? 'You are not signed in to sync.' : code === 4403 ? 'You can only read this shared notebook.' : code === 4413 ? 'This note is too large to edit together.' : code === 4503 ? 'Too many people have this note open.' : 'Live editing is not available for this note.';

export class LiveProvider {
  readonly doc = new Y.Doc(); readonly awareness = new aw.Awareness(this.doc);
  status: LiveStatus = 'connecting'; writer = false; seed = false; name = ''; ready = false; closeCode = 0;
  private sock: LiveSocket | null = null; private tries = 0; private timer: ReturnType<typeof setTimeout> | null = null; private dead = false; private hello = false;
  private handlers: Record<Ev, Set<() => void>> = { status: new Set(), writer: new Set(), ready: new Set() };
  constructor(private o: LiveOptions) {
    this.doc.on('update', (u: Uint8Array, origin: unknown) => { if (origin === this) return; const e = encoding.createEncoder(); encoding.writeVarUint(e, 0); sync.writeUpdate(e, u); this.out(encoding.toUint8Array(e)); });
    this.awareness.on('update', ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin === this) return; const e = encoding.createEncoder(); encoding.writeVarUint(e, 1); encoding.writeVarUint8Array(e, aw.encodeAwarenessUpdate(this.awareness, added.concat(updated, removed))); this.out(encoding.toUint8Array(e));
    });
    this.connect();
  }
  on(ev: Ev, fn: () => void): () => void { this.handlers[ev].add(fn); return () => this.handlers[ev].delete(fn); }
  private emit(ev: Ev) { for (const f of [...this.handlers[ev]]) f(); }
  private set(s: LiveStatus) { if (this.status !== s) { this.status = s; this.emit('status'); } }
  private out(m: Uint8Array) { if (this.sock && this.sock.readyState === 1 && this.hello) this.sock.send(m); }
  /** Tell the others who is here (name and colour). Called once the server has said our name. */
  setUser(extra: Record<string, unknown> = {}) { this.awareness.setLocalStateField('user', { name: this.name, color: colourFor(this.name), ...extra }); }
  connect() {
    if (this.dead) return; this.set(this.tries ? 'offline' : 'connecting'); this.hello = false;
    let s: LiveSocket; try { s = this.o.factory(this.o.url); } catch { this.retry(); return; }
    this.sock = s; s.binaryType = 'arraybuffer';
    s.onopen = () => { s.send(JSON.stringify({ t: 'join', token: this.o.token, space: this.o.space, note: this.o.note })); };
    s.onmessage = (e) => this.onData(e.data);
    s.onclose = (e) => { if (this.sock === s) this.sock = null; this.hello = false; this.closeCode = e.code; if (this.dead) return; if (REFUSED.has(e.code)) { this.set('refused'); return; } this.retry(); };
    s.onerror = () => { /* onclose follows */ };
  }
  private retry() { if (this.dead || this.o.retry === false) { this.set('offline'); return; } this.set('offline'); const wait = Math.min(8000, 400 * 2 ** this.tries++); this.timer = setTimeout(() => this.connect(), wait); }
  private onData(d: unknown) {
    if (typeof d === 'string') {
      let m: { t?: string; seed?: boolean; writer?: boolean; name?: string }; try { m = JSON.parse(d); } catch { return; }
      if (m.t === 'hello') {
        this.hello = true; this.tries = 0; this.name = String(m.name ?? ''); this.seed = !!m.seed; this.writer = !!m.writer; this.setUser();
        const e = encoding.createEncoder(); encoding.writeVarUint(e, 0); sync.writeSyncStep1(e, this.doc); this.sock?.send(encoding.toUint8Array(e));
        if (this.awareness.getLocalState()) { const a = encoding.createEncoder(); encoding.writeVarUint(a, 1); encoding.writeVarUint8Array(a, aw.encodeAwarenessUpdate(this.awareness, [this.doc.clientID])); this.sock?.send(encoding.toUint8Array(a)); }
        this.emit('writer');
      } else if (m.t === 'writer') { this.writer = !!m.writer; this.emit('writer'); }
      return;
    }
    const buf = d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array((d as ArrayBufferView).buffer, (d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteLength) : null; if (!buf) return;
    const dec = decoding.createDecoder(buf); const type = decoding.readVarUint(dec);
    if (type === 0) {
      const e = encoding.createEncoder(); encoding.writeVarUint(e, 0); const kind = sync.readSyncMessage(dec, e, this.doc, this);
      if (encoding.length(e) > 1) this.sock?.send(encoding.toUint8Array(e));
      if (kind === sync.messageYjsSyncStep2 && !this.ready) { this.ready = true; this.set('live'); this.emit('ready'); } else if (kind === sync.messageYjsSyncStep2) this.set('live');
    } else if (type === 1) aw.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(dec), this);
  }
  /** Everyone else's cursors, for showing "Ana and Ben are here". */
  others(): { name: string; color: string }[] {
    const out: { name: string; color: string }[] = []; this.awareness.getStates().forEach((st, id) => { const u = (st as { user?: { name?: string; color?: string } }).user; if (id !== this.doc.clientID && u?.name) out.push({ name: u.name, color: u.color ?? '#999' }); }); return out;
  }
  destroy() {
    this.dead = true; if (this.timer) clearTimeout(this.timer); aw.removeAwarenessStates(this.awareness, [this.doc.clientID], 'destroy');
    try { this.sock?.close(); } catch { /* closed */ } this.sock = null; this.awareness.destroy(); this.doc.destroy(); for (const h of Object.values(this.handlers)) h.clear();
  }
}

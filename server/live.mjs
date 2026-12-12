// H02: live co-editing. One Yjs document per open shared note, relayed between the people who have it open, with their cursors.
// The saved copy of a note is still the normal synced record: one connection at a time (the "writer") saves it, so the others never fight over it.
// Shared notebooks are readable by the server already, so relaying their edits adds no new trust.
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';

const MAX_MESSAGE = 1_000_000;       // one frame
const MAX_DOC = 8_000_000;           // bytes of live state per note
const GRACE_MS = 5 * 60_000;         // keep an empty room's state for a while, so a dropped connection can come back
const PER_ROOM = 20;                 // people editing one note at once
const MAX_ROOMS = 500;
const ID = /^[0-9A-Za-z_-]{6,64}$/;

export function attachLive(server, store, { graceMs = GRACE_MS } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
  const rooms = new Map();

  function room(key) {
    let r = rooms.get(key);
    if (r) { if (r.timer) { clearTimeout(r.timer); r.timer = null; } return r; }
    if (rooms.size >= MAX_ROOMS) return null;
    const doc = new Y.Doc(); const awareness = new awarenessProtocol.Awareness(doc); awareness.setLocalState(null);
    r = { key, doc, awareness, conns: new Map(), claimant: null, timer: null, nextId: 1 };
    doc.on('update', (update, origin) => {
      const enc = encoding.createEncoder(); encoding.writeVarUint(enc, 0); syncProtocol.writeUpdate(enc, update); const msg = encoding.toUint8Array(enc);
      for (const c of r.conns.values()) if (c.ws !== origin) send(c.ws, msg);
    });
    awareness.on('update', ({ added, updated, removed }, origin) => {
      const changed = added.concat(updated, removed);
      if (origin && r.conns.has(origin)) { const c = r.conns.get(origin); for (const id of added.concat(updated)) c.owned.add(id); for (const id of removed) c.owned.delete(id); }
      const enc = encoding.createEncoder(); encoding.writeVarUint(enc, 1); encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(awareness, changed)); const msg = encoding.toUint8Array(enc);
      for (const c of r.conns.values()) send(c.ws, msg);
    });
    rooms.set(key, r); return r;
  }
  const send = (ws, data) => { if (ws.readyState === 1) { try { ws.send(data); } catch { /* the connection is going away */ } } };
  const sendJson = (ws, o) => send(ws, JSON.stringify(o));
  /** The oldest connection saves the note; when it leaves, the next one does. */
  function electWriter(r) {
    const first = [...r.conns.values()][0]; for (const c of r.conns.values()) { const w = c === first; if (c.writer !== w) { c.writer = w; sendJson(c.ws, { t: 'writer', writer: w }); } }
  }
  function leave(r, c) {
    if (!r.conns.delete(c.ws)) return;
    awarenessProtocol.removeAwarenessStates(r.awareness, [...c.owned], null);
    if (r.claimant === c.ws) r.claimant = null;
    electWriter(r);
    if (!r.conns.size) { r.timer = setTimeout(() => { r.doc.destroy(); rooms.delete(r.key); }, graceMs); r.timer.unref?.(); }
  }
  const stateEmpty = (r) => r.doc.store.clients.size === 0;

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== '/api/live') return; // other upgrades are not ours
    wss.handleUpgrade(req, socket, head, (ws) => onConnect(ws));
  });

  function onConnect(ws) {
    let c = null; let r = null; let n = 0; let windowStart = Date.now();
    const kick = setTimeout(() => { if (!c) ws.close(4408, 'No join message.'); }, 5000);
    ws.on('message', (data, isBinary) => {
      if (Date.now() - windowStart > 1000) { windowStart = Date.now(); n = 0; } if (++n > 200) { ws.close(4429, 'Too fast.'); return; }
      if (!c) { // the first message must be a join as text
        if (isBinary) { ws.close(4400, 'Join first.'); return; }
        let m; try { m = JSON.parse(String(data)); } catch { ws.close(4400, 'Bad join.'); return; }
        const userId = m && m.t === 'join' && typeof m.token === 'string' ? store.userForToken(m.token) : null;
        if (!userId) { ws.close(4401, 'Not signed in.'); return; }
        if (typeof m.space !== 'string' || !store.canEdit(userId, m.space)) { ws.close(4403, 'You cannot edit this shared notebook.'); return; }
        if (typeof m.note !== 'string' || !ID.test(m.note)) { ws.close(4400, 'Bad note.'); return; }
        r = room(`${m.space}:${m.note}`); if (!r) { ws.close(4503, 'Too many notes are open live.'); return; }
        if (r.conns.size >= PER_ROOM) { ws.close(4503, 'Too many people have this note open.'); return; }
        clearTimeout(kick);
        const email = store.emailOf(userId) ?? 'someone'; const name = email.split('@')[0].slice(0, 30);
        c = { ws, userId, name, owned: new Set(), writer: false, id: r.nextId++ };
        const seed = stateEmpty(r) && (!r.claimant || r.claimant.readyState !== 1); if (seed) r.claimant = ws;
        r.conns.set(ws, c); electWriter(r);
        sendJson(ws, { t: 'hello', seed, writer: c.writer, name, clientId: c.id });
        // our side of the handshake: ask for what they have, and tell them who else is here
        const enc = encoding.createEncoder(); encoding.writeVarUint(enc, 0); syncProtocol.writeSyncStep1(enc, r.doc); send(ws, encoding.toUint8Array(enc));
        const states = r.awareness.getStates(); if (states.size) { const e2 = encoding.createEncoder(); encoding.writeVarUint(e2, 1); encoding.writeVarUint8Array(e2, awarenessProtocol.encodeAwarenessUpdate(r.awareness, [...states.keys()])); send(ws, encoding.toUint8Array(e2)); }
        return;
      }
      if (!isBinary) return;
      const buf = new Uint8Array(data); const dec = decoding.createDecoder(buf);
      try {
        const type = decoding.readVarUint(dec);
        if (type === 0) {
          const enc = encoding.createEncoder(); encoding.writeVarUint(enc, 0);
          syncProtocol.readSyncMessage(dec, enc, r.doc, ws);
          if (encoding.length(enc) > 1) send(ws, encoding.toUint8Array(enc));
          if (r.doc.store.clients.size && Y.encodeStateAsUpdate(r.doc).length > MAX_DOC) { ws.close(4413, 'This note is too large to edit live.'); }
        } else if (type === 1) awarenessProtocol.applyAwarenessUpdate(r.awareness, decoding.readVarUint8Array(dec), ws);
      } catch { ws.close(4400, 'Bad message.'); }
    });
    ws.on('close', () => { clearTimeout(kick); if (c && r) leave(r, c); });
    ws.on('error', () => { try { ws.close(); } catch { /* already closed */ } });
  }
  return { close: () => { for (const r of rooms.values()) { if (r.timer) clearTimeout(r.timer); r.doc.destroy(); } rooms.clear(); wss.close(); }, rooms };
}

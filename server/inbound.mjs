// J02: a small inbound mail receiver, so a person can e-mail notes to their own address. Node built-ins only.
// It accepts plain SMTP (no authentication, no TLS): put it behind a real mail host or expose it on port 25 only if you accept that.
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { noteRecord, fireHooks } from './connect.mjs';

export const MAX_MAIL = 1_000_000;

const decodeBytes = (buf, charset) => { try { return new TextDecoder(/^(utf-?8|us-ascii|ascii)$/i.test(charset || 'utf-8') ? 'utf-8' : /^(iso-8859-1|latin1|windows-1252)$/i.test(charset) ? 'windows-1252' : 'utf-8').decode(buf); } catch { return buf.toString('utf8'); } };
const qp = (s) => Buffer.from(s.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
const b64 = (s) => Buffer.from(s.replace(/\s+/g, ''), 'base64');
/** =?UTF-8?B?...?= and =?UTF-8?Q?...?= in a header value. */
export function decodeWords(v) {
  return String(v).replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_, cs, enc, t) => decodeBytes(enc.toLowerCase() === 'b' ? b64(t) : qp(t.replace(/_/g, ' ')), cs)).replace(/\?=\s+=\?/g, '');
}
function headersOf(block) {
  const out = {}; const lines = block.replace(/\r\n/g, '\n').split('\n').reduce((a, l) => { if (/^[ \t]/.test(l) && a.length) a[a.length - 1] += ` ${l.trim()}`; else a.push(l); return a; }, []);
  for (const l of lines) { const i = l.indexOf(':'); if (i > 0) { const k = l.slice(0, i).toLowerCase(); if (!(k in out)) out[k] = l.slice(i + 1).trim(); } }
  return out;
}
const param = (h, name) => new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(h ?? '')?.slice(1).find(Boolean) ?? null;
const stripHtml = (h) => h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** Pulls the readable text out of one MIME entity; returns { plain, html, attachments }. */
function walk(raw, depth = 0) {
  raw = raw.replace(/\r\n/g, '\n');
  const sep = raw.indexOf('\n\n'); const head = sep < 0 ? raw : raw.slice(0, sep); const body = sep < 0 ? '' : raw.slice(sep + 2);
  const h = headersOf(head); const ct = (h['content-type'] ?? 'text/plain').toLowerCase(); const enc = (h['content-transfer-encoding'] ?? '7bit').toLowerCase();
  const res = { plain: '', html: '', attachments: 0 };
  if (ct.startsWith('multipart/') && depth < 5) {
    const bd = param(h['content-type'], 'boundary'); if (!bd) return res;
    for (const part of body.split(`--${bd}`).slice(1)) { if (part.startsWith('--')) break; const r = walk(part.replace(/^\n/, ''), depth + 1); res.plain += r.plain; res.html += r.html; res.attachments += r.attachments; }
    return res;
  }
  if (/^attachment/i.test(h['content-disposition'] ?? '') || (!ct.startsWith('text/') )) { res.attachments++; return res; }
  const bytes = enc === 'base64' ? b64(body) : enc === 'quoted-printable' ? qp(body) : Buffer.from(body, 'utf8');
  const text = enc === '7bit' || enc === '8bit' || enc === 'binary' ? body : decodeBytes(bytes, param(h['content-type'], 'charset') ?? 'utf-8');
  if (ct.startsWith('text/html')) res.html += text; else res.plain += text;
  return res;
}
export function parseMail(raw) {
  raw = String(raw).replace(/\r\n/g, '\n');
  const sep = raw.indexOf('\n\n'); const h = headersOf(sep < 0 ? raw : raw.slice(0, sep));
  const r = walk(raw);
  const text = (r.plain.trim() ? r.plain : stripHtml(r.html)).replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return { subject: decodeWords(h.subject ?? '').slice(0, 300), from: decodeWords(h.from ?? '').slice(0, 200), fromAddress: (/<([^>]+)>/.exec(h.from ?? '')?.[1] ?? (h.from ?? '').trim()).toLowerCase(), text, attachments: r.attachments };
}

export const newAlias = () => `in-${randomBytes(10).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, 'x')}`;

/** Listens for mail. `deliver(alias, mail)` returns true when the alias exists and the mail was kept. */
export function startInbound({ port, host = '0.0.0.0', domain, knows, deliver, maxPerMinute = 30 }) {
  const per = new Map(); const hits = new Map();
  const server = createServer((sock) => {
    const ip = sock.remoteAddress ?? 'x'; const open = (per.get(ip) ?? 0) + 1; per.set(ip, open);
    const done = () => { per.set(ip, Math.max(0, (per.get(ip) ?? 1) - 1)); };
    sock.setTimeout(30_000, () => sock.destroy()); sock.on('close', done); sock.on('error', () => sock.destroy());
    const say = (s) => sock.write(`${s}\r\n`);
    if (open > 10) { say('421 Too many connections'); sock.end(); return; }
    say(`220 ${domain} ready`);
    let from = null; let rcpts = []; let data = null; let size = 0; let buf = '';
    const reset = () => { from = null; rcpts = []; data = null; size = 0; };
    const finish = async () => {
      const raw = data.join(''); data = null;
      const now = Date.now(); const arr = (hits.get(ip) ?? []).filter((t) => now - t < 60_000); arr.push(now); hits.set(ip, arr); if (hits.size > 5000) hits.clear();
      if (arr.length > maxPerMinute) { say('451 Slow down'); reset(); return; }
      let mail; try { mail = parseMail(raw.replace(/\r\n\.\./g, '\r\n.')); } catch { say('554 Could not read that message'); reset(); return; }
      let kept = 0; for (const a of rcpts) { try { if (await deliver(a, mail, from)) kept++; } catch { /* one bad delivery does not stop the rest */ } }
      say(kept ? '250 Saved' : '550 Not accepted'); reset();
    };
    sock.on('data', (chunk) => {
      buf += chunk.toString('latin1');
      for (;;) {
        if (data) {
          const end = buf.indexOf('\r\n.\r\n'); const add = end >= 0 ? buf.slice(0, end + 2) : buf; size += add.length;
          if (size > MAX_MAIL) { say('552 Message too large'); sock.end(); return; }
          if (end < 0) { if (buf.length > 4) { data.push(buf.slice(0, -4)); buf = buf.slice(-4); } return; }
          data.push(buf.slice(0, end + 2)); buf = buf.slice(end + 5); void finish(); continue;
        }
        const nl = buf.indexOf('\r\n'); if (nl < 0) { if (buf.length > 1000) { say('500 Line too long'); sock.end(); } return; }
        const line = buf.slice(0, nl); buf = buf.slice(nl + 2); const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO' || cmd === 'HELO') { sock.write(`250-${domain}\r\n250 SIZE ${MAX_MAIL}\r\n`); }
        else if (cmd === 'MAIL') { from = /<([^>]*)>/.exec(line)?.[1] ?? ''; rcpts = []; say('250 OK'); }
        else if (cmd === 'RCPT') {
          const a = (/<([^>]*)>/.exec(line)?.[1] ?? '').toLowerCase(); const [local, dom] = a.split('@');
          if (from === null) say('503 Say MAIL first'); else if (dom !== domain.toLowerCase() || !knows(local)) say('550 No such mailbox'); else if (rcpts.length >= 5) say('452 Too many recipients'); else { rcpts.push(local); say('250 OK'); }
        }
        else if (cmd === 'DATA') { if (!rcpts.length) say('503 Need a recipient first'); else { data = []; size = 0; say('354 End with a line holding only a dot'); } }
        else if (cmd === 'RSET') { reset(); say('250 OK'); }
        else if (cmd === 'NOOP') say('250 OK');
        else if (cmd === 'QUIT') { say('221 Bye'); sock.end(); return; }
        else say('502 Not supported');
      }
    });
  });
  server.listen(port, host);
  return server;
}

export const inboundConfig = () => {
  const port = Number(process.env.INBOUND_SMTP_PORT); const domain = (process.env.INBOUND_DOMAIN ?? '').trim().toLowerCase();
  return port > 0 && /^[a-z0-9.-]+\.[a-z]{2,}$|^localhost$/.test(domain) ? { port, domain, host: process.env.INBOUND_HOST ?? '0.0.0.0' } : null;
};

/** Mail for an address becomes a note tagged "email" in that person's Inbox. Returns true when kept. */
export function deliverMail(store, alias, mail, envelopeFrom) {
  const row = store.userForAlias(alias); if (!row || store.encOf(row.user_id)) return false;
  const allow = row.allow ? row.allow.split(',') : [];
  if (allow.length) { const addr = (mail.fromAddress || envelopeFrom || '').toLowerCase(); if (!allow.some((a) => (a.startsWith('@') ? addr.endsWith(a) : addr === a))) return false; }
  const body = mail.text || (mail.attachments ? '(No text in this message.)' : ''); if (!body && !mail.subject) return false;
  const extra = mail.attachments ? `\n\n(${mail.attachments} attachment${mail.attachments === 1 ? '' : 's'} not saved: only the text of a message is kept.)` : '';
  const rec = noteRecord({ title: mail.subject || body.split('\n')[0].slice(0, 80), text: `${mail.from ? `From: ${mail.from}\n\n` : ''}${body.slice(0, 200_000)}${extra}`, tags: ['email'], source: 'email' });
  const r = store.applyChanges(row.user_id, [{ cid: `mail-${rec.id}`, coll: 'notes', id: rec.id, baseRev: 0, deleted: false, data: rec }])[0];
  if (r.status !== 'ok') return false;
  fireHooks(store, row.user_id, { notes: [{ id: rec.id, title: rec.title, deleted: false }] });
  return true;
}

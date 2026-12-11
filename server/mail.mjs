// A small SMTP client (built-in modules only) for scheduled backup emails (I07). Supports implicit TLS, STARTTLS and plain (for local relays).
import net from 'node:net';
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';

export function mailConfig(env = process.env) {
  if (!env.SMTP_HOST || !env.SMTP_FROM) return null;
  const secure = ['tls', 'starttls', 'none'].includes(env.SMTP_SECURE) ? env.SMTP_SECURE : 'starttls';
  return { host: env.SMTP_HOST, port: Number(env.SMTP_PORT) || (secure === 'tls' ? 465 : 587), secure, user: env.SMTP_USER || '', pass: env.SMTP_PASS || '', from: env.SMTP_FROM };
}
const clean = (s) => String(s).replace(/[\r\n]+/g, ' ').slice(0, 300);
export const validAddress = (a) => typeof a === 'string' && a.length <= 254 && /^[^\s@<>()",;:\\]+@[^\s@<>()",;:\\]+\.[^\s@<>()",;:\\]+$/.test(a);

/** Builds the message. The text part and each attachment are base64, so nothing in them can end the message early. */
export function buildMessage({ from, to, subject, text, attachments = [] }) {
  const b = 'mrg-' + randomBytes(12).toString('hex');
  const wrap = (buf) => Buffer.from(buf).toString('base64').replace(/(.{76})/g, '$1\r\n');
  const head = [`From: ${clean(from)}`, `To: ${clean(to)}`, `Subject: =?UTF-8?B?${Buffer.from(clean(subject)).toString('base64')}?=`, `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${b}"`, ''];
  const parts = [`--${b}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', wrap(Buffer.from(text))];
  for (const a of attachments) parts.push(`--${b}`, `Content-Type: ${a.type || 'application/octet-stream'}; name="${clean(a.name)}"`, 'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${clean(a.name)}"`, '', wrap(a.data));
  parts.push(`--${b}--`, '');
  return head.concat(parts).join('\r\n');
}

/** Sends one message. Rejects with a short message that is safe to show. */
export function sendMail(cfg, msg, timeoutMs = 30_000) {
  return new Promise((resolve, reject) => {
    if (!cfg) return reject(new Error('Email is not set up on this server.'));
    if (!validAddress(msg.to)) return reject(new Error('That is not an email address.'));
    let sock; let buf = ''; let waiting = null; let done = false;
    const fail = (m) => { if (done) return; done = true; try { sock?.destroy(); } catch { /* closed */ } reject(new Error(m)); };
    const timer = setTimeout(() => fail('The mail server did not answer in time.'), timeoutMs);
    const finish = () => { if (done) return; done = true; clearTimeout(timer); try { sock.end(); } catch { /* closed */ } resolve(); };
    const attach = (s) => { sock = s; s.setEncoding('utf8'); s.on('data', (d) => { buf += d; pump(); }); s.on('error', () => fail('Could not reach the mail server.')); s.on('close', () => { if (!done) fail('The mail server closed the connection.'); }); };
    const pump = () => { for (;;) { const m = /^(?:.*\r?\n)*?(\d{3}) [^\r\n]*\r?\n/.exec(buf); if (!m) return; const reply = buf.slice(0, m[0].length); buf = buf.slice(m[0].length); const w = waiting; waiting = null; w?.({ code: Number(m[1]), text: reply }); } };
    const read = () => new Promise((r) => { waiting = r; pump(); });
    const send = (line) => sock.write(line + '\r\n');
    const cmd = async (line, ok) => { send(line); const r = await read(); if (!ok.includes(r.code)) throw new Error(`The mail server refused: ${r.text.trim().slice(0, 120)}`); return r; };
    (async () => {
      await new Promise((res, rej) => {
        const onConnect = () => res();
        if (cfg.secure === 'tls') { const s = tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host }, onConnect); s.on('error', () => rej(new Error('Could not reach the mail server.'))); attach(s); }
        else { const s = net.connect({ host: cfg.host, port: cfg.port }, onConnect); s.on('error', () => rej(new Error('Could not reach the mail server.'))); attach(s); }
      });
      let r = await read(); if (r.code !== 220) throw new Error('The mail server did not greet us.');
      const hello = async () => cmd('EHLO marginalia.local', [250]);
      let caps = (await hello()).text;
      if (cfg.secure === 'starttls') {
        if (!/STARTTLS/i.test(caps)) throw new Error('The mail server does not offer a secure connection.');
        await cmd('STARTTLS', [220]);
        const plain = sock; plain.removeAllListeners('data'); plain.removeAllListeners('close'); buf = '';
        const s = tls.connect({ socket: plain, servername: cfg.host }); await new Promise((res, rej) => { s.once('secureConnect', res); s.once('error', () => rej(new Error('The secure connection failed.'))); });
        attach(s); caps = (await hello()).text;
      }
      if (cfg.user) {
        if (cfg.secure === 'none' && !/^(127\.|localhost$|::1$)/.test(cfg.host)) throw new Error('Refusing to send a password without encryption.');
        await cmd('AUTH PLAIN ' + Buffer.from(`\0${cfg.user}\0${cfg.pass}`).toString('base64'), [235]);
      }
      await cmd(`MAIL FROM:<${clean(cfg.from).replace(/^.*<|>.*$/g, '')}>`, [250]);
      await cmd(`RCPT TO:<${msg.to}>`, [250, 251]);
      await cmd('DATA', [354]);
      const body = buildMessage({ ...msg, from: cfg.from }).replace(/^\./gm, '..');
      send(body + '\r\n.'); r = await read(); if (r.code !== 250) throw new Error(`The mail server did not accept the message: ${r.text.trim().slice(0, 120)}`);
      try { send('QUIT'); } catch { /* closed */ }
      finish();
    })().catch((e) => fail(e.message));
  });
}

// Backups the operator and the people on this server can switch on. Nothing here reads note text: encrypted accounts hold ciphertext,
// and the email backup is only offered for encrypted accounts, so a mailbox never receives readable notes.
import { mkdirSync, readdirSync, rmSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { sendMail } from './mail.mjs';

export const EMAIL_BACKUP_MAX = 18 * 1024 * 1024; // bytes of attachment per email

export function backupConfig(env = process.env) {
  const dir = env.BACKUP_DIR || null; const dav = env.BACKUP_WEBDAV_URL || null;
  if (!dir && !dav) return null;
  if (dav && !/^https?:\/\//i.test(dav)) throw new Error('BACKUP_WEBDAV_URL must start with http:// or https://');
  return { dir, dav, user: env.BACKUP_WEBDAV_USER || '', pass: env.BACKUP_WEBDAV_PASS || '', everyHours: Math.max(1, Number(env.BACKUP_EVERY_HOURS) || 24), keep: Math.max(1, Number(env.BACKUP_KEEP) || 7) };
}
const stamp = (t) => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

/** Operator backup of the whole database: a consistent snapshot, compressed, kept in a folder (newest few) and/or put on a WebDAV server. */
export async function runServerBackup(cfg, store, now = Date.now(), fetchImpl = fetch) {
  const tmp = mkdtempSync(join(tmpdir(), 'mrg-bk-')); const file = join(tmp, 'snap.sqlite');
  try {
    store.snapshotTo(file);
    const gz = gzipSync(readFileSync(file)); const name = `notecary-${stamp(now)}.sqlite.gz`; const done = [];
    if (cfg.dir) {
      mkdirSync(cfg.dir, { recursive: true }); writeFileSync(join(cfg.dir, name), gz, { mode: 0o600 });
      const old = readdirSync(cfg.dir).filter((f) => /^(?:notecary|marginalia)-\d{8}T\d{6}Z\.sqlite\.gz$/.test(f)).sort().reverse().slice(cfg.keep);
      for (const f of old) rmSync(join(cfg.dir, f), { force: true });
      done.push('folder');
    }
    if (cfg.dav) {
      const res = await fetchImpl(cfg.dav.replace(/\/?$/, '/') + name, { method: 'PUT', headers: { 'content-type': 'application/gzip', ...(cfg.user ? { authorization: 'Basic ' + Buffer.from(`${cfg.user}:${cfg.pass}`).toString('base64') } : {}) }, body: gz });
      if (!res.ok) throw new Error(`WebDAV answered ${res.status}`);
      done.push('webdav');
    }
    return { name, bytes: gz.length, done };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** One person's backup: their records exactly as stored (sealed) and their attachments as far as the email size allows. */
export function userBackup(store, userId) {
  const data = store.exportAll(userId); const kept = []; let size = 0; const skipped = [];
  for (const b of data.blobs) { if (size + b.size > EMAIL_BACKUP_MAX * 0.6) { skipped.push(b.hash); continue; } const bytes = store.getBlob(userId, b.hash); if (bytes) { kept.push({ hash: b.hash, size: b.size, b64: Buffer.from(bytes).toString('base64') }); size += b.size; } }
  return { ...data, blobs: kept, blobsSkipped: skipped.length, blobsNote: skipped.length ? `${skipped.length} attachment(s) were too large for email and are not included. Download a full export from the app.` : undefined };
}

/** Emails one person their backup. Only for accounts with end-to-end encryption on. */
export async function sendUserBackup(store, mail, userId, email, now = Date.now(), send = sendMail) {
  if (!store.encOf(userId)) throw new Error('Turn on end-to-end encryption first. Backups are only emailed when they are sealed.');
  const gz = gzipSync(Buffer.from(JSON.stringify(userBackup(store, userId))));
  if (gz.length > EMAIL_BACKUP_MAX) throw new Error('Your backup is too big to email. Use "Download everything the server holds" in the app.');
  await send(mail, { to: email, subject: 'Your Notecary backup', text: 'This is your scheduled Notecary backup. Everything in it is encrypted with your passphrase; this server and your mailbox cannot read it. Keep it somewhere safe. To restore it on a server you run, use: node server/restore-backup.mjs <your account email> <file>.\n', attachments: [{ name: `notecary-backup-${stamp(now)}.json.gz`, type: 'application/gzip', data: gz }] });
  return gz.length;
}

/** Starts the hourly check. Returns a function that stops it. */
export function startBackups({ store, serverCfg, mail, log = console.log, every = 3_600_000 }) {
  let lastServer = 0; let running = false;
  const tick = async () => {
    if (running) return; running = true;
    try {
      const now = Date.now();
      if (serverCfg && now - lastServer >= serverCfg.everyHours * 3_600_000) { lastServer = now; try { const r = await runServerBackup(serverCfg, store, now); log(`Backup written (${r.done.join(', ')}): ${r.name}, ${r.bytes} bytes`); } catch (e) { log(`Backup failed: ${e.message}`); } }
      if (mail) for (const d of store.dueBackups(now)) { try { await sendUserBackup(store, mail, d.userId, d.email, now); store.markBackup(d.userId, now, null); } catch (e) { store.markBackup(d.userId, now, String(e.message).slice(0, 200)); } }
    } finally { running = false; }
  };
  const t = setInterval(() => void tick(), every); t.unref?.(); void tick();
  return () => clearInterval(t);
}

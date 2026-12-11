// npm run server  ->  http://localhost:8787 (app and API on one origin)
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { SqliteStore } from './store.mjs';
import { createApp } from './app.mjs';
import { mailConfig } from './mail.mjs';
import { inboundConfig, startInbound, deliverMail } from './inbound.mjs';
import { runPush } from './webpush.mjs';
import { backupConfig, startBackups } from './backup.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 8787);
const dbPath = process.env.SYNC_DB ?? join(root, 'server', 'data', 'sync.sqlite');
if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
const store = new SqliteStore(dbPath);
const mail = mailConfig(); const serverCfg = backupConfig();
const inbound = inboundConfig();
const server = createApp({ store, distDir: join(root, 'dist'), mail, publishHosts: (process.env.PUBLISH_DOMAINS ?? '').split(','), inbound });
const pushTimer = setInterval(() => { runPush(store, { subject: process.env.PUBLIC_ORIGIN ? process.env.PUBLIC_ORIGIN : 'mailto:admin@localhost' }).catch(() => {}); }, 30_000); pushTimer.unref();
const mailServer = inbound ? startInbound({ ...inbound, knows: (a) => !!store.userForAlias(a), deliver: (a, m, f) => deliverMail(store, a, m, f) }) : null;
const stopBackups = (mail || serverCfg) ? startBackups({ store, serverCfg, mail }) : () => {};
server.listen(port, process.env.HOST ?? '127.0.0.1', () => console.log(`Marginalia sync server on http://${process.env.HOST ?? '127.0.0.1'}:${port} (data: ${dbPath})`));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stopBackups(); mailServer?.close(); server.close(); store.close(); process.exit(0); });

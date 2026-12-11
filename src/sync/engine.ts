// The sync engine: pushes this device's dirty records, pulls everything newer, and merges.
// Transport is plain `fetch` to the same origin (`/api/sync`); all decisions are in merge.ts.
import type { Repo, SyncColl } from '../data/repo';
import type { Note, Notebook } from '../domain/types';
import type { Canvas } from '../domain/canvas';
import { cleanNote, cleanNotebook, cleanFileRec, cleanCanvasRec, cleanPropDefRec, cleanQueryRec, cleanCardRec, cleanReviewRec, type FileRec } from './clean';
import { writeZip, ZIP_LIMITS } from '../domain/zip';
import { createBundle, unlockBundle, rewrapPassphrase, rewrapRecovery, type Bundle, encryptRecord, decryptRecord, encryptBlob, decryptBlob, sha256Hex, WrongKey, isEnvelope, type DeviceKey } from './crypto';
import { canon, mergeNote, mergeNotebook, mergeFlat, mergeCard, mergeCanvas, type ActivityItem } from './merge';

/** What this run changed locally. `kinds` lists every collection touched, so the app knows what to reload. */
export interface Applied { notes: string[]; notebooks: string[]; kinds: SyncColl[] }
export interface SyncDeps {
  repo: Repo;
  fetch: typeof fetch;
  base?: string;                 // '' for same origin
  newId: () => string;
  now?: () => number;
  onApplied?: (a: Applied) => void;
}
export interface SyncReport { pushed: number; pulled: number; conflicts: number; rounds: number }
export class SyncError extends Error {
  constructor(message: string, public kind: 'auth' | 'network' | 'server' | 'rate' | 'locked') { super(message); }
}

interface RemoteChange { coll: SyncColl; id: string; rev: number; deleted: boolean; data: unknown; space?: string }
const ACTIVITY_CAP = 200;

export async function readActivity(repo: Repo): Promise<ActivityItem[]> { return (await repo.sync.get<ActivityItem[]>('activity')) ?? []; }
async function addActivity(deps: SyncDeps, items: Omit<ActivityItem, 'id' | 'at'>[]) {
  if (!items.length) return;
  const now = (deps.now ?? Date.now)();
  const cur = await readActivity(deps.repo);
  await deps.repo.sync.set('activity', [...items.map((i) => ({ ...i, id: deps.newId(), at: now })), ...cur].slice(0, ACTIVITY_CAP));
}

async function call(deps: SyncDeps, path: string, token: string | null, body: unknown) {
  let res: Response;
  try {
    res = await deps.fetch(`${deps.base ?? ''}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  } catch { throw new SyncError('Could not reach the sync server.', 'network'); }
  let json: Record<string, unknown> = {};
  try { json = await res.json(); } catch { /* not json */ }
  if (res.status === 401 && path === '/api/sync') throw new SyncError('Signed out: please sign in again.', 'auth');
  if (res.status === 409 && json.code === 'encrypted') throw new SyncError('This account is end-to-end encrypted. Enter your passphrase on this device to continue syncing.', 'locked');
  if (res.status === 429) throw new SyncError(String(json.error ?? 'Too many requests.'), 'rate');
  if (res.status === 404 && !json.error) throw new SyncError('There is no sync server at this address. Start it with “npm run server” and open the app from there.', 'server');
  if (!res.ok) throw new SyncError(String(json.error ?? `Server error (${res.status}).`), res.status >= 500 ? 'server' : 'auth');
  return json;
}

/** What the server asks for after a correct password when two-step sign-in is on. */
export interface MfaChallenge { ticket: string; methods: { totp: boolean; passkey: boolean; recovery: boolean }; passkey: { challenge: string; rpId: string; allowCredentials: string[] } | null }
export async function signIn(deps: SyncDeps, mode: 'login' | 'register', email: string, password: string): Promise<MfaChallenge | null> {
  const j = await call(deps, mode === 'register' ? '/api/register' : '/api/login', null, { email, password });
  if (j.mfa) return { ticket: String(j.ticket), methods: j.methods as MfaChallenge['methods'], passkey: (j.passkey as MfaChallenge['passkey']) ?? null };
  await finishSignIn(deps, j); return null;
}
/** Second step: a 6-digit code, a recovery code, or a passkey assertion. */
export async function signInMfa(deps: SyncDeps, ticket: string, proof: { totp: string } | { recovery: string } | { passkey: unknown }) {
  await finishSignIn(deps, await call(deps, '/api/login/mfa', null, { ticket, ...proof }));
}
async function finishSignIn(deps: SyncDeps, j: Record<string, unknown>) {
  // Start from a clean slate for this account: everything on this device is offered to it (merged by id).
  await deps.repo.sync.clearAll();
  await deps.repo.sync.set('account', { email: String(j.email), token: String(j.token), since: (deps.now ?? Date.now)() });
  await deps.repo.sync.set('cursor', 0);
  deps.repo.setSyncOn(true);
  await deps.repo.markAllDirty();
}

// ---- two-step sign-in settings (K03)
export interface MfaStatus { totp: boolean; passkeys: { id: string; name: string; created: number }[]; recoveryLeft: number; recoveryCodes?: string[] | null }
async function authed(deps: SyncDeps, path: string, body: unknown = {}) {
  const acc = await deps.repo.sync.get<{ token: string }>('account'); if (!acc) throw new SyncError('Not signed in to sync.', 'auth');
  return call(deps, path, acc.token, body);
}
export const mfaStatus = async (deps: SyncDeps) => (await authed(deps, '/api/mfa/status')) as unknown as MfaStatus;
export const totpBegin = async (deps: SyncDeps) => (await authed(deps, '/api/mfa/totp/begin')) as { secret: string; uri: string };
export const totpConfirm = async (deps: SyncDeps, code: string) => (await authed(deps, '/api/mfa/totp/confirm', { code })) as unknown as MfaStatus;
export const totpDisable = async (deps: SyncDeps, password: string) => (await authed(deps, '/api/mfa/totp/disable', { password })) as unknown as MfaStatus;
export const newRecoveryCodes = async (deps: SyncDeps, password: string) => ((await authed(deps, '/api/mfa/recovery/new', { password })).recoveryCodes as string[]);
export const passkeyDelete = async (deps: SyncDeps, id: string, password: string) => (await authed(deps, '/api/mfa/passkey/delete', { id, password })) as unknown as MfaStatus;

const bin = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const b64url = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const passkeysSupported = () => typeof navigator !== 'undefined' && !!navigator.credentials && typeof PublicKeyCredential !== 'undefined';
/** Creates a passkey on this device and registers it. Returns the new status (with recovery codes the first time). */
export async function passkeyAdd(deps: SyncDeps, name: string): Promise<MfaStatus> {
  const o = (await authed(deps, '/api/mfa/passkey/begin')) as unknown as { challenge: string; rp: { id: string; name: string }; user: { id: string; name: string; displayName: string }; pubKeyCredParams: PublicKeyCredentialParameters[]; authenticatorSelection: AuthenticatorSelectionCriteria; attestation: AttestationConveyancePreference; excludeCredentials: string[] };
  const cred = (await navigator.credentials.create({ publicKey: { challenge: bin(o.challenge), rp: o.rp, user: { id: new TextEncoder().encode(o.user.id), name: o.user.name, displayName: o.user.displayName }, pubKeyCredParams: o.pubKeyCredParams, authenticatorSelection: o.authenticatorSelection, attestation: o.attestation, excludeCredentials: o.excludeCredentials.map((id) => ({ type: 'public-key' as const, id: bin(id) })), timeout: 60000 } })) as PublicKeyCredential | null;
  if (!cred) throw new SyncError('No passkey was created.', 'auth');
  const r = cred.response as AuthenticatorAttestationResponse;
  return (await authed(deps, '/api/mfa/passkey/finish', { name, credential: { clientDataJSON: b64url(r.clientDataJSON), attestationObject: b64url(r.attestationObject) } })) as unknown as MfaStatus;
}
/** Proves possession of a passkey for the sign-in challenge. */
export async function passkeyAssert(ch: NonNullable<MfaChallenge['passkey']>) {
  const cred = (await navigator.credentials.get({ publicKey: { challenge: bin(ch.challenge), rpId: ch.rpId, allowCredentials: ch.allowCredentials.map((id) => ({ type: 'public-key' as const, id: bin(id) })), userVerification: 'preferred', timeout: 60000 } })) as PublicKeyCredential | null;
  if (!cred) throw new SyncError('No passkey was used.', 'auth');
  const r = cred.response as AuthenticatorAssertionResponse;
  return { id: b64url(cred.rawId), clientDataJSON: b64url(r.clientDataJSON), authenticatorData: b64url(r.authenticatorData), signature: b64url(r.signature) };
}
/** Deletes the account and all its data on the server, then signs out here. Notes on this device are untouched. */
export async function deleteAccount(deps: SyncDeps, password: string) {
  const acc = await deps.repo.sync.get<{ token: string }>('account');
  if (!acc) throw new SyncError('Not signed in to sync.', 'auth');
  await call(deps, '/api/account/delete', acc.token, { password });
  deps.repo.setSyncOn(false);
  await deps.repo.sync.clearAll();
}
/** Turns on end-to-end encryption for the signed-in account. Returns the recovery key, to be shown once. */
export async function enableEncryption(deps: SyncDeps, passphrase: string): Promise<{ recovery: string }> {
  const acc = await deps.repo.sync.get<{ token: string }>('account');
  if (!acc) throw new SyncError('Not signed in to sync.', 'auth');
  await syncOnce(deps); // bring this device fully up to date first, so nothing is left behind unencrypted
  const { bundle, key, recovery } = await createBundle(passphrase);
  await call(deps, '/api/encryption/enable', acc.token, { kid: key.kid, bundle });
  await deps.repo.sync.set('key', key); await deps.repo.sync.set('encOn', true);
  await deps.repo.sync.set('reseal', true);
  await deps.repo.markAllDirty(); // every record goes up again, sealed, replacing the readable copies
  // One run sends at most about 1,800 records; keep going until every record has been re-sent sealed (the last run scrubs the server's file).
  for (let i = 0; i < 40 && (await deps.repo.sync.get<boolean>('reseal')); i++) await syncOnce(deps);
  return { recovery };
}
/** K01: turns encryption off. Needs the passphrase and the account password. Everything is brought up to date first, then sent again readable; the sealed copies on the server are replaced. Returns false when the passphrase is wrong. */
export async function disableEncryption(deps: SyncDeps, passphrase: string, password: string): Promise<boolean> {
  const acc = await deps.repo.sync.get<{ token: string }>('account'); if (!acc) throw new SyncError('Not signed in to sync.', 'auth');
  const j = await call(deps, '/api/encryption/get', acc.token, {}); const e = j.enc as { kid: string; bundle: Bundle } | null;
  if (!e) throw new SyncError('Encryption is not turned on for this account.', 'server');
  const key = await unlockBundle(e.bundle, passphrase, 'passphrase'); if (!key || key.kid !== e.kid) return false;
  await deps.repo.sync.set('key', key); await syncOnce(deps); // this device holds everything, up to date, before the server stops sealing
  await call(deps, '/api/encryption/disable', acc.token, { kid: e.kid, password });
  await resendReadable(deps); return true;
}
/** Another device turned encryption off: once the server confirms it, drop the key here and send our records readable. */
export async function acceptEncryptionOff(deps: SyncDeps): Promise<boolean> {
  const acc = await deps.repo.sync.get<{ token: string }>('account'); if (!acc) throw new SyncError('Not signed in to sync.', 'auth');
  const j = await call(deps, '/api/encryption/get', acc.token, {});
  if (j.enc) return false; // still on: nothing to accept
  await resendReadable(deps); return true;
}
async function resendReadable(deps: SyncDeps) {
  await deps.repo.sync.del('key'); await deps.repo.sync.set('encOn', false); await deps.repo.sync.set('reseal', true);
  await deps.repo.markAllDirty();
  for (let i = 0; i < 40 && (await deps.repo.sync.get<boolean>('reseal')); i++) await syncOnce(deps);
}
/** K01: a new passphrase (same data key, nothing re-encrypted). Needs the current passphrase and the account password. Returns false when the current passphrase is wrong. */
export async function changePassphrase(deps: SyncDeps, current: string, next: string, password: string): Promise<boolean> {
  const acc = await deps.repo.sync.get<{ token: string }>('account'); if (!acc) throw new SyncError('Not signed in to sync.', 'auth');
  const j = await call(deps, '/api/encryption/get', acc.token, {}); const e = j.enc as { kid: string; bundle: Bundle } | null;
  if (!e) throw new SyncError('Encryption is not turned on for this account.', 'server');
  const bundle = await rewrapPassphrase(e.bundle, current, 'passphrase', next); if (!bundle) return false;
  await call(deps, '/api/encryption/rewrap', acc.token, { kid: e.kid, prev: e.bundle, bundle, password }); return true;
}
/** K01: a new recovery key; the old one stops working. Returns the key text, or null when the passphrase is wrong. */
export async function newRecoveryKey(deps: SyncDeps, passphrase: string, password: string): Promise<string | null> {
  const acc = await deps.repo.sync.get<{ token: string }>('account'); if (!acc) throw new SyncError('Not signed in to sync.', 'auth');
  const j = await call(deps, '/api/encryption/get', acc.token, {}); const e = j.enc as { kid: string; bundle: Bundle } | null;
  if (!e) throw new SyncError('Encryption is not turned on for this account.', 'server');
  const r = await rewrapRecovery(e.bundle, passphrase); if (!r) return null;
  await call(deps, '/api/encryption/rewrap', acc.token, { kid: e.kid, prev: e.bundle, bundle: r.bundle, password }); return r.recovery;
}
/** K06: everything the server holds for this account, as one ZIP: records exactly as stored (sealed if the account is encrypted) and each attachment. */
export async function exportServerCopy(deps: SyncDeps, password: string): Promise<{ zip: Uint8Array; skipped: number }> {
  const acc = await deps.repo.sync.get<{ token: string }>('account'); if (!acc) throw new SyncError('Not signed in to sync.', 'auth');
  const data = await call(deps, '/api/account/export', acc.token, { password }) as { blobs: { hash: string; size: number }[]; [k: string]: unknown };
  const entries: { name: string; data: Uint8Array }[] = []; let skipped = 0; let total = 0;
  for (const b of data.blobs) {
    if (b.size > ZIP_LIMITS.entryBytes || total + b.size > ZIP_LIMITS.totalBytes * 0.8) { skipped++; continue; }
    const res = await blobCall(deps, acc.token, 'GET', b.hash); if (!res.ok) { skipped++; continue; }
    const bytes = new Uint8Array(await res.arrayBuffer()); total += bytes.length; entries.push({ name: `attachments/${b.hash}`, data: bytes });
  }
  const meta = { ...data, blobs: data.blobs.map((b) => ({ ...b, included: entries.some((e) => e.name === `attachments/${b.hash}`) })) };
  entries.unshift({ name: 'README.txt', data: new TextEncoder().encode('This is everything the sync server holds for your account.\nserver-copy.json: your records exactly as stored. If end-to-end encryption is on they are sealed and unreadable without your passphrase; the file also holds your wrapped key bundle.\nattachments/: each attachment as stored (sealed if encryption is on).\nTo put it on a server you run: node server/restore-backup.mjs <email> <file>. For readable notes, use the app\'s own backup or Markdown export.\n') });
  entries.splice(1, 0, { name: 'server-copy.json', data: new TextEncoder().encode(JSON.stringify(meta)) });
  return { zip: writeZip(entries), skipped };
}
export interface BackupState { mail: boolean; encrypted: boolean; prefs: { email: string; everyDays: number; lastAt: number; lastError: string | null } | null }
export const backupGet = async (deps: SyncDeps): Promise<BackupState> => { const acc = await deps.repo.sync.get<{ token: string }>('account'); if (!acc) throw new SyncError('Not signed in to sync.', 'auth'); return (await call(deps, '/api/backup/get', acc.token, {})) as unknown as BackupState; };
export async function backupSet(deps: SyncDeps, body: { off: true } | { email: string; everyDays: number }) { const acc = await deps.repo.sync.get<{ token: string }>('account'); if (!acc) throw new SyncError('Not signed in to sync.', 'auth'); await call(deps, '/api/backup/set', acc.token, body); }
export async function backupSend(deps: SyncDeps) { const acc = await deps.repo.sync.get<{ token: string }>('account'); if (!acc) throw new SyncError('Not signed in to sync.', 'auth'); await call(deps, '/api/backup/send', acc.token, {}); }
/** Unlocks this device with the passphrase or the recovery key. Returns false when it is wrong. */
export async function unlockEncryption(deps: SyncDeps, secret: string, kind: 'passphrase' | 'recovery'): Promise<boolean> {
  const acc = await deps.repo.sync.get<{ token: string }>('account');
  if (!acc) throw new SyncError('Not signed in to sync.', 'auth');
  const j = await call(deps, '/api/encryption/get', acc.token, {}); const e = j.enc as { kid: string; bundle: Bundle } | null;
  if (!e) throw new SyncError('Encryption is not turned on for this account.', 'server');
  const key = await unlockBundle(e.bundle, secret, kind);
  if (!key || key.kid !== e.kid) return false;
  await deps.repo.sync.set('key', key); await deps.repo.sync.set('encOn', true);
  return true;
}
export async function signOut(deps: SyncDeps) {
  const acc = await deps.repo.sync.get<{ token: string }>('account');
  if (acc) { try { await call(deps, '/api/logout', acc.token, {}); } catch { /* offline: the token simply expires from our side */ } }
  deps.repo.setSyncOn(false);
  await deps.repo.sync.clearAll();
}

/** The record without fields that change on every merge and carry no user content. */
const stable = (r: unknown) => { if (!r || typeof r !== 'object') return r; const { rev: _r, deviceId: _d, ...rest } = r as Record<string, unknown>; return rest; };
const getLocal = async (repo: Repo, coll: SyncColl, id: string, key: DeviceKey | null): Promise<Rec | undefined> => {
  const r = (await repo.sync.getRec(coll, id)) as Rec | undefined;
  if (!r || coll !== 'files') return r;
  const blob = await repo.sync.blobOf(id);
  if (!blob) return undefined; // no bytes, nothing to offer
  const plain = await sha256Hex(blob);
  if (!key) return { ...r, blobHash: plain };
  // Encrypted: the address is the hash of the ciphertext. The ciphertext is a pure function of the file and the key, so cache it.
  const k = `bm/${key.kid}/${plain}`; let ch = await repo.sync.get<string>(k);
  if (!ch) { ch = (await encryptBlob(key, blob)).hash; await repo.sync.set(k, ch); }
  return { ...r, blobHash: ch };
};
type Rec = Record<string, unknown>;


async function blobCall(deps: SyncDeps, token: string, method: 'GET' | 'PUT', hash: string, body?: Blob, kid?: string, space?: string): Promise<Response> {
  let res: Response;
  try { res = await deps.fetch(`${deps.base ?? ''}/api/blob/${hash}${space ? `?space=${space}` : ''}`, { method, headers: { authorization: `Bearer ${token}`, ...(kid ? { 'x-enc-kid': kid } : {}) }, body }); }
  catch { throw new SyncError('Could not reach the sync server.', 'network'); }
  if (res.status === 401) throw new SyncError('Signed out: please sign in again.', 'auth');
  if (res.status === 409) throw new SyncError('This account is end-to-end encrypted. Enter your passphrase on this device to continue syncing.', 'locked');
  return res;
}

/** Makes sure the server has the bytes of every file we are about to describe to it. Returns the ids it could not upload
 *  for a reason that retrying will not fix (too large, storage full), so those files can be left out of this batch. */
async function uploadBlobs(deps: SyncDeps, token: string, key: DeviceKey | null, files: { id: string; hash: string; scope?: string }[]): Promise<Map<string, string>> {
  const failed = new Map<string, string>();
  if (!files.length) return failed;
  const scopes = [...new Set(files.map((f) => f.scope ?? ''))];
  for (const scope of scopes) { // a picture in a shared notebook is kept with that notebook, not with the uploader
    const group = files.filter((f) => (f.scope ?? '') === scope);
    const mj = await call(deps, '/api/blobs/missing', token, { hashes: [...new Set(group.map((f) => f.hash))], ...(scope ? { space: scope } : {}) });
    const e = mj.enc as { on: boolean; kid?: string } | undefined;
    // never send readable bytes to an encrypted account, and never send ciphertext from a different key
    if (e?.on && (!key || key.kid !== e.kid)) throw new SyncError('This account is end-to-end encrypted. Enter your passphrase on this device to continue syncing.', 'locked');
    if (!e?.on && key) throw new SyncError('The server reports that this account is not encrypted, but this device holds an encryption key. Sync is paused so nothing is sent readable.', 'server');
    const miss = new Set(mj.missing as string[]);
    for (const f of group) {
      if (!miss.has(f.hash)) continue;
      const blob = await deps.repo.sync.blobOf(f.id); if (!blob) continue;
      const res = await blobCall(deps, token, 'PUT', f.hash, key ? new Blob([(await encryptBlob(key, blob)).bytes as BlobPart]) : blob, key?.kid, scope || undefined);
      if (res.ok) { miss.delete(f.hash); continue; }
      failed.set(f.id, res.status === 413 ? 'is too large for this sync server, or the server storage is full' : `was refused by the server (${res.status})`);
    }
  }
  return failed;
}

const MAX_BATCH_BYTES = 8 * 1024 * 1024;
const MAX_RECORD_CHARS = 3_900_000; // the server refuses records of 4 MB
type Dirty = { coll: SyncColl; id: string; n: number };

/** Dirty records, minus those set aside because the server cannot take them and which have not been edited since. */
async function dirtyToSend(repo: Repo): Promise<Dirty[]> {
  const out: Dirty[] = [];
  for (const d of await repo.sync.dirty()) {
    const mark = await repo.sync.get<{ n: number }>(`parked/${d.coll}/${d.id}`);
    if (!mark || mark.n !== d.n) out.push(d); // never parked, or edited since: try again
  }
  return out;
}
/** Records why a record is not being sent, and tells the person once. Editing the record tries again. */
async function park(deps: SyncDeps, d: Dirty, rec: Record<string, unknown> | null | undefined, why: string) {
  const key = `parked/${d.coll}/${d.id}`;
  const had = await deps.repo.sync.get<{ n: number; why: string }>(key);
  await deps.repo.sync.set(key, { n: d.n, why });
  if (!had || had.why !== why) await addActivity(deps, [{ kind: 'skipped', recId: d.id, title: nameOf(d.coll, { id: d.id, ...(rec ?? {}) } as AnyRec), message: `This ${LABEL[d.coll]} ${why}, so it was not synced. Everything else was. Editing it tries again.` }]);
}
const SERVER_ID = /^[0-9A-Za-z_.:-]{3,128}$/;
/** The shared notebook a record belongs to, or '' for the person's own space. Only notes and notebooks can be shared. */
async function scopeOf(repo: Repo, coll: SyncColl, rec: Rec, key: DeviceKey | null): Promise<string> {
  if (coll === 'notebooks') return (rec as unknown as Notebook).spaceId ?? '';
  if (coll === 'files') { const note = (await getLocal(repo, 'notes', (rec as unknown as { noteId: string }).noteId, key)) as unknown as Note | undefined; return note ? scopeOf(repo, 'notes', note as unknown as Rec, key) : ''; }
  if (coll !== 'notes') return '';
  const nb = (rec as unknown as Note).notebookId; if (!nb) return '';
  return ((await getLocal(repo, 'notebooks', nb, key)) as unknown as Notebook | undefined)?.spaceId ?? '';
}

export async function syncOnce(deps: SyncDeps): Promise<SyncReport> {
  const { repo } = deps;
  const acc = await repo.sync.get<{ token: string }>('account');
  if (!acc) throw new SyncError('Not signed in to sync.', 'auth');
  const report: SyncReport = { pushed: 0, pulled: 0, conflicts: 0, rounds: 0 };
  const applied: Applied = { notes: [], notebooks: [], kinds: [] };
  const touch = (coll: SyncColl, id: string) => { if (coll === 'notes') applied.notes.push(id); else if (coll === 'notebooks') applied.notebooks.push(id); if (!applied.kinds.includes(coll)) applied.kinds.push(coll); };
  let cursor = (await repo.sync.get<number>('cursor')) ?? 0;
  const key = (await repo.sync.get<DeviceKey>('key')) ?? null;
  const reseal = (await repo.sync.get<boolean>('reseal')) === true; // after turning encryption on, send every record again even if unchanged

  for (let round = 0; round < 12; round++) {
    report.rounds++;
    // ---- gather what to send
    const sent: { coll: SyncColl; id: string; n: number; json: string; rec: Record<string, unknown> | null; tomb?: boolean; scope?: string }[] = [];
    const changes: Record<string, unknown>[] = [];
    let bytes = 0;
    for (const d of await dirtyToSend(repo)) {
      if (sent.length >= 150 || (sent.length > 0 && bytes > MAX_BATCH_BYTES)) break;
      let base = await repo.sync.base(d.coll, d.id);
      const rec = await getLocal(repo, d.coll, d.id, key);
      // One record the server would refuse must not stop everything else: set it aside, say so, carry on.
      if (!SERVER_ID.test(d.id)) { await park(deps, d, rec, 'has an id the sync server does not accept'); continue; }
      if (rec && JSON.stringify(rec).length > MAX_RECORD_CHARS) { await park(deps, d, rec, 'is too large to sync'); continue; }
      bytes += rec ? JSON.stringify(rec).length : 100;
      // Which shared notebook (if any) the record belongs to now, and where the server last saw it.
      const cur = rec ? await scopeOf(repo, d.coll, rec, key) : (base?.scope ?? '');
      const was = base?.scope ?? '';
      if (rec && base && !base.deleted && was !== cur) { // moved between "mine" and a shared notebook: remove it from the old place, add it to the new one
        changes.push({ cid: deps.newId(), coll: d.coll, id: d.id, baseRev: base.rev, deleted: true, ...(was ? { space: was } : {}) });
        sent.push({ ...d, json: 'moved', rec: null, tomb: true });
        base = undefined;
        if (d.coll === 'notes') for (const fid of await deps.repo.fileIdsOfNote(d.id)) await deps.repo.sync.dirtyForce('files', fid); // its pictures and files move with it
      }
      if (!rec) {
        if (!base || base.deleted) { await repo.sync.clearDirty(d.coll, d.id, d.n); continue; } // never synced, or already deleted
        changes.push({ cid: deps.newId(), coll: d.coll, id: d.id, baseRev: base.rev, deleted: true, ...(cur ? { space: cur } : {}) });
        sent.push({ ...d, json: 'deleted', rec: null, scope: cur });
      } else {
        if (!reseal && base && !base.deleted && canon(stable(base.data)) === canon(stable(rec))) { await repo.sync.clearDirty(d.coll, d.id, d.n); continue; } // nothing really changed
        changes.push({ cid: deps.newId(), coll: d.coll, id: d.id, baseRev: base?.rev ?? 0, deleted: false, data: key ? await encryptRecord(key, d.coll, d.id, rec) : rec, ...(cur ? { space: cur } : {}) });
        sent.push({ ...d, json: canon(rec), rec, scope: cur });
      }
    }
    const failed = await uploadBlobs(deps, acc.token, key, sent.filter((x) => x.coll === 'files' && x.rec).map((x) => ({ id: x.id, hash: (x.rec as unknown as { blobHash: string }).blobHash, scope: x.scope })));
    for (let i = sent.length - 1; i >= 0; i--) {
      const why = failed.get(sent[i].id);
      if (sent[i].coll === 'files' && why && !sent[i].tomb) { await park(deps, sent[i], sent[i].rec, why); sent.splice(i, 1); changes.splice(i, 1); }
    }
    const res = await call(deps, '/api/sync', acc.token, { cursor, changes });
    const results = (res.results as { cid: string; status: string; rev: number; current?: { rev: number; deleted: boolean; data: unknown } | null }[]) ?? [];
    // The server says whether this account is encrypted. A device without the matching key must stop here, before touching anything.
    const encState = res.enc as { on: boolean; kid?: string } | undefined;
    await repo.sync.set('encOn', !!encState?.on);
    if (encState?.on && (!key || key.kid !== encState.kid)) throw new SyncError(key ? 'The encryption key for this account changed. Enter your passphrase again to continue.' : 'This account is end-to-end encrypted. Enter your passphrase on this device to continue syncing.', 'locked');
    if (!encState?.on && key) throw new SyncError('The server reports that this account is not encrypted, but this device holds an encryption key. Sync is paused so nothing is sent readable.', 'server');
    const openRemote = async (c: RemoteChange): Promise<RemoteChange> => {
      if (c.deleted) return c;
      if (!key) return isEnvelope(c.data) ? { ...c, data: null } : c; // sealed leftovers from before encryption was turned off are not readable here
      if (!isEnvelope(c.data)) return { ...c, data: null }; // readable data in an encrypted account is not trusted
      try { return { ...c, data: await decryptRecord(key, c.coll, c.id, c.data) }; }
      catch (e) { if (e instanceof WrongKey) throw new SyncError('The encryption key for this account changed. Enter your passphrase again to continue.', 'locked'); throw e; }
    };
    const remote: RemoteChange[] = await Promise.all(((res.changes as RemoteChange[]) ?? []).map(openRemote));

    // ---- results of our pushes
    let skipped = false;
    for (let i = 0; i < results.length; i++) {
      const r = results[i]; const s = sent[i];
      if (s.tomb) { await repo.sync.del(`base/${s.coll}/${s.id}`); continue; } // the old copy is gone, or was not ours to remove; either way the new place starts fresh
      if (r.status === 'forbidden' || r.status === 'encrypted') {
        const why = r.status === 'encrypted' ? 'is in a shared notebook, which an end-to-end encrypted account cannot use' : 'is in a shared notebook where you can only read';
        await park(deps, s, s.rec, why); continue;
      }
      if (r.status === 'ok') {
        report.pushed++;
        await repo.sync.setBase(s.coll, s.id, { rev: r.rev, deleted: s.rec === null, data: s.rec, ...(s.scope ? { scope: s.scope } : {}) }); // exactly what the server now holds
        await repo.sync.clearDirty(s.coll, s.id, s.n); await repo.sync.del(`parked/${s.coll}/${s.id}`);
      } else if (r.current?.deleted && s.rec && changes[i].baseRev === 0 && !(await repo.sync.base(s.coll, s.id))) {
        // We never knew this record in this place, and the server holds only the tombstone left by an earlier move out of it.
        // That is not a conflict: remember the tombstone's revision and send the record again, which the next round does.
        await repo.sync.setBase(s.coll, s.id, { rev: r.current.rev, deleted: true, data: null, ...(s.scope ? { scope: s.scope } : {}) });
      } else if (r.current) {
        remote.push(await openRemote({ coll: s.coll, id: s.id, rev: r.current.rev, deleted: r.current.deleted, data: r.current.data, ...(s.scope ? { space: s.scope } : {}) }));
      } else {
        await repo.sync.del(`base/${s.coll}/${s.id}`); // the server has no such record: push it as new next round
      }
    }

    // ---- merge what the server has
    // Pulled changes arrive in server order, which already puts a move's removal before its new copy; do not reorder them by revision (revisions of different places are unrelated).
    for (const c of remote) {
      const done = await processRemote(deps, c, touch, report, acc.token, key);
      if (!done) skipped = true;
    }
    if (!skipped) { cursor = Math.max(cursor, Number(res.cursor ?? cursor)); await repo.sync.set('cursor', cursor); }
    if (skipped) continue;
    const more = res.more === true; const stillDirty = (await dirtyToSend(repo)).length > 0;
    if (!more && !stillDirty) break;
  }
  if (reseal && (await dirtyToSend(repo)).length === 0) {
    await repo.sync.del('reseal');
    try { await call(deps, '/api/encryption/scrub', acc.token, {}); } catch { /* it will be tried again by the next enable; harmless */ } // every record is sealed now: wipe the readable leftovers
  }
  if (applied.kinds.length) deps.onApplied?.(applied);
  await repo.sync.set('lastSync', (deps.now ?? Date.now)());
  return report;
}

/** Returns false when the record changed locally while we were working on it; the caller retries. */
type AnyRec = Record<string, unknown> & { id: string };
const LABEL: Record<SyncColl, string> = { notes: 'note', notebooks: 'notebook', canvases: 'canvas', propdefs: 'property', queries: 'smart folder', cards: 'flashcard', revlog: 'review', files: 'attachment' };
const cleanFor = (coll: SyncColl, d: unknown): AnyRec | null => {
  switch (coll) {
    case 'notes': return cleanNote(d) as unknown as AnyRec | null;
    case 'notebooks': return cleanNotebook(d) as unknown as AnyRec | null;
    case 'canvases': return cleanCanvasRec(d) as unknown as AnyRec | null;
    case 'propdefs': return cleanPropDefRec(d) as unknown as AnyRec | null;
    case 'queries': return cleanQueryRec(d) as unknown as AnyRec | null;
    case 'cards': return cleanCardRec(d) as unknown as AnyRec | null;
    case 'revlog': return cleanReviewRec(d) as unknown as AnyRec | null;
    case 'files': return cleanFileRec(d) as unknown as AnyRec | null;
  }
};
const nameOf = (coll: SyncColl, r: AnyRec): string => String(r.title ?? r.name ?? r.label ?? r.query ?? LABEL[coll]) || LABEL[coll];

async function processRemote(deps: SyncDeps, c: RemoteChange, touch: (c: SyncColl, id: string) => void, report: SyncReport, token: string, key: DeviceKey | null): Promise<boolean> {
  const { repo } = deps;
  const base0 = await repo.sync.base(c.coll, c.id);
  if (c.deleted && base0 && (base0.scope ?? '') !== (c.space ?? '')) return true; // the echo of our own move out of that place: the record lives where we last put it
  const base = base0 && (base0.scope ?? '') === (c.space ?? '') ? base0 : undefined; // a record from another place starts from nothing, whatever revision it had before
  if (base && base.rev >= c.rev) return true; // already known (our own push, or seen before)
  const n = await repo.sync.dirtyN(c.coll, c.id);
  const local = (await getLocal(repo, c.coll, c.id, key)) as AnyRec | undefined;
  const clean = c.deleted ? null : cleanFor(c.coll, c.data);
  if (clean && c.coll === 'notebooks') { if (c.space) (clean as unknown as Notebook).spaceId = c.space; else delete (clean as unknown as Notebook).spaceId; }
  let blob: Blob | undefined; let gone = false;
  /** Attachments: fetch the bytes before the record is written, so a record never exists without its file. */
  const needBlob = async (): Promise<boolean> => {
    if (c.coll !== 'files' || !clean) return true;
    const hash = (clean as unknown as FileRec).blobHash;
    if (local && (local as { blobHash?: string }).blobHash === hash) return true;
    const res = await blobCall(deps, token, 'GET', hash, undefined, undefined, c.space);
    if (res.status === 404) { gone = true; return true; } // the server no longer has the bytes: give up on this record
    if (!res.ok) return false;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if ((await sha256Hex(bytes)) !== hash) return false;
    const mime = (clean as unknown as FileRec).mime;
    if (key) { const plain = await decryptBlob(key, bytes, mime); if (!plain) { gone = true; return true; } blob = plain; }
    else blob = new Blob([bytes as BlobPart], { type: mime });
    return true;
  };
  const stripped = (r: AnyRec | null): AnyRec | null => { if (!r || c.coll !== 'files') return r; const { blobHash: _h, ...m } = r; return m; };
  const write = async (rec: AnyRec | null) => repo.sync.applyRec(c.coll, c.id, stripped(rec), n, blob);
  const setBase = (deleted: boolean) => repo.sync.setBase(c.coll, c.id, { rev: c.rev, deleted, data: c.deleted ? null : (clean ?? null), ...(c.space ? { scope: c.space } : {}) });

  if (!c.deleted && !clean) { await repo.sync.setBase(c.coll, c.id, { rev: c.rev, deleted: false, data: null, ...(c.space ? { scope: c.space } : {}) }); return true; } // unusable record: remember we saw it
  if (!(await needBlob())) return false; // retry next time; the cursor does not move past it
  if (gone) { // remember we saw it so the cursor can move on, and say so
    await repo.sync.setBase(c.coll, c.id, { rev: c.rev, deleted: false, data: null });
    await addActivity(deps, [{ kind: 'skipped', recId: c.id, title: nameOf(c.coll, clean!), message: 'The file for this attachment is no longer on the sync server, so it was not copied here. Attach it again from the device that has it.' }]);
    return true;
  }
  report.pulled++;

  // A note from another device gets a revision above ours, so every part of the app sees it as newer.
  const bumped = clean && c.coll === 'notes' ? ({ ...clean, rev: Math.max((local as unknown as Note | undefined)?.rev ?? 0, (clean as unknown as Note).rev) + 1 } as AnyRec) : clean;
  if (n === null) { // nothing changed here: take the server's version as is
    if (!(await write(bumped))) return false;
    await setBase(c.deleted); touch(c.coll, c.id); return true;
  }
  // this device has unsynced changes to the same record
  if (c.deleted) {
    if (local) { // edit beats delete: keep ours and push it back
      await setBase(true); report.conflicts++;
      await addActivity(deps, [{ kind: 'delete-vs-edit', recId: c.id, title: nameOf(c.coll, local), message: `This ${LABEL[c.coll]} was deleted on another device but changed here. Kept your version.` }]);
      return true;
    }
    await setBase(true); await repo.sync.clearDirty(c.coll, c.id, n); return true; // both deleted
  }
  if (!local) { // deleted here, edited elsewhere: edit wins
    if (!(await write(bumped))) return false;
    await setBase(false); await repo.sync.clearDirty(c.coll, c.id, n); touch(c.coll, c.id); report.conflicts++;
    await addActivity(deps, [{ kind: 'delete-vs-edit', recId: c.id, title: nameOf(c.coll, clean!), message: `This ${LABEL[c.coll]} was deleted here but changed on another device. Kept the changed version.` }]);
    return true;
  }
  const baseData = base && !base.deleted ? base.data : null;
  const cleanBase = baseData ? cleanFor(c.coll, baseData) : null;
  if (c.coll === 'notes') {
    const m = mergeNote(cleanBase as unknown as Note | null, local as unknown as Note, clean as unknown as Note, deps.newId);
    if (!(await write(m.merged as unknown as AnyRec))) return false;
    if (m.copy) { await repo.sync.applyRec('notes', m.copy.id, m.copy, null); await repo.sync.dirtyForce('notes', m.copy.id); touch('notes', m.copy.id); }
    await setBase(false); touch('notes', c.id); report.conflicts += m.activity.length ? 1 : 0;
    await addActivity(deps, m.activity);
    return true;
  }
  let merged: AnyRec; let activity: Omit<ActivityItem, 'id' | 'at'>[] = [];
  const lab = nameOf(c.coll, local);
  if (c.coll === 'notebooks') { const m = mergeNotebook(cleanBase as unknown as Notebook | null, local as unknown as Notebook, clean as unknown as Notebook); merged = m.merged as unknown as AnyRec; activity = m.activity; }
  else if (c.coll === 'canvases') { const m = mergeCanvas(cleanBase as unknown as Canvas | null, local as unknown as Canvas, clean as unknown as Canvas); merged = m.merged as unknown as AnyRec; activity = m.activity; }
  else if (c.coll === 'cards') merged = mergeCard(local as unknown as { last: number; reps: number }, clean as unknown as { last: number; reps: number }) as unknown as AnyRec;
  else if (c.coll === 'revlog') merged = clean!; // reviews never change after they are written
  else { const m = mergeFlat(cleanBase, local, clean!, lab, LABEL[c.coll]); merged = m.merged; activity = m.activity; }
  if (!(await write(merged))) return false;
  await setBase(false); touch(c.coll, c.id); report.conflicts += activity.length ? 1 : 0;
  await addActivity(deps, activity);
  return true;
}

/* ---------------------------------------------------------------- share links (H01, H06) */
export interface ShareRow { id: string; password: boolean; views: number; created: number; updated: number; size: number }
export const shareCreate = async (deps: SyncDeps, ct: string, pw?: unknown, verifier?: string) => (await authed(deps, '/api/share/create', { ct, ...(pw ? { pw, verifier } : {}) })).id as string;
export const shareUpdate = async (deps: SyncDeps, id: string, ct: string, verifier?: string) => { await authed(deps, '/api/share/update', { id, ct, verifier }); };
export const shareDelete = async (deps: SyncDeps, id: string) => { await authed(deps, '/api/share/delete', { id }); };
export const shareList = async (deps: SyncDeps) => (await authed(deps, '/api/share/list')).shares as ShareRow[];

/* ---------------------------------------------------------------- shared notebooks (H05, H04) */
export interface SpaceRow { id: string; name: string; role: 'owner' | 'edit' | 'view'; members: number }
export interface MemberRow { user: string; email: string | null; role: 'owner' | 'edit' | 'view'; joined: number }
export const spacesList = async (deps: SyncDeps) => (await authed(deps, '/api/spaces/list')).spaces as SpaceRow[];
export const spaceCreate = async (deps: SyncDeps, name: string) => (await authed(deps, '/api/spaces/create', { name })).id as string;
export const spaceInvite = async (deps: SyncDeps, id: string, role: 'view' | 'edit', days = 7, uses = 1) => (await authed(deps, '/api/spaces/invite', { id, role, days, uses })).token as string;
export const spaceJoin = async (deps: SyncDeps, token: string) => (await authed(deps, '/api/spaces/join', { token })) as unknown as { id: string; name: string; role: SpaceRow['role'] };
export const spacePresence = async (deps: SyncDeps, id: string, note: string | null) => (await authed(deps, '/api/spaces/presence', { id, note })).here as number;
export const spaceInviteMany = async (deps: SyncDeps, id: string, role: 'view' | 'edit', days: number, count: number) => (await authed(deps, '/api/spaces/invite', { id, role, days, uses: 1, count })).tokens as string[];
export const publishOriginGet = async (deps: SyncDeps): Promise<string | null> => { try { const r = await deps.fetch(`${deps.base ?? ''}/api/health`); const j = await r.json() as { publish?: string }; return typeof j.publish === 'string' && /^https:\/\/[a-z0-9.-]+$/i.test(j.publish) ? j.publish : null; } catch { return null; } };
export const spaceMembers = async (deps: SyncDeps, id: string) => (await authed(deps, '/api/spaces/members', { id })).members as MemberRow[];
export const spaceSetRole = async (deps: SyncDeps, id: string, user: string, role: 'view' | 'edit') => { await authed(deps, '/api/spaces/role', { id, user, role }); };
export const spaceRemove = async (deps: SyncDeps, id: string, user: string) => { await authed(deps, '/api/spaces/remove', { id, user }); };
export const spaceLeave = async (deps: SyncDeps, id: string) => { await authed(deps, '/api/spaces/leave', { id }); };
export const spaceDelete = async (deps: SyncDeps, id: string) => { await authed(deps, '/api/spaces/delete', { id }); };

/** Notebooks marked as shared whose space no longer lists this person (removed, left, or deleted) go back to being their own copies. */
export async function reconcileSpaces(deps: SyncDeps, spaces: SpaceRow[]): Promise<string[]> {
  const live = new Set(spaces.map((s) => s.id)); const changed: string[] = [];
  const notes = await deps.repo.allNotes();
  for (const nb of await deps.repo.allNotebooks()) {
    if (!nb.spaceId || live.has(nb.spaceId)) continue;
    const { spaceId: _gone, ...rest } = nb;
    await deps.repo.putNotebook({ ...rest, updatedAt: (deps.now ?? Date.now)() } as Notebook);
    for (const n of notes) if (n.notebookId === nb.id) await deps.repo.sync.dirtyForce('notes', n.id);
    changed.push(nb.id);
  }
  return changed;
}

/* ---------------------------------------------------------------- connections: API tokens, email-in, webhooks (J02, J06) */
export interface TokenRow { id: string; name: string; scope: 'inbox' | 'read' | 'write'; created: number; lastUsed: number | null }
export interface HookRow { id: string; url: string; created: number; lastStatus: number | null; failures: number }
export const tokenList = async (deps: SyncDeps) => (await authed(deps, '/api/tokens/list')).tokens as TokenRow[];
export const tokenCreate = async (deps: SyncDeps, name: string, scope: TokenRow['scope']) => (await authed(deps, '/api/tokens/create', { name, scope })) as unknown as { token: string; row: TokenRow };
export const tokenDelete = async (deps: SyncDeps, id: string) => { await authed(deps, '/api/tokens/delete', { id }); };
export const hookList = async (deps: SyncDeps) => (await authed(deps, '/api/hooks/list')).hooks as HookRow[];
export const hookCreate = async (deps: SyncDeps, url: string) => (await authed(deps, '/api/hooks/create', { url })) as unknown as { secret: string; row: HookRow };
export const hookDelete = async (deps: SyncDeps, id: string) => { await authed(deps, '/api/hooks/delete', { id }); };

/* ---------------------------------------------------------------- AI (M01 to M05) */
export interface AiStatus { on: boolean; provider?: string; model?: string }
export type AiRequest = { task: 'summarize' | 'explain' | 'meeting'; text: string } | { task: 'rewrite'; text: string; style: string } | { task: 'translate'; text: string; lang: string }
  | { task: 'flashcards'; text: string } | { task: 'tags'; text: string; vocab: string[]; fields?: { name: string; type: string; options: string[] }[] } | { task: 'ask'; question: string; passages: { title: string; text: string }[] } | { task: 'handwriting'; image: string };
export const aiStatus = async (deps: SyncDeps) => (await authed(deps, '/api/ai/status')) as unknown as AiStatus;
export const aiRun = async (deps: SyncDeps, req: AiRequest) => (await authed(deps, '/api/ai/run', req)) as { text?: string; data?: unknown };

/* ---------------------------------------------------------------- citations by DOI (G14) */
export interface DoiInfo { doi: string; title: string; authors: { family: string; given: string }[]; year: number | null; journal: string; url: string }
export const doiLookup = async (deps: SyncDeps, doi: string) => (await authed(deps, '/api/doi', { doi })) as unknown as DoiInfo;


export interface AliasState { on: boolean; domain: string | null; alias: string | null; address: string | null; allow: string[]; encrypted: boolean }
export interface FeedState { on: boolean; token?: string; updatedAt?: number }
export const feedCall = async (deps: SyncDeps, sub: 'get' | 'new' | 'off' | 'put', body: object = {}) => (await authed(deps, `/api/calendar/${sub}`, body)) as unknown as FeedState;
export const pushCall = async (deps: SyncDeps, sub: 'key' | 'subscribe' | 'unsubscribe' | 'schedule', body: object = {}) => (await authed(deps, `/api/push/${sub}`, body)) as Record<string, unknown>;
export const aliasCall = async (deps: SyncDeps, sub: 'get' | 'new' | 'off' | 'allow', body: object = {}) => (await authed(deps, `/api/alias/${sub}`, body)) as unknown as AliasState;

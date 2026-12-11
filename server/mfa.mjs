// Two-step sign-in (K03): TOTP codes (RFC 6238), one-time recovery codes, and passkeys (WebAuthn, ES256 only,
// attestation "none"). Node built-ins only: a tiny CBOR reader, HMAC for TOTP, crypto.verify for signatures.
import { createHmac, createHash, createPublicKey, verify, randomBytes, timingSafeEqual } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export function unbase32(s) {
  let bits = 0, val = 0; const out = [];
  for (const ch of s.toUpperCase().replace(/[\s=-]/g, '')) { const i = B32.indexOf(ch); if (i < 0) return null; val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}

// ---- TOTP
export function totpAt(secret, timeMs, step = 30, digits = 6) {
  const counter = Math.floor(timeMs / 1000 / step); const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', secret).update(msg).digest(); const o = h[h.length - 1] & 15;
  const code = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(code % 10 ** digits).padStart(digits, '0');
}
/** Returns the matching time step (so a code cannot be used twice), or null. Accepts one step either side for clock drift. */
export function checkTotp(secret, code, now = Date.now(), lastStep = -1) {
  if (!/^\d{6}$/.test(String(code))) return null;
  const cur = Math.floor(now / 30000);
  for (const d of [0, -1, 1]) {
    const step = cur + d; if (step <= lastStep) continue;
    const want = Buffer.from(totpAt(secret, step * 30000)); const got = Buffer.from(String(code));
    if (timingSafeEqual(want, got)) return step;
  }
  return null;
}
export const newTotpSecret = () => randomBytes(20);
export const otpauth = (email, secret) => `otpauth://totp/Marginalia:${encodeURIComponent(email)}?secret=${base32(secret)}&issuer=Marginalia&algorithm=SHA1&digits=6&period=30`;

// ---- recovery codes: shown once, stored hashed, each works once
export const newRecoveryCodes = (n = 10) => Array.from({ length: n }, () => { const b = base32(randomBytes(8)).slice(0, 10); return `${b.slice(0, 5)}-${b.slice(5)}`; });
export const hashCode = (c) => createHash('sha256').update(String(c).toUpperCase().replace(/[\s-]/g, '')).digest('hex');

// ---- CBOR (just enough for WebAuthn: unsigned/negative ints, byte/text strings, arrays, maps)
export function cbor(buf, pos = 0) {
  const ib = buf[pos++]; const major = ib >> 5; let info = ib & 31; let val;
  if (info < 24) val = info;
  else if (info === 24) { val = buf[pos]; pos += 1; }
  else if (info === 25) { val = buf.readUInt16BE(pos); pos += 2; }
  else if (info === 26) { val = buf.readUInt32BE(pos); pos += 4; }
  else throw new Error('cbor: unsupported length');
  if (major === 0) return [val, pos];
  if (major === 1) return [-1 - val, pos];
  if (major === 2) return [buf.subarray(pos, pos + val), pos + val];
  if (major === 3) return [buf.subarray(pos, pos + val).toString('utf8'), pos + val];
  if (major === 4) { const a = []; for (let i = 0; i < val; i++) { const [v, p] = cbor(buf, pos); a.push(v); pos = p; } return [a, pos]; }
  if (major === 5) { const m = new Map(); for (let i = 0; i < val; i++) { const [k, p1] = cbor(buf, pos); const [v, p2] = cbor(buf, p1); m.set(k, v); pos = p2; } return [m, pos]; }
  throw new Error('cbor: unsupported type');
}

// ---- WebAuthn
const sha256 = (b) => createHash('sha256').update(b).digest();
const b64u = (b) => Buffer.from(b).toString('base64url');
export const newChallenge = () => b64u(randomBytes(32));

function checkClient(clientDataJSON, type, challenge, origin) {
  const cd = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString('utf8'));
  if (cd.type !== type) throw new Error('wrong type'); if (cd.challenge !== challenge) throw new Error('wrong challenge'); if (cd.origin !== origin) throw new Error('wrong origin');
  return Buffer.from(clientDataJSON, 'base64url');
}
/** Registration: returns { credId, jwk, counter } for the new passkey, or throws. */
export function verifyRegistration({ clientDataJSON, attestationObject }, challenge, origin, rpId) {
  const clientBytes = checkClient(clientDataJSON, 'webauthn.create', challenge, origin); void clientBytes;
  const [att] = cbor(Buffer.from(attestationObject, 'base64url'));
  const authData = att.get('authData'); if (!Buffer.isBuffer(authData) || authData.length < 55) throw new Error('bad authData');
  if (!authData.subarray(0, 32).equals(sha256(rpId))) throw new Error('wrong rp');
  const flags = authData[32]; if (!(flags & 1)) throw new Error('user not present'); if (!(flags & 64)) throw new Error('no credential data');
  const counter = authData.readUInt32BE(33);
  const idLen = authData.readUInt16BE(53); const credId = authData.subarray(55, 55 + idLen);
  const [key] = cbor(authData, 55 + idLen);
  if (key.get(1) !== 2 || key.get(3) !== -7 || key.get(-1) !== 1) throw new Error('only ES256 passkeys are supported');
  const x = key.get(-2), y = key.get(-3); if (!Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) throw new Error('bad key');
  return { credId: b64u(credId), jwk: { kty: 'EC', crv: 'P-256', x: b64u(x), y: b64u(y) }, counter };
}
/** Assertion: returns the new signature counter, or throws. */
export function verifyAssertion({ clientDataJSON, authenticatorData, signature }, cred, challenge, origin, rpId) {
  const clientBytes = checkClient(clientDataJSON, 'webauthn.get', challenge, origin);
  const ad = Buffer.from(authenticatorData, 'base64url'); if (ad.length < 37) throw new Error('bad authData');
  if (!ad.subarray(0, 32).equals(sha256(rpId))) throw new Error('wrong rp'); if (!(ad[32] & 1)) throw new Error('user not present');
  const counter = ad.readUInt32BE(33);
  if ((counter !== 0 || cred.counter !== 0) && counter <= cred.counter) throw new Error('counter did not increase (cloned key?)');
  const ok = verify('sha256', Buffer.concat([ad, sha256(clientBytes)]), { key: createPublicKey({ key: cred.jwk, format: 'jwk' }), dsaEncoding: 'der' }, Buffer.from(signature, 'base64url'));
  if (!ok) throw new Error('bad signature');
  return counter;
}

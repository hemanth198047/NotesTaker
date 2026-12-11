/** Gives the phone the WebCrypto API the shared sync and share code expects (AES-GCM, HKDF, HMAC, SHA-256, random bytes). */
import { install } from 'react-native-quick-crypto';
let done = false;
export function installCrypto() { if (done) return; install(); done = true; }

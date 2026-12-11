/** Argon2id for the phone: the native implementation from react-native-quick-crypto, with the same call shape as hash-wasm (which needs WebAssembly). */
import { argon2Sync } from 'react-native-quick-crypto';
interface Opts { password: string | Uint8Array; salt: Uint8Array; parallelism: number; iterations: number; memorySize: number; hashLength: number; outputType?: 'binary' | 'hex' }
export async function argon2id(o: Opts): Promise<Uint8Array> {
  await new Promise((r) => setTimeout(r, 0)); // let the "working" message paint before the heavy part
  const out = argon2Sync('argon2id', { message: o.password, nonce: o.salt, parallelism: o.parallelism, tagLength: o.hashLength, memory: o.memorySize, passes: o.iterations, version: 0x13 } as never);
  return new Uint8Array(out);
}

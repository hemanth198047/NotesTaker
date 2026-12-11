/** Argon2 needs WebAssembly, which the phone's JavaScript engine does not have. End-to-end encrypted accounts are a later stage
 *  (they will use a native Argon2). Until then the app says so plainly instead of failing obscurely. */
export async function argon2id(): Promise<Uint8Array> { throw new Error('End-to-end encrypted accounts are not supported on the phone yet. Use the web app, or turn encryption off there.'); }

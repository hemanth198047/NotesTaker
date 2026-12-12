/** A PDF goes to its page in pieces: one huge message can stall the web view. */
export const PDF_CHUNK = 400_000;
export const chunksOf = (b64: string, size = PDF_CHUNK): string[] => { const out: string[] = []; for (let i = 0; i < b64.length; i += size) out.push(b64.slice(i, i + size)); return out.length ? out : ['']; };

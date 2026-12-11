// F07: a WebDAV folder as the place the Markdown mirror lives. Pure helpers (address checks, reading a PROPFIND answer) so they can be tested without a server.
export interface DavConfig { url: string; user: string; pass: string }
export function cleanDavConfig(c: { url?: unknown; user?: unknown; pass?: unknown }): DavConfig | null {
  if (typeof c.url !== 'string' || typeof c.user !== 'string' || typeof c.pass !== 'string' || !c.user || !c.pass) return null;
  let u: URL; try { u = new URL(c.url.trim()); } catch { return null; }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return null; // the password travels with every request
  if (u.username || u.password) return null; // credentials belong in their own fields
  u.hash = ''; u.search = '';
  return { url: u.href.replace(/\/+$/, '') + '/', user: c.user.slice(0, 200), pass: c.pass.slice(0, 500) };
}
export interface DavEntry { path: string; dir: boolean; size: number; modified: number }
const dec = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/** Entries of a multistatus answer, as paths relative to the folder that was asked about (itself left out). */
export function parsePropfind(xml: string, baseUrl: string): DavEntry[] {
  const basePath = decodeURIComponent(new URL(baseUrl).pathname).replace(/\/+$/, '') + '/';
  const out: DavEntry[] = [];
  for (const m of xml.matchAll(/<(?:\w+:)?response\b[^>]*>([\s\S]*?)<\/(?:\w+:)?response>/gi)) {
    const r = m[1]; const href = /<(?:\w+:)?href[^>]*>([\s\S]*?)<\/(?:\w+:)?href>/i.exec(r)?.[1]; if (!href) continue;
    let p: string; try { p = decodeURIComponent(new URL(dec(href.trim()), baseUrl).pathname); } catch { continue; }
    if (!p.startsWith(basePath)) continue;
    const rel = p.slice(basePath.length).replace(/\/+$/, ''); if (!rel || rel.split('/').some((s) => s === '..' || s === '.')) continue;
    const dir = /<(?:\w+:)?collection\b/i.test(r);
    const size = Number(/<(?:\w+:)?getcontentlength[^>]*>(\d+)</i.exec(r)?.[1] ?? 0); const lm = /<(?:\w+:)?getlastmodified[^>]*>([^<]+)</i.exec(r)?.[1];
    out.push({ path: rel, dir, size, modified: lm ? Date.parse(dec(lm)) || 0 : 0 });
  }
  return out;
}
export const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

/** Origins this build may contact (set when the app is built: VITE_DAV_ORIGINS). The browser refuses every other address, so say so before trying. */
export const davOrigins = (): string[] => String((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_DAV_ORIGINS ?? '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
export const davAllowedHere = (url: string, here = typeof location === 'undefined' ? '' : location.origin): boolean => { try { const o = new URL(url).origin; return o === here || davOrigins().includes(o); } catch { return false; } };

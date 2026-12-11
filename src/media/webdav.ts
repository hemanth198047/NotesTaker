/** F07: reading and writing a WebDAV folder with fetch. Only Markdown and text files are read; hidden folders are skipped. */
import type { FolderFile } from '../domain/folderSync';
import { encodePath, parsePropfind, type DavConfig } from '../domain/davSync';
export type { DavConfig };

const MAX_FILES = 5000; const MAX_BYTES = 2_000_000;
const auth = (c: DavConfig) => `Basic ${btoa(unescape(encodeURIComponent(`${c.user}:${c.pass}`)))}`;
async function dav(c: DavConfig, method: string, path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try { res = await fetch(c.url + encodePath(path), { ...init, method, headers: { authorization: auth(c), ...(init.headers ?? {}) }, credentials: 'omit', redirect: 'error' }); }
  catch { throw new Error('Could not reach the WebDAV server. Check the address, and that the server allows requests from this site (CORS).'); }
  if (res.status === 401 || res.status === 403) throw new Error('The WebDAV server did not accept the user name and password.');
  return res;
}
const list = async (c: DavConfig, dir: string): Promise<ReturnType<typeof parsePropfind>> => {
  const r = await dav(c, 'PROPFIND', dir, { headers: { depth: '1', 'content-type': 'application/xml' }, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>' });
  if (r.status === 404) return []; if (r.status !== 207) throw new Error(`The WebDAV server answered ${r.status} when listing the folder.`);
  return parsePropfind(await r.text(), c.url + encodePath(dir) + (dir ? '/' : ''));
};
export async function davCheck(c: DavConfig): Promise<void> { await list(c, ''); }

async function ensureDirs(c: DavConfig, parts: string[]) {
  let p = ''; for (const seg of parts) { p = p ? `${p}/${seg}` : seg; const r = await dav(c, 'MKCOL', p); if (r.status !== 201 && r.status !== 405 && r.status !== 301 && !r.ok) throw new Error(`Could not make the folder “${p}” on the WebDAV server (${r.status}).`); }
}
export function davBackend(c: DavConfig) {
  return {
    name: new URL(c.url).host + new URL(c.url).pathname.replace(/\/$/, ''),
    async readAll(): Promise<{ files: FolderFile[]; tooBig: number }> {
      const files: FolderFile[] = []; let tooBig = 0;
      const walk = async (dir: string, depth: number) => {
        for (const e of await list(c, dir)) {
          if (files.length >= MAX_FILES) return;
          const rel = dir ? `${dir}/${e.path.split('/').pop()}` : e.path; const name = rel.split('/').pop() ?? '';
          if (e.dir) { if (!name.startsWith('.') && depth < 6) await walk(rel, depth + 1); continue; }
          if (!/\.(md|markdown|txt)$/i.test(name)) continue;
          if (e.size > MAX_BYTES) { tooBig++; continue; }
          const r = await dav(c, 'GET', rel); if (!r.ok) continue;
          files.push({ path: rel, text: await r.text(), lastModified: e.modified });
        }
      };
      await walk('', 0); return { files, tooBig };
    },
    async stat(path: string): Promise<{ text: string; lastModified: number } | null> {
      const r = await dav(c, 'GET', path); if (r.status === 404) return null; if (!r.ok) throw new Error(`The WebDAV server answered ${r.status}.`);
      return { text: await r.text(), lastModified: Date.parse(r.headers.get('last-modified') ?? '') || 0 };
    },
    async write(path: string, text: string): Promise<number> {
      const parts = path.split('/'); parts.pop(); await ensureDirs(c, parts);
      const r = await dav(c, 'PUT', path, { headers: { 'content-type': 'text/markdown; charset=utf-8' }, body: text });
      if (!r.ok) throw new Error(`The WebDAV server refused to save “${path}” (${r.status}).`);
      return Date.now();
    },
    async remove(path: string): Promise<void> { await dav(c, 'DELETE', path); },
  };
}

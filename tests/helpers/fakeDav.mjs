// A small in-memory WebDAV server for tests: PROPFIND (depth 1), GET, PUT, MKCOL, DELETE, with CORS and Basic auth.
import { createServer } from 'node:http';
export function fakeDav({ user = 'me', pass = 'pw', root = '/dav' } = {}) {
  const files = new Map(); const dirs = new Set([root]); const log = [];
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const srv = createServer((req, res) => {
    const cors = { 'access-control-allow-origin': req.headers.origin ?? '*', 'access-control-allow-headers': 'authorization, depth, content-type', 'access-control-allow-methods': 'GET, PUT, PROPFIND, MKCOL, DELETE, OPTIONS', 'access-control-expose-headers': 'last-modified' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    log.push(`${req.method} ${req.url}`);
    if (req.headers.authorization !== 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64')) { res.writeHead(401, cors); return res.end(); }
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/+$/, '');
    const parts = []; req.on('data', (c) => parts.push(c)); req.on('end', () => {
      const body = Buffer.concat(parts);
      if (req.method === 'PROPFIND') {
        if (!dirs.has(path)) { res.writeHead(404, cors); return res.end(); }
        const kids = [...dirs].filter((d) => d !== path && d.startsWith(path + '/') && !d.slice(path.length + 1).includes('/')).map((d) => `<d:response><d:href>${esc(encodeURI(d))}/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>`)
          .concat([...files].filter(([f]) => f.startsWith(path + '/') && !f.slice(path.length + 1).includes('/')).map(([f, v]) => `<d:response><d:href>${esc(encodeURI(f))}</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontentlength>${Buffer.byteLength(v.text)}</d:getcontentlength><d:getlastmodified>${new Date(v.at).toUTCString()}</d:getlastmodified></d:prop></d:propstat></d:response>`));
        res.writeHead(207, { ...cors, 'content-type': 'application/xml' });
        return res.end(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>${esc(encodeURI(path))}/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>${kids.join('')}</d:multistatus>`);
      }
      if (req.method === 'MKCOL') { if (dirs.has(path)) { res.writeHead(405, cors); return res.end(); } dirs.add(path); res.writeHead(201, cors); return res.end(); }
      if (req.method === 'PUT') { const dir = path.slice(0, path.lastIndexOf('/')); if (!dirs.has(dir)) { res.writeHead(409, cors); return res.end(); } files.set(path, { text: body.toString('utf8'), at: Date.now() }); res.writeHead(201, cors); return res.end(); }
      if (req.method === 'GET') { const f = files.get(path); if (!f) { res.writeHead(404, cors); return res.end(); } res.writeHead(200, { ...cors, 'content-type': 'text/markdown', 'last-modified': new Date(f.at).toUTCString() }); return res.end(f.text); }
      if (req.method === 'DELETE') { files.delete(path); res.writeHead(204, cors); return res.end(); }
      res.writeHead(405, cors); res.end();
    });
  });
  return { srv, files, dirs, log, root };
}

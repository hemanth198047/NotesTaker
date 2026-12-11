import { fakeDav } from './fakeDav.mjs';
const port = Number(process.argv[2] ?? 4198); const d = fakeDav({ root: '/dav' }); d.dirs.add('/dav/Notes');
d.srv.listen(port, '127.0.0.1', () => console.log('ready'));
// tiny control channel: GET /__files returns what is stored; PUT /__put?path= sets a file (for tests editing "elsewhere")
const orig = d.srv.listeners('request')[0]; d.srv.removeAllListeners('request');
d.srv.on('request', (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__files') { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); return res.end(JSON.stringify([...d.files].map(([k, v]) => [k, v.text]))); }
  if (u.pathname === '/__put') { const p = []; req.on('data', (c) => p.push(c)); req.on('end', () => { d.files.set(u.searchParams.get('path'), { text: Buffer.concat(p).toString('utf8'), at: Date.now() }); res.writeHead(204); res.end(); }); return; }
  orig(req, res);
});

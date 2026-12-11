// A fake AI provider (Anthropic message format) that records what it was sent. Port from argv; GET /__seen gives the last request body.
import { createServer } from 'node:http';
let last = null;
createServer((req, res) => {
  if (req.url === '/__seen') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(last)); }
  const p = []; req.on('data', (c) => p.push(c)); req.on('end', () => { last = JSON.parse(Buffer.concat(p).toString('utf8')); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ content: [{ type: 'text', text: 'Meet Sam at 3pm\nx^2 + 1 = 5' }] })); });
}).listen(Number(process.argv[2] ?? 4197), '127.0.0.1', () => console.log('ready'));

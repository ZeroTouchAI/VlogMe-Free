// Local test server: serves public/ with the same security headers as Vercel (from vercel.json), and /api/photo.
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { Readable } from 'node:stream';
import photo from '../api/photo.mjs';

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.wasm': 'application/wasm', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg' };
createServer(async (req, res) => {
  const headers = Object.fromEntries(JSON.parse(readFileSync('vercel.json')).headers[0].headers.map((h) => [h.key, h.value]));
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\]|\.\.)+/, '');
  if (path.replace('\\', '/') === 'api/photo') {
    const answer = await photo(new Request('http://localhost' + req.url, { method: req.method, headers: req.headers }));
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    return answer.body ? Readable.fromWeb(answer.body).pipe(res) : res.end();
  }
  let file = join('public', path);
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) return res.writeHead(404).end('Not found');
  res.writeHead(200, { ...headers, 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(readFileSync(file));
}).listen(process.env.PORT || 8794, '127.0.0.1');

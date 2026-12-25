// A local server for the site and its one function, with no Vercel login:
//   npm run dev:local     http://localhost:4174
// It applies the headers from vercel.json, so the Content-Security-Policy is
// the real one.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import extract from '../api/extract.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pub = path.join(root, 'public');
const conf = JSON.parse(await fs.readFile(path.join(root, 'vercel.json'), 'utf8'));
const headers = conf.headers.find((h) => h.source === '/(.*)').headers;
const TYPES = {
  html: 'text/html', css: 'text/css', js: 'text/javascript', txt: 'text/plain', xml: 'application/xml',
  png: 'image/png', ico: 'image/x-icon', svg: 'image/svg+xml', woff2: 'font/woff2',
};
const port = Number(process.env.PORT) || 4174;

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  headers.forEach((h) => res.setHeader(h.key, h.value));
  res.setHeader('cache-control', 'no-store');
  if (url.pathname === '/api/extract') {
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (o) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); return res; };
    req.query = Object.fromEntries(url.searchParams);
    try { await extract(req, res); } catch (err) { console.error(err); res.status(500).json({ error: 'The extractor failed.' }); }
    return;
  }
  const file = path.join(pub, url.pathname === '/' ? 'index.html' : path.normalize(decodeURIComponent(url.pathname)));
  if (!file.startsWith(pub + path.sep)) { res.statusCode = 403; res.end(); return; }
  for (const f of [file, file + '.html']) {
    try {
      const body = await fs.readFile(f);
      const type = TYPES[path.extname(f).slice(1)] || 'application/octet-stream';
      res.setHeader('content-type', /^text|xml$/.test(type) ? type + '; charset=utf-8' : type);
      res.end(body);
      return;
    } catch { /* try the clean URL */ }
  }
  res.statusCode = 404;
  res.end('Not found');
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));

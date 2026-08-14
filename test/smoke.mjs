// Smoke test: run with `node test/smoke.mjs` from the project root.
// Cases 1-2 hit the network; the rest are decided before any socket is opened,
// or against a stubbed http.request, so they hold offline.
import http from 'node:http';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import handler from '../api/extract.js';

// A distinct client per call, so the per-IP rate limiter never colours results.
let clientN = 0;
function call(url) {
  const res = { _s: 0, _j: null, setHeader() {}, status(c) { this._s = c; return this; }, json(o) { this._j = o; return this; } };
  const headers = { 'x-forwarded-for': `203.0.113.${(clientN++ % 250) + 1}` };
  return handler({ query: { url }, headers, socket: {} }, res).then(() => res);
}

let failed = 0;
function report(ok, status, label, detail) {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(status).padEnd(4)} ${label.slice(0, 52).padEnd(54)} ${detail}`);
}

const cases = [
  // extraction
  { url: 'https://blog.rust-lang.org/2026/01/14/what-does-it-take-to-ship-rust-in-safety-critical/', expect: 200 },
  { url: 'https://en.wikipedia.org/wiki/Lightning_Network', expect: 200 },
  // SSRF / validation
  { url: 'http://localhost:3000/admin', expect: 400 },
  { url: 'http://169.254.169.254/latest/meta-data/', expect: 400 },
  { url: 'http://192.168.1.1/', expect: 400 },
  { url: 'http://10.0.0.5/', expect: 400 },
  { url: 'file:///etc/passwd', expect: 400 },
  { url: 'not a url', expect: 400 },
  // non-dotted-quad literals: same targets, spelled so the old regex missed them
  { url: 'http://2130706433/', expect: 400 },
  { url: 'http://0x7f000001/', expect: 400 },
  { url: 'http://[::ffff:169.254.169.254]/', expect: 400 },
];

for (const c of cases) {
  const r = await call(c.url);
  report(r._s === c.expect, r._s, c.url, r._j?.error ? r._j.error : `${r._j?.words} words`);
}

/* Redirect guard. The submitted host is public and passes validation; the
   response then points at cloud metadata. With `redirect: 'follow'` the
   platform would fetch it for us and hand the body back to the caller, and no
   case above can catch that — they all name the blocked address directly.
   Stubbing fetch keeps this deterministic and offline. IP literals are used so
   no DNS lookup is needed. */
/* The stub sits on http.request, not fetch: api/extract.js dials the validated
   IP itself rather than delegating resolution to a fetch API, which is what
   closes the TOCTOU window. Requests therefore arrive as (host = IP literal,
   headers.host = original name), so the stub keys on the literal. */
const realHttpRequest = http.request;
const requested = [];

function stubResponse({ status, headers = {}, body = null }) {
  const res = new Readable({ read() { this.push(body); this.push(null); } });
  res.statusCode = status;
  res.headers = headers;
  return res;
}

const STUB_ROUTES = {
  '198.51.100.7/redirect-to-metadata': {
    status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' },
  },
  '198.51.100.7/redirect-to-article': {
    status: 302, headers: { location: 'http://198.51.100.8/article' },
  },
  '198.51.100.8/article': {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body:
      '<html><head><title>Redirected article</title></head><body><article>' +
      '<h2>A heading</h2>' + '<p>' + 'word '.repeat(200) + '</p>' +
      '<pre>line one\n  line two</pre></article></body></html>',
  },
};

http.request = (opts) => {
  const target = `${opts.host}${opts.path}`;
  requested.push(target);
  const req = new EventEmitter();
  req.destroy = () => {};
  req.end = () => setImmediate(() => {
    req.emit('response', stubResponse(STUB_ROUTES[target] || { status: 404, body: 'missing' }));
  });
  return req;
};

try {
  const blocked = await call('http://198.51.100.7/redirect-to-metadata');
  const reachedMetadata = requested.some((u) => u.includes('169.254.169.254'));
  report(
    blocked._s === 400 && !reachedMetadata,
    blocked._s,
    'redirect -> 169.254.169.254',
    reachedMetadata ? 'FETCHED THE METADATA URL' : (blocked._j?.error || '')
  );

  const followed = await call('http://198.51.100.7/redirect-to-article');
  report(
    followed._s === 200 && followed._j?.words > 0,
    followed._s,
    'redirect -> public host (must still work)',
    followed._j?.error ? followed._j.error : `${followed._j?.words} words, ${followed._j?.blocks?.length} blocks`
  );
} finally {
  http.request = realHttpRequest;
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);

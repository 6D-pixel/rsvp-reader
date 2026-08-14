// Smoke test: run with `node test/smoke.mjs` from the project root.
// Hits the network, so it needs a connection.
import handler from '../api/extract.js';

function call(url) {
  const res = { _s: 0, _j: null, setHeader() {}, status(c) { this._s = c; return this; }, json(o) { this._j = o; return this; } };
  return handler({ query: { url } }, res).then(() => res);
}

const cases = [
  { url: 'https://blog.rust-lang.org/2026/01/14/what-does-it-take-to-ship-rust-in-safety-critical/', expect: 200 },
  { url: 'https://en.wikipedia.org/wiki/Lightning_Network', expect: 200 },
  { url: 'http://localhost:3000/admin', expect: 400 },
  { url: 'http://169.254.169.254/latest/meta-data/', expect: 400 },
  { url: 'http://192.168.1.1/', expect: 400 },
  { url: 'http://10.0.0.5/', expect: 400 },
  { url: 'file:///etc/passwd', expect: 400 },
  { url: 'not a url', expect: 400 },
];

let failed = 0;
for (const c of cases) {
  const r = await call(c.url);
  const ok = r._s === c.expect;
  if (!ok) failed++;
  const detail = r._j?.error ? r._j.error : `${r._j?.words} words`;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(r._s).padEnd(4)} ${c.url.slice(0, 52).padEnd(54)} ${detail}`);
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);

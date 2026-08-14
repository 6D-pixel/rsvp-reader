/* Regression tests for the SSRF hardening added after the security audit.
 *
 * The load-bearing invariant is #3 in api/extract.js: the address we validated
 * must be the address we dial. These tests assert it directly by intercepting
 * http/https.request, which is stronger than probing behaviour from outside —
 * a hostname reaching the client at all means a second resolution happens, and
 * a second resolution is the TOCTOU hole regardless of what it returns today.
 *
 * Offline: intercepts before any socket is opened. DNS still resolves.
 */
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import handler from '../api/extract.js';

/* Comfortably above RATE_MAX_REQUESTS (20) in api/extract.js. */
const RATE_PROBE = 25;

const connects = [];
for (const lib of [http, https]) {
  lib.request = function (opts) {
    connects.push({
      host: String(opts.host),
      servername: opts.servername,
      hostHeader: opts.headers?.host,
    });
    const req = new EventEmitter();
    req.end = () => setImmediate(() => req.emit('error', new Error('intercepted')));
    req.destroy = () => {};
    return req;
  };
}

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

let ip = 0;
function call(url) {
  const res = {
    _s: 0, _j: null, setHeader() {},
    status(c) { this._s = c; return this; },
    json(o) { this._j = o; return this; },
  };
  // Distinct client per call so the rate limiter never interferes.
  return handler(
    { query: { url }, headers: { 'x-forwarded-for': `203.0.113.${(ip++ % 250) + 1}` }, socket: {} },
    res,
  ).then(() => res);
}

/* 1. Never hand a hostname to the HTTP client. */
for (const url of ['https://en.wikipedia.org/wiki/Lightning_Network', 'https://blog.rust-lang.org/']) {
  connects.length = 0;
  await call(url);
  const c = connects[0];
  const host = new URL(url).hostname;
  check(`dials an IP literal, not a name — ${host}`, Boolean(c) && net.isIP(c.host) !== 0, c ? c.host : 'no connect');
  check(`Host header preserved — ${host}`, c?.hostHeader === host, c?.hostHeader);
  check(`SNI preserved so TLS still validates — ${host}`, c?.servername === host, c?.servername);
}

/* 2. Leading-zero forms: dial OUR parse, never let the platform resolver
      reinterpret the string. macOS reads 010.0.0.1 as decimal 10.0.0.1
      (RFC1918); we must dial octal 8.0.0.1 or refuse. */
connects.length = 0;
await call('http://010.0.0.1/');
check(
  'octal literal dials our parse, not the resolver\'s',
  connects[0]?.host === '8.0.0.1',
  connects[0]?.host ?? 'no connect',
);

connects.length = 0;
const loopbackOctal = await call('http://0177.0.0.1/');
check(
  '0177.0.0.1 is treated as loopback and blocked',
  connects.length === 0 && loopbackOctal._s === 400,
  loopbackOctal._j?.error,
);

/* 3. IPv4 embedded in IPv6 transition prefixes. */
for (const [host, label] of [
  ['[64:ff9b::7f00:1]', 'NAT64 -> 127.0.0.1'],
  ['[64:ff9b::a9fe:a9fe]', 'NAT64 -> 169.254.169.254'],
  ['[2002:7f00:1::]', '6to4 -> 127.0.0.1'],
]) {
  connects.length = 0;
  const r = await call(`http://${host}/`);
  check(`blocked: ${label}`, connects.length === 0 && r._s === 400, r._j?.error);
}

/* 4. Rate limiting is actually wired up. */
let limited = 0;
for (let i = 0; i < RATE_PROBE; i++) {
  const res = {
    _s: 0, _j: null, setHeader() {},
    status(c) { this._s = c; return this; },
    json(o) { this._j = o; return this; },
  };
  await handler(
    { query: { url: 'http://192.168.1.1/' }, headers: { 'x-forwarded-for': '198.51.100.42' }, socket: {} },
    res,
  );
  if (res._s === 429) limited++;
}
check('rate limiter rejects a burst from one client', limited > 0, `${limited} of ${RATE_PROBE} got 429`);

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);

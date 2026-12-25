import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { promises as dns } from 'node:dns';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';

/* Total wall-clock budget for one request. Must stay comfortably under the
   platform's function timeout (Vercel Hobby kills at 10s), or the function is
   killed mid-flight and the caller gets a platform error page instead of our
   own 502 with usable copy. */
const TOTAL_BUDGET_MS = 8000;
const DNS_TIMEOUT_MS = 2500;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;

/* A 1.2MB body of 60k nested <div>s costs ~38s of CPU in the parser — well
   inside MAX_BYTES, and enough to pin a single-concurrency deployment. Depth is
   the cheap thing to bound, and no real article is nested this deep. */
const MAX_DOM_DEPTH = 400;

/* This endpoint fetches arbitrary URLs on request, so it is an SSRF surface.
   Four things have to hold, and all four are checked below:

     1. the *submitted* host must not name a private/loopback/link-local address
        — in ANY of the forms a resolver accepts, not just dotted quad;
     2. the *resolved* address must not be private either (DNS rebinding);
     3. the address we validated must be the address we actually connect to.
        Validating a hostname and then handing that hostname to a fetch API is
        a time-of-check/time-of-use hole: the API resolves it a second time, and
        a low-TTL attacker zone can answer differently on the second lookup.
        So we resolve once, check the address, and dial that literal IP with the
        original Host header (and SNI, so TLS still validates the hostname).
        This also removes any dependence on our IPv4 parser agreeing with the
        platform resolver about odd forms like `010.0.0.1` — we no longer ask
        the resolver to interpret the submitted string at all;
     4. every *redirect hop* must satisfy 1-3 again — which is why redirects are
        followed by hand rather than by the HTTP client.

   test/smoke.mjs asserts all four. */

const ERR_UNREACHABLE = 'That address is not reachable from here.';
const ERR_INVALID = "That doesn't look like a valid URL.";
const ERR_NO_REACH = 'Could not reach that URL.';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata',
]);

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

/* ── address parsing ───────────────────────────────────────────────────── */

/**
 * Parse every IPv4 form `getaddrinfo` accepts — dotted quad, but also decimal
 * (`2130706433`), octal (`0177.0.0.1`), hex (`0x7f000001`) and the 1/2/3-part
 * shorthands — into a 32-bit integer. Returns null if the string is not one.
 */
function parseIPv4(host) {
  const s = host.endsWith('.') ? host.slice(0, -1) : host;
  if (!s) return null;
  const parts = s.split('.');
  if (parts.length > 4) return null;

  const nums = [];
  for (const p of parts) {
    let n;
    if (/^0[xX][0-9a-fA-F]+$/.test(p)) n = parseInt(p.slice(2), 16);
    else if (/^0[0-7]+$/.test(p)) n = parseInt(p, 8);
    else if (/^(0|[1-9]\d*)$/.test(p)) n = parseInt(p, 10);
    else return null;
    if (!Number.isSafeInteger(n) || n < 0) return null;
    nums.push(n);
  }

  const k = nums.length;
  for (let i = 0; i < k - 1; i++) if (nums[i] > 255) return null;
  const last = nums[k - 1];
  if (last >= Math.pow(256, 5 - k)) return null;

  let value = last;
  for (let i = 0; i < k - 1; i++) value += nums[i] * Math.pow(256, 3 - i);
  return value >>> 0;
}

function isPrivateV4(v) {
  const a = (v >>> 24) & 255;
  const b = (v >>> 16) & 255;
  const c = (v >>> 8) & 255;
  if (a === 0) return true;                          // 0.0.0.0/8 "this network"
  if (a === 10) return true;                         // private
  if (a === 127) return true;                        // loopback
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  if (a === 169 && b === 254) return true;           // link-local incl. cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;  // private
  if (a === 192 && b === 0 && c === 0) return true;  // IETF protocol assignments
  if (a === 192 && b === 168) return true;           // private
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true;                         // multicast + reserved + broadcast
  return false;
}

/** Expand a (already syntactically valid) IPv6 literal to 8 hextets. */
function expandIPv6(input) {
  let s = input;

  // Trailing embedded IPv4, e.g. ::ffff:169.254.169.254
  if (s.includes('.')) {
    const cut = s.lastIndexOf(':');
    if (cut === -1) return null;
    const v = parseIPv4(s.slice(cut + 1));
    if (v === null) return null;
    s = s.slice(0, cut + 1) +
      ((v >>> 16) & 0xffff).toString(16) + ':' + (v & 0xffff).toString(16);
  }

  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  let groups;
  if (halves.length === 1) {
    groups = head;
  } else {
    const tail = halves[1] ? halves[1].split(':') : [];
    const fill = 8 - head.length - tail.length;
    if (fill < 0) return null;
    groups = head.concat(new Array(fill).fill('0'), tail);
  }
  if (groups.length !== 8) return null;

  const out = [];
  for (const g of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out;
}

function isPrivateV6(g) {
  const zeroPrefix = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0;

  // ::1 loopback and :: unspecified
  if (zeroPrefix && g[5] === 0 && g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true;
  // ::ffff:a.b.c.d (IPv4-mapped) and ::a.b.c.d (IPv4-compatible)
  if (zeroPrefix && (g[5] === 0xffff || g[5] === 0)) {
    return isPrivateV4((((g[6] << 16) >>> 0) + g[7]) >>> 0);
  }
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast

  // NAT64 64:ff9b::/96 and 64:ff9b:1::/48 — the low 32 bits are an IPv4 address
  // that a translator would forward to. 64:ff9b::7f00:1 is 127.0.0.1.
  if (g[0] === 0x0064 && g[1] === 0xff9b) {
    return isPrivateV4((((g[6] << 16) >>> 0) + g[7]) >>> 0);
  }
  // 6to4 2002::/16 — bits 16..47 are the embedded IPv4. 2002:7f00:1:: is 127.0.0.1.
  if (g[0] === 0x2002) {
    return isPrivateV4((((g[1] << 16) >>> 0) + g[2]) >>> 0);
  }
  return false;
}

/** Decide what a submitted hostname is, before any network call. */
function classifyHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  if (!host) return { error: ERR_INVALID };
  if (BLOCKED_HOSTNAMES.has(host)) return { error: ERR_UNREACHABLE };
  if (host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) {
    return { error: ERR_UNREACHABLE };
  }

  const bare = host.replace(/^\[|\]$/g, '');

  if (bare.includes(':')) {
    if (!net.isIPv6(bare)) return { error: ERR_INVALID };
    const g = expandIPv6(bare);
    if (!g) return { error: ERR_INVALID };
    return isPrivateV6(g) ? { error: ERR_UNREACHABLE } : { literal: true };
  }

  const v4 = parseIPv4(bare);
  if (v4 !== null) return isPrivateV4(v4) ? { error: ERR_UNREACHABLE } : { literal: true };

  // Numeric-looking but not a valid address: 999.1.1.1, 1.2.3.4.5, 0x, …
  if (/^(0[xX][0-9a-fA-F]+|\d+)(\.(0[xX][0-9a-fA-F]+|\d+))*\.?$/.test(bare)) {
    return { error: ERR_INVALID };
  }
  return { literal: false };
}

function validate(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { error: ERR_INVALID, status: 400 };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { error: 'Only http and https URLs are supported.', status: 400 };
  }
  const host = classifyHost(url.hostname);
  if (host.error) return { error: host.error, status: 400 };
  return { url, literal: host.literal };
}

/** True if a resolver-returned address literal is one we refuse to dial. */
function addressIsPrivate(address, family) {
  if (family === 6) {
    const g = expandIPv6(String(address).toLowerCase());
    return !g || isPrivateV6(g);
  }
  const v = parseIPv4(String(address));
  return v === null || isPrivateV4(v);
}

/**
 * Resolve a hostname and return ONE address that is safe to dial.
 *
 * Every address the name resolves to must pass, not just the one we pick: a
 * name answering with both a public and a private address is an attack, not a
 * multi-homed host. The returned address is then the literal we connect to, so
 * there is no second resolution for an attacker to race.
 */
async function resolveToPinnedAddress(hostname, budget) {
  let addresses;
  try {
    addresses = await withDeadline(
      dns.lookup(hostname, { all: true, verbatim: true }),
      Math.min(DNS_TIMEOUT_MS, budget.remaining()),
    );
  } catch (err) {
    if (err && err.name === 'DeadlineError') {
      return { error: 'The site took too long to respond.', status: 502 };
    }
    return { error: ERR_NO_REACH, status: 502 };
  }
  if (!addresses.length) return { error: ERR_NO_REACH, status: 502 };
  for (const a of addresses) {
    if (addressIsPrivate(a.address, a.family)) {
      return { error: ERR_UNREACHABLE, status: 400 };
    }
  }
  return { address: addresses[0].address, family: addresses[0].family };
}

/* ── deadlines ─────────────────────────────────────────────────────────── */

/* dns.lookup is a libuv threadpool call and ignores AbortSignal, so a slow
   resolver used to run past the request timeout unchecked. Race it explicitly. */
function withDeadline(promise, ms) {
  if (ms <= 0) {
    const e = new Error('deadline exceeded');
    e.name = 'DeadlineError';
    return Promise.reject(e);
  }
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      const e = new Error('deadline exceeded');
      e.name = 'DeadlineError';
      reject(e);
    }, ms);
    promise.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

function makeBudget(totalMs) {
  const start = Date.now();
  return { remaining: () => Math.max(0, totalMs - (Date.now() - start)) };
}

/* ── fetching ──────────────────────────────────────────────────────────── */

const REQUEST_HEADERS = {
  // Some publishers serve a stub to unknown agents.
  'user-agent': 'Mozilla/5.0 (compatible; rsvp-reader/2.0; +https://github.com/6D-pixel/rsvp-reader)',
  accept: 'text/html,application/xhtml+xml',
  'accept-language': 'en',
};

/**
 * One HTTP request to an explicit, already-validated IP.
 *
 * `host` is the literal address so there is no second resolution. `servername`
 * carries the real hostname, so SNI and certificate identity are still checked
 * against the name the user asked for — dialling by IP does not weaken TLS.
 */
function requestPinned(url, address, family, budget) {
  return new Promise((resolve, reject) => {
    const secure = url.protocol === 'https:';
    const lib = secure ? https : http;
    const port = url.port || (secure ? 443 : 80);
    const timeout = budget.remaining();
    if (timeout <= 0) {
      const e = new Error('deadline exceeded');
      e.name = 'DeadlineError';
      reject(e);
      return;
    }

    const req = lib.request({
      host: address,
      family,
      port,
      path: (url.pathname || '/') + (url.search || ''),
      method: 'GET',
      headers: {
        ...REQUEST_HEADERS,
        // Virtual hosts still need the name; the port only appears if non-default.
        host: url.port ? `${url.hostname}:${url.port}` : url.hostname,
      },
      ...(secure ? { servername: url.hostname } : {}),
      timeout,
    });

    req.on('response', (res) => resolve(res));
    req.on('timeout', () => {
      req.destroy();
      const e = new Error('deadline exceeded');
      e.name = 'DeadlineError';
      reject(e);
    });
    req.on('error', reject);
    req.end();
  });
}

function readCapped(res, budget) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    const timer = setTimeout(() => {
      res.destroy();
      const e = new Error('deadline exceeded');
      e.name = 'DeadlineError';
      reject(e);
    }, Math.max(1, budget.remaining()));

    res.on('data', (c) => {
      total += c.length;
      if (total > MAX_BYTES) {
        clearTimeout(timer);
        res.destroy();
        const e = new Error('too large');
        e.name = 'TooLargeError';
        reject(e);
        return;
      }
      chunks.push(c);
    });
    res.on('end', () => { clearTimeout(timer); resolve(Buffer.concat(chunks)); });
    res.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

async function fetchHtml(startUrl) {
  const budget = makeBudget(TOTAL_BUDGET_MS);
  let current = startUrl;

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      // Re-run the full guard on every hop, not just the one the user typed.
      const checked = validate(current);
      if (checked.error) return checked;

      // For a literal we dial the address WE parsed, never the submitted string,
      // so the platform resolver never gets to reinterpret it.
      let address, family;
      if (checked.literal) {
        const bare = checked.url.hostname.replace(/^\[|\]$/g, '');
        if (net.isIPv6(bare)) {
          address = bare;
          family = 6;
        } else {
          const v = parseIPv4(bare);
          if (v === null) return { error: ERR_INVALID, status: 400 };
          address = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].join('.');
          family = 4;
        }
      } else {
        const pinned = await resolveToPinnedAddress(checked.url.hostname, budget);
        if (pinned.error) return pinned;
        address = pinned.address;
        family = pinned.family;
      }

      const res = await requestPinned(checked.url, address, family, budget);

      if (REDIRECT_STATUS.has(res.statusCode)) {
        const location = res.headers.location;
        res.resume();
        if (!location) return { error: ERR_NO_REACH, status: 502 };
        try {
          current = new URL(location, checked.url).href;
        } catch {
          return { error: ERR_INVALID, status: 400 };
        }
        continue;
      }

      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        return {
          error: `The site returned ${res.statusCode}. It may block automated requests — paste the text instead.`,
          status: 502,
        };
      }

      const type = res.headers['content-type'] || '';
      if (type && !type.includes('html') && !type.includes('xml') && !type.includes('text/plain')) {
        res.resume();
        return { error: `That URL is ${type.split(';')[0]}, not an article page.`, status: 502 };
      }

      const buf = await readCapped(res, budget);
      return { html: buf.toString(charsetOf(type, buf)), finalUrl: checked.url.href };
    }

    return { error: 'That page redirected too many times.', status: 502 };
  } catch (err) {
    if (err && err.name === 'DeadlineError') {
      return { error: 'The site took too long to respond.', status: 502 };
    }
    if (err && err.name === 'TooLargeError') {
      return { error: 'That page is too large to process.', status: 502 };
    }
    return { error: ERR_NO_REACH, status: 502 };
  }
}

/** Honour a declared charset when Node can decode it; utf-8 otherwise. */
function charsetOf(contentType, buf) {
  const m = /charset\s*=\s*"?([\w-]+)/i.exec(contentType || '');
  let label = m ? m[1].toLowerCase() : '';
  if (!label) {
    const head = buf.subarray(0, 2048).toString('latin1');
    const meta = /<meta[^>]+charset\s*=\s*"?([\w-]+)/i.exec(head);
    label = meta ? meta[1].toLowerCase() : '';
  }
  if (!label || label === 'utf8' || label === 'utf-8') return 'utf8';
  return Buffer.isEncoding(label) ? label : 'utf8';
}

/* ── structure ─────────────────────────────────────────────────────────── */

const BLOCK_TAGS = new Set([
  'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'PRE',
  'FIGCAPTION', 'TABLE', 'DT', 'DD',
]);

function blockTypeFor(tag) {
  if (tag === 'H1') return 'h1';
  if (tag === 'H2' || tag === 'H4') return 'h2';
  if (tag === 'H3' || tag === 'H5' || tag === 'H6') return 'h3';
  if (tag === 'LI' || tag === 'DT' || tag === 'DD') return 'li';
  if (tag === 'BLOCKQUOTE') return 'quote';
  if (tag === 'PRE') return 'code';
  if (tag === 'TABLE') return 'table';
  return 'p';
}

/**
 * Walk Readability's cleaned DOM and emit a flat block list. Headings, list
 * items, quotes and code survive — `article.textContent` throws all of that
 * away, which is what v1 shipped.
 */
function blocksFrom(root) {
  const blocks = [];
  if (!root) return blocks;

  const walk = (node) => {
    for (const child of Array.from(node.children || [])) {
      const tag = (child.tagName || '').toUpperCase();
      if (!BLOCK_TAGS.has(tag)) { walk(child); continue; }

      if (tag === 'PRE' || tag === 'TABLE') {
        const text = (child.textContent || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
        if (text) {
          blocks.push({
            type: blockTypeFor(tag),
            text,
            lines: text.split('\n').length,
          });
        }
        continue;
      }

      // textContent already flattens anything nested inside, so do not recurse
      // here — doing so would emit the same words twice.
      const own = (child.textContent || '').replace(/\s+/g, ' ').trim();
      if (own) blocks.push({ type: blockTypeFor(tag), text: own });
    }
  };

  walk(root);
  return blocks;
}

/* ── handler ───────────────────────────────────────────────────────────── */

/* ── abuse limits ──────────────────────────────────────────────────────── */

/* This endpoint drives outbound fetches for anonymous callers, which makes it
   both a cost centre and a relay. A per-instance sliding window is the honest
   mitigation available without extra infrastructure: serverless instances are
   ephemeral and may scale out, so a determined attacker gets one window per
   live instance. It stops casual abuse and scripted hammering, not a botnet.
   README documents that limitation rather than implying more than this does. */
const RATE_WINDOW_MS = 60000;
const RATE_MAX_REQUESTS = 20;
const rateHits = new Map();

function clientKey(req) {
  const fwd = req.headers?.['x-forwarded-for'];
  const first = Array.isArray(fwd) ? fwd[0] : String(fwd || '').split(',')[0];
  return first.trim() || req.socket?.remoteAddress || 'unknown';
}

function overRateLimit(req) {
  const now = Date.now();
  const key = clientKey(req);
  const hits = (rateHits.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);
  hits.push(now);
  rateHits.set(key, hits);

  // Opportunistic sweep so the map cannot grow without bound.
  if (rateHits.size > 5000) {
    for (const [k, v] of rateHits) {
      if (!v.length || now - v[v.length - 1] > RATE_WINDOW_MS) rateHits.delete(k);
    }
  }
  return hits.length > RATE_MAX_REQUESTS;
}

/**
 * Reject absurdly nested markup before it reaches the parser. Counting tags in
 * the raw string costs milliseconds; parsing it first is what costs 38 seconds.
 *
 * It has to agree with the parser about what opens and closes a level, or the
 * limit can be walked round:
 *   - `<div/>` OPENS a div. The slash only means something inside svg or math;
 *   - a closing tag with nothing open to match it closes nothing.
 */
const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);
const FOREIGN = new Set(['svg', 'math']);
const HTML_AGAIN = new Set(['foreignobject', 'desc', 'title', 'annotation-xml', 'mi', 'mo', 'mn', 'ms', 'mtext']);
/* Opening one of these closes an open sibling of the same name. */
const IMPLIED_END = new Set(['p', 'li', 'dt', 'dd', 'tr', 'td', 'th', 'option']);

export function exceedsDepth(html, limit) {
  const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g;
  const open = [];
  let m;
  while ((m = tag.exec(html)) !== null) {
    const name = m[2].toLowerCase();
    if (m[1]) {
      const at = open.lastIndexOf(name);
      if (at !== -1) open.length = at;
      continue;
    }
    if (VOID_TAGS.has(name)) continue;
    if (m[3].endsWith('/')) {
      let k = open.length - 1;
      while (k >= 0 && !FOREIGN.has(open[k]) && !HTML_AGAIN.has(open[k])) k--;
      if (FOREIGN.has(name) || (k >= 0 && FOREIGN.has(open[k]))) continue;
    }
    if (IMPLIED_END.has(name) && open[open.length - 1] === name) open.pop();
    if (open.push(name) > limit) return true;
  }
  return false;
}

export default async function handler(req, res) {
  if (overRateLimit(req)) {
    res.setHeader('retry-after', String(Math.ceil(RATE_WINDOW_MS / 1000)));
    res.status(429).json({ error: 'Too many requests. Wait a minute and try again.' });
    return;
  }

  const raw = req.query?.url;
  if (!raw || typeof raw !== 'string') {
    res.status(400).json({ error: 'Pass a ?url= parameter.' });
    return;
  }

  const checked = validate(raw);
  if (checked.error) {
    res.status(checked.status || 400).json({ error: checked.error });
    return;
  }

  const fetched = await fetchHtml(checked.url.href);
  if (fetched.error) {
    res.status(fetched.status || 502).json({ error: fetched.error });
    return;
  }

  if (exceedsDepth(fetched.html, MAX_DOM_DEPTH)) {
    res.status(422).json({ error: 'Could not parse that page. Paste the text instead.' });
    return;
  }

  let article;
  let document;
  try {
    ({ document } = parseHTML(fetched.html));
    // Readability resolves relative URLs against the document's base.
    const base = document.createElement('base');
    base.setAttribute('href', fetched.finalUrl);
    document.head?.appendChild(base);
    article = new Readability(document).parse();
  } catch {
    res.status(422).json({ error: 'Could not parse that page. Paste the text instead.' });
    return;
  }

  if (!article?.textContent?.trim()) {
    res.status(422).json({ error: "Couldn't find an article on that page. Paste the text instead." });
    return;
  }

  // Structure-aware pass over Readability's cleaned markup.
  let blocks = [];
  try {
    // linkedom only populates document.body from a *full* document string.
    const { document: frag } = parseHTML(
      '<!DOCTYPE html><html><body>' + (article.content || '') + '</body></html>'
    );
    blocks = blocksFrom(frag.body || frag.documentElement);
  } catch {
    blocks = [];
  }

  // Readability keeps the source's line breaks; collapse to clean prose.
  // Kept as a field of its own so an older client still works.
  const text = article.textContent
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();

  if (!blocks.length) blocks = text.split('\n').filter(Boolean).map((t) => ({ type: 'p', text: t }));

  const words = blocks
    .filter((b) => b.type !== 'code' && b.type !== 'table')
    .reduce((n, b) => n + b.text.split(/\s+/).filter(Boolean).length, 0);

  res.setHeader('cache-control', 's-maxage=3600, stale-while-revalidate=86400');
  res.status(200).json({
    title: article.title || null,
    byline: article.byline || null,
    siteName: article.siteName || null,
    url: fetched.finalUrl,
    words,
    blocks,
    text,
  });
}

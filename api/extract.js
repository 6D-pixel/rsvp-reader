import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { promises as dns } from 'node:dns';
import net from 'node:net';

const FETCH_TIMEOUT_MS = 12000;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;

/* This endpoint fetches arbitrary URLs on request, so it is an SSRF surface.
   Three things have to hold, and all three are checked below:

     1. the *submitted* host must not name a private/loopback/link-local address
        — in ANY of the forms a resolver accepts, not just dotted quad;
     2. the *resolved* address must not be private either (DNS rebinding);
     3. every *redirect hop* must satisfy 1 and 2 again — which is why redirects
        are followed by hand instead of by `redirect: 'follow'`.

   test/smoke.mjs asserts all three. */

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

/** DNS rebinding: the name passed, but what does it actually resolve to? */
async function guardResolvedAddress(hostname) {
  let addresses;
  try {
    addresses = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    return { error: ERR_NO_REACH, status: 502 };
  }
  if (!addresses.length) return { error: ERR_NO_REACH, status: 502 };
  for (const a of addresses) {
    if (a.family === 6) {
      const g = expandIPv6(String(a.address).toLowerCase());
      if (!g || isPrivateV6(g)) return { error: ERR_UNREACHABLE, status: 400 };
    } else {
      const v = parseIPv4(String(a.address));
      if (v === null || isPrivateV4(v)) return { error: ERR_UNREACHABLE, status: 400 };
    }
  }
  return {};
}

/* ── fetching ──────────────────────────────────────────────────────────── */

const REQUEST_HEADERS = {
  // Some publishers serve a stub to unknown agents.
  'user-agent': 'Mozilla/5.0 (compatible; rsvp-reader/2.0; +https://github.com/6D-pixel/rsvp-reader)',
  accept: 'text/html,application/xhtml+xml',
  'accept-language': 'en',
};

async function fetchHtml(startUrl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    let current = startUrl;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      // Re-run the full guard on every hop, not just the one the user typed.
      const checked = validate(current);
      if (checked.error) return checked;
      if (!checked.literal) {
        const resolved = await guardResolvedAddress(checked.url.hostname);
        if (resolved.error) return resolved;
      }

      const res = await fetch(checked.url.href, {
        signal: controller.signal,
        redirect: 'manual',
        headers: REQUEST_HEADERS,
      });

      if (REDIRECT_STATUS.has(res.status)) {
        const location = res.headers.get('location');
        try { await res.body?.cancel(); } catch { /* already drained */ }
        if (!location) return { error: ERR_NO_REACH, status: 502 };
        let next;
        try {
          next = new URL(location, checked.url).href;
        } catch {
          return { error: ERR_INVALID, status: 400 };
        }
        current = next;
        continue;
      }

      if (!res.ok) {
        return {
          error: `The site returned ${res.status}. It may block automated requests — paste the text instead.`,
          status: 502,
        };
      }

      const type = res.headers.get('content-type') || '';
      if (type && !type.includes('html') && !type.includes('xml') && !type.includes('text/plain')) {
        return { error: `That URL is ${type.split(';')[0]}, not an article page.`, status: 502 };
      }

      // Guard against huge responses even when content-length is absent.
      const reader = res.body?.getReader();
      if (!reader) return { error: 'Could not read the page.', status: 502 };
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_BYTES) {
          await reader.cancel();
          return { error: 'That page is too large to process.', status: 502 };
        }
        chunks.push(value);
      }
      const buf = Buffer.concat(chunks);
      return { html: buf.toString(charsetOf(type, buf)), finalUrl: checked.url.href };
    }

    return { error: 'That page redirected too many times.', status: 502 };
  } catch (err) {
    if (err.name === 'AbortError') return { error: 'The site took too long to respond.', status: 502 };
    return { error: ERR_NO_REACH, status: 502 };
  } finally {
    clearTimeout(timer);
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

export default async function handler(req, res) {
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

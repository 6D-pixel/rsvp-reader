import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';

const FETCH_TIMEOUT_MS = 12000;
const MAX_BYTES = 5 * 1024 * 1024;

// This endpoint fetches arbitrary URLs on request, so it is an SSRF surface.
// Reject anything that could reach the deployment's own network before fetching.
const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata',
]);

function isPrivateAddress(hostname) {
  const host = hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  if (host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) return true;

  // IPv6 loopback / link-local / unique-local
  if (host === '::1' || host === '[::1]') return true;
  const v6 = host.replace(/^\[|\]$/g, '');
  if (/^fe80:/i.test(v6) || /^f[cd][0-9a-f]{2}:/i.test(v6)) return true;

  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!v4) return false;
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  if ([a, Number(v4[2]), Number(v4[3]), Number(v4[4])].some((n) => n > 255)) return true;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true; // link-local, incl. cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function validate(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { error: "That doesn't look like a valid URL." };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { error: 'Only http and https URLs are supported.' };
  }
  if (isPrivateAddress(url.hostname)) {
    return { error: 'That address is not reachable from here.' };
  }
  return { url };
}

async function fetchHtml(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        // Some publishers serve a stub to unknown agents.
        'user-agent': 'Mozilla/5.0 (compatible; rsvp-reader/1.0; +https://github.com/6D-pixel/rsvp-reader)',
        accept: 'text/html,application/xhtml+xml',
        'accept-language': 'en',
      },
    });

    if (!res.ok) {
      return { error: `The site returned ${res.status}. It may block automated requests — paste the text instead.` };
    }

    const type = res.headers.get('content-type') || '';
    if (type && !type.includes('html') && !type.includes('xml') && !type.includes('text/plain')) {
      return { error: `That URL is ${type.split(';')[0]}, not an article page.` };
    }

    // Guard against huge responses even when content-length is absent.
    const reader = res.body?.getReader();
    if (!reader) return { error: 'Could not read the page.' };
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_BYTES) {
        await reader.cancel();
        return { error: 'That page is too large to process.' };
      }
      chunks.push(value);
    }
    const buf = Buffer.concat(chunks);
    return { html: buf.toString('utf8'), finalUrl: res.url || url };
  } catch (err) {
    if (err.name === 'AbortError') return { error: 'The site took too long to respond.' };
    return { error: 'Could not reach that URL.' };
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  const raw = req.query?.url;
  if (!raw || typeof raw !== 'string') {
    res.status(400).json({ error: 'Pass a ?url= parameter.' });
    return;
  }

  const checked = validate(raw);
  if (checked.error) {
    res.status(400).json({ error: checked.error });
    return;
  }

  const fetched = await fetchHtml(checked.url.href);
  if (fetched.error) {
    res.status(502).json({ error: fetched.error });
    return;
  }

  let article;
  try {
    const { document } = parseHTML(fetched.html);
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

  // Readability keeps the source's line breaks; collapse to clean prose.
  const text = article.textContent
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();

  const words = text.split(/\s+/).filter(Boolean).length;

  res.setHeader('cache-control', 's-maxage=3600, stale-while-revalidate=86400');
  res.status(200).json({
    title: article.title || null,
    byline: article.byline || null,
    siteName: article.siteName || null,
    url: fetched.finalUrl,
    words,
    text,
  });
}

// The home page. It is now a chooser rather than the reader, which creates
// exactly one way to do real damage: the reader moved to /read, so every
// route that used to land on it has to still land on it.
//
// /?url=… is in bookmarklets people dragged to their bar months ago and in
// links they sent each other. It is redirected server-side by vercel.json and
// again in landing.js, and both are checked here — a redirect that exists in
// only one of the two is a redirect that stops working the day someone edits
// the other.
import { parseHTML } from 'linkedom';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const dom = parseHTML(html);

const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
store.set('rsvp:prefs', JSON.stringify({ wpm: 700, chunk: 3, theme: 'dark' }));

const timers = new Set();
let replacedWith = null;
Object.assign(dom.window, {
  innerWidth: 1200,
  innerHeight: 900,
  localStorage,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  requestAnimationFrame: (fn) => { const t = setTimeout(() => fn(performance.now()), 16); timers.add(t); return t; },
  cancelAnimationFrame: (t) => { clearTimeout(t); timers.delete(t); },
  performance,
});

for (const key of [
  'window', 'document', 'Node', 'Event', 'CustomEvent', 'HTMLElement', 'DocumentFragment',
]) if (dom[key]) globalThis[key] = dom[key];
globalThis.localStorage = localStorage;
globalThis.matchMedia = dom.window.matchMedia;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame;
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame;
globalThis.location = {
  origin: 'https://example.test',
  search: '',
  hash: '',
  href: 'https://example.test/',
  replace(to) { replacedWith = to; },
};

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

const $ = (id) => dom.document.getElementById(id);
const click = (id) => $(id).dispatchEvent(new dom.window.Event('click', { bubbles: true }));

// ── boot ────────────────────────────────────────────────────────────────
await import(pathToFileURL(path.join(root, 'public/js/landing.js')).href);
check('boots without throwing', true);
check('a plain visit is not redirected anywhere', replacedWith === null, String(replacedWith));

// ── both products are offered, and both lead somewhere ──────────────────
check('both halves are on the page',
  dom.document.querySelectorAll('.half').length === 2,
  `${dom.document.querySelectorAll('.half').length} halves`);
check('the reader is reachable', dom.document.querySelector('.half--rsvp a[href="/read"]') !== null);
check('the extension is reachable',
  dom.document.querySelector('.half--glide a[href="/wordglide"]') !== null);
check('each half leads with a primary action',
  [...dom.document.querySelectorAll('.half')]
    .every((h) => h.querySelector('.btn--primary') !== null));
check('neither half is named only by its colour',
  [...dom.document.querySelectorAll('.half__name')]
    .map((n) => (n.textContent || '').trim())
    .join('|') === 'RSVP Reader|WordGlide');

// ── both demos run, and they are the shipped ones ───────────────────────
check('the reader demo paints a real frame at rest',
  ($('demoFlash').textContent || '').trim().length > 0, $('demoFlash').textContent);
check('the pivot glyph is a single character',
  ($('demoFlash').querySelector('.pivot')?.firstChild?.nodeValue || '').length === 1);
check('the guide demo has words', dom.document.querySelectorAll('#glideStage .gw').length > 0);
check('the guide demo prose is real markup',
  (dom.document.querySelector('#glideStage .glide__prose')?.textContent || '')
    .trim().split(/\s+/).length > 5);

// The home page must not carry its own copy of either engine: one
// implementation, or the shop window drifts from the shop.
const landing = fs.readFileSync(path.join(root, 'public/js/landing.js'), 'utf8');
check('the home page imports the shipped demos rather than reimplementing them',
  /from '\.\/flash-demo\.js'/.test(landing) && /from '\.\/glide-demo\.js'/.test(landing));
check('the guide demo is the same module the product page mounts',
  fs.readFileSync(path.join(root, 'public/js/wordglide.js'), 'utf8')
    .includes("from './glide-demo.js'"));

// ── the theme is one shared field ───────────────────────────────────────
check('inherits the reader stored theme', dom.document.documentElement.dataset.theme === 'dark');
click('themeToggle');
check('toggling sets light', dom.document.documentElement.dataset.theme === 'light');
const prefs = JSON.parse(store.get('rsvp:prefs'));
check('the reader speed survived the visit', prefs.wpm === 700, JSON.stringify(prefs));
check('the reader chunk size survived the visit', prefs.chunk === 3, JSON.stringify(prefs));

// ── the reader moved, so every old route must still reach it ────────────
const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
const urlRedirect = (vercel.redirects || []).find((r) =>
  r.source === '/' && (r.has || []).some((h) => h.type === 'query' && h.key === 'url'));
check('vercel.json redirects /?url= to the reader',
  !!urlRedirect && urlRedirect.destination === '/read',
  JSON.stringify(urlRedirect));
check('landing.js redirects /?url= as well, in case the config is lost',
  /params\.has\('url'\)/.test(landing) && /'\/read'/.test(landing));

const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
check('the bookmarklet points at the reader, not the chooser',
  app.includes("/read?url='+encodeURIComponent(location.href)"));

check('the reader still exists to be reached',
  fs.existsSync(path.join(root, 'public/read.html')));
const read = fs.readFileSync(path.join(root, 'public/read.html'), 'utf8');
check('the reader canonicalises to its new home',
  read.includes('href="https://speedreader-app.vercel.app/read"'));
check('the home page canonicalises to the root',
  html.includes('href="https://speedreader-app.vercel.app/" />'));

// ── it is a page, not an app shell ──────────────────────────────────────
check('the page has exactly one h1', dom.document.querySelectorAll('h1').length === 1);
check('the title names the page, not the app',
  dom.document.title === 'Two ways to read faster', dom.document.title);
check('the choice is readable with scripting off',
  [...dom.document.querySelectorAll('.half__thesis')]
    .every((p) => (p.textContent || '').trim().split(/\s+/).length > 10));

for (const t of timers) clearTimeout(t);
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);

// The WordGlide product page: boot + the invariants a marketing page can
// quietly break.
//
// Three are worth more than "the button is wired":
//
//   1. The demo must never write into its own prose. That is the product claim
//      the whole page makes — the extension lights the words already on the
//      page instead of re-rendering them — so a demo that mutated its own
//      paragraph would be arguing against the thing it is demonstrating.
//   2. The Chrome Web Store button must never be a link that goes nowhere. Before the
//      listing was published it shipped as an aria-disabled span with a
//      visible "Coming soon" badge; now both are real links. There are two copies of it and they must
//      agree, because updating one and forgetting the other is exactly how a
//      dead primary CTA reaches production.
//   3. The theme control shares 'rsvp:prefs' with the reader. It has to change
//      one field, not replace the object, or a trip here silently resets the
//      speed you left the reader on.
import { parseHTML } from 'linkedom';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = fs.readFileSync(path.join(root, 'public/wordglide.html'), 'utf8');
const css = ['style.css', 'reader.css']
  .map((f) => fs.readFileSync(path.join(root, 'public', f), 'utf8')).join('\n');
const dom = parseHTML(html);

const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

// The reader was here first and left its settings behind.
store.set('rsvp:prefs', JSON.stringify({ wpm: 525, chunk: 4, theme: '' }));

const timers = new Set();
Object.assign(dom.window, {
  innerWidth: 390,
  innerHeight: 844,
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

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

const $ = (id) => dom.document.getElementById(id);
const click = (id) => $(id).dispatchEvent(new dom.window.Event('click', { bubbles: true }));
const flat = (nodes) => nodes.map((p) => (p.textContent || '').replace(/\s+/g, ' ').trim());

const proseBefore = flat([...dom.document.querySelectorAll('.glide__prose')]);

// ── boot ────────────────────────────────────────────────────────────────
await import(pathToFileURL(path.join(root, 'public/js/wordglide.js')).href);
check('boots without throwing', true);

const gw = [...dom.document.querySelectorAll('.gw')];
check('the demo has words to read', gw.length > 0, `${gw.length} words`);
check('the readout counts them', $('glideStatus').textContent === `word 1 / ${gw.length}`,
  $('glideStatus').textContent);

// Each word is its own span, so the paragraphs must still rejoin to real
// prose: no doubled space, no swallowed word, nothing split mid-token.
check('the words rejoin to the paragraphs they came from',
  gw.map((w) => w.textContent).join(' ') === proseBefore.join(' '));
check('no word is empty or carries its own whitespace',
  gw.every((w) => w.textContent && w.textContent === w.textContent.trim()));

// ── the demo does not touch the page it is demonstrating ────────────────
click('glidePlay');
gw[9].dispatchEvent(new dom.window.Event('click', { bubbles: true }));
check('clicking a word moves the guide to it',
  $('glideStatus').textContent === `word 10 / ${gw.length}`, $('glideStatus').textContent);

const cursor = dom.document.querySelector('.guide-cursor');
const box = dom.document.querySelector('.guide-box');
const trailLayer = dom.document.querySelector('.guide-trail');
check('the guide is drawn outside the prose',
  !cursor.closest('.glide__prose') && !box.closest('.glide__prose'));
check('the trail is drawn outside the prose too',
  trailLayer !== null && !trailLayer.closest('.glide__prose'));

// The shape is load-bearing: the trail is what shows the motion, and the hand
// does not leave one. Swapping the icon back would quietly remove the whole
// reason this demo runs a cursor at all.
check('the demo runs the extension dot, not its default hand',
  /<circle[^>]*r="16"/.test(cursor.innerHTML) && !/M11 17V5/.test(cursor.innerHTML),
  cursor.innerHTML.slice(0, 60));
check('driving the guide leaves the prose identical',
  flat([...dom.document.querySelectorAll('.glide__prose')]).join(' | ') === proseBefore.join(' | '));
check('no word carries a class or style the demo added',
  gw.every((w) => w.getAttribute('class') === 'gw' && !w.getAttribute('style')));

// ── modes ───────────────────────────────────────────────────────────────
const pickMode = (value) => {
  const input = dom.document.querySelector(`input[name="glideMode"][value="${value}"]`);
  input.checked = true;
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
};

check('cursor mode shows the cursor and nothing else',
  cursor.hidden === false && box.hidden === true);
pickMode('highlight');
check('highlight mode swaps to the box', cursor.hidden === true && box.hidden === false);
check('highlight mode labels the box', box.dataset.mode === 'highlight');
pickMode('outline');
check('outline mode relabels the same box', box.dataset.mode === 'outline');
pickMode('cursor');
check('cursor mode comes back', cursor.hidden === false);

// ── speed: the extension's range, not the reader's ──────────────────────
const wpm = () => parseInt($('glideWpmValue').textContent, 10);
check('opens at the extension default', wpm() === 250, String(wpm()));
for (let i = 0; i < 60; i++) click('glideWpmDown');
check('clamps at 60 wpm, not the reader 100 floor', wpm() === 60, String(wpm()));
check('the minus button disables at the floor', $('glideWpmDown').disabled === true);
for (let i = 0; i < 80; i++) click('glideWpmUp');
check('clamps at 1000 wpm', wpm() === 1000, String(wpm()));
check('the plus button disables at the ceiling', $('glideWpmUp').disabled === true);
check('the unit is still a separate span',
  $('glideWpmValue').querySelector('.stepper__unit') !== null);

// ── the store button must never be a link to nowhere ────────────────────
const stores = [...dom.document.querySelectorAll('.btn--store')];
check('the page has a store button', stores.length > 0, `${stores.length} found`);
check('every store button is either a real link or plainly marked pending',
  stores.every((el) => {
    const href = el.getAttribute('href');
    const live = el.tagName === 'A' && href && href !== '#' && !el.classList.contains('is-pending');
    const pending = el.tagName !== 'A'
      && el.classList.contains('is-pending')
      && el.getAttribute('aria-disabled') === 'true';
    return live || pending;
  }),
  stores.map((el) => `${el.tagName}${el.classList.contains('is-pending') ? '.pending' : ''}`).join(' '));
check('every pending store button carries a visible Coming soon badge',
  stores.filter((el) => el.classList.contains('is-pending'))
    .every((el) => /coming soon/i.test(el.parentElement?.textContent || '')));
// Two copies of the same button. Flipping one and forgetting the other is
// exactly how a dead CTA survives a launch, so they have to agree.
check('the store buttons all agree with each other',
  new Set(stores.map((el) => `${el.tagName}|${el.classList.contains('is-pending')}`)).size === 1);
check('while pending, there is a route that works today',
  !stores.some((el) => el.classList.contains('is-pending'))
  || /building it from\s+source/i.test(dom.document.body.textContent || '')
  && dom.document.querySelector('a[href*="github.com/6D-pixel/wordglide"]') !== null);

// ── theme: one shared field, changed in place ───────────────────────────
check('inherits the reader stored theme', dom.document.documentElement.dataset.theme === '');
click('themeToggle');
check('toggling sets dark', dom.document.documentElement.dataset.theme === 'dark');
check('the label names the next state',
  $('themeToggle').getAttribute('aria-label') === 'Switch to light theme');
click('themeToggle');
check('toggling back sets light', dom.document.documentElement.dataset.theme === 'light');

const prefs = JSON.parse(store.get('rsvp:prefs'));
check('the reader speed survived the visit', prefs.wpm === 525, JSON.stringify(prefs));
check('the reader chunk size survived the visit', prefs.chunk === 4, JSON.stringify(prefs));
check('only the theme changed', prefs.theme === 'light', JSON.stringify(prefs));

// ── it is a page, not an app shell ──────────────────────────────────────
check('the prose is real markup, readable with scripting off',
  proseBefore.length > 0 && proseBefore.every((p) => p.split(' ').length > 5));
check('canonical uses the clean path',
  (dom.document.querySelector('link[rel=canonical]')?.getAttribute('href') || '')
    .endsWith('/wordglide'));
check('the reader is linked from the page',
  dom.document.querySelectorAll('a[href="/"]').length > 0);

// ── the nav is the switch, so it has to work on both pages ──────────────
// It also has to disappear while words are moving. The reader's whole
// direction is that the chrome leaves once playback starts; a nav bar that
// stayed would be the one thing on screen contradicting it.
const reader = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
for (const [label, src] of [['the product page', html], ['the reader', reader]]) {
  const { document: d } = parseHTML(src);
  const nav = d.querySelector('header.nav');
  check(`${label} carries the nav`, nav !== null);
  check(`${label} nav reaches the reader`, nav?.querySelector('a[href="/"]') !== null);
  check(`${label} nav reaches the extension`,
    nav?.querySelector('a[href="/wordglide"]') !== null);
  check(`${label} nav marks where you are`,
    nav?.querySelectorAll('[aria-current="page"]').length === 1,
    String(nav?.querySelectorAll('[aria-current="page"]').length));
  // .topbar is what §4 hides in every reading state. The nav must keep it.
  check(`${label} nav inherits the chrome that hides while reading`,
    nav?.classList.contains('topbar') === true);
}
check('the reading states still hide the bar',
  /body\[data-state="reading"\] \.topbar/.test(css));
check('the current page is not marked by colour alone',
  /\.nav__link\.is-current \{[^}]*font-weight/.test(css));

const sitemap = fs.readFileSync(path.join(root, 'public/sitemap.xml'), 'utf8');
check('the sitemap lists the extension page', sitemap.includes('/wordglide'));
check('the sitemap does not list the retired /read', !sitemap.includes('/read<'));

// /read was published for a day. Anyone who bookmarked it must still land.
const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
check('/read still reaches the reader',
  (vercel.redirects || []).some((r) => r.source === '/read' && r.destination === '/'));
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
check('the bookmarklet points at the root again',
  app.includes("/?url='+encodeURIComponent(location.href)"));

// ── CSS invariants ──────────────────────────────────────────────────────
// --glide is this page's signal. It has to be defined in all four theme
// blocks for the same reason every other token is: the in-page toggle must
// win in both directions, not merely follow the system.
const blocks = [
  [':root light', /:root \{[\s\S]*?\n\}/],
  ['prefers dark', /@media \(prefers-color-scheme: dark\) \{[\s\S]*?\n\}/],
  ['[data-theme=dark]', /:root\[data-theme="dark"\] \{[\s\S]*?\n\}/],
  ['[data-theme=light]', /:root\[data-theme="light"\] \{[\s\S]*?\n\}/],
];
for (const [label, re] of blocks) {
  check(`--glide is defined under ${label}`, /--glide:\s*#/i.test(re.exec(css)?.[0] || ''));
  check(`--dot is defined under ${label}`, /--dot:\s*#/i.test(re.exec(css)?.[0] || ''));
}

// The reader's direction survives only while --signal means "the anchor, and
// nothing else". The marketing section brings its own colour for the guide,
// and uses --signal only to mark which half of the home page is the reader.
const section12 = css.slice(css.indexOf('/* 12. THE PRODUCT PAGE'));
check('section 12 exists', section12.length > 0);
check('the guide never borrows the reader anchor colour',
  !/\.guide-[a-z]+[^{]*\{[^}]*var\(--signal\)/.test(section12));
check('the guide is pointer-transparent, like the extension overlay',
  /\.glide__layer \{[^}]*pointer-events:\s*none/.test(section12));

// A grid or flex container makes an item of every child, and the children of an
// install step are the <a>, the <code> and the <strong> inside its sentence.
// That shipped: each one was promoted out of the text into the 1.5rem ordinal
// track and overprinted the words beside it. The ordinal is out of flow now.
check('an install step is not a grid or flex container',
  !/\.steps li \{[^}]*display:\s*(?:grid|flex)/.test(section12));
check('the ordinal is positioned out of the step, not tracked beside it',
  /\.steps li::before \{[^}]*position:\s*absolute/.test(section12));

// The front page hides the native cursor. Two rules make that safe and both
// have to survive: the text fields keep their caret, and every rule is scoped
// to a class that only cursor.js sets, so a page without it is untouched.
check('hiding the cursor is scoped to .has-pointer',
  /body\.has-pointer[\s\S]{0,60}cursor:\s*none/.test(css)
  && !/\n\s*\*\s*\{[^}]*cursor:\s*none/.test(css));
check('text fields keep their caret under the custom pointer',
  /body\.has-pointer textarea \{ cursor: text/.test(css));
check('both pages take the custom pointer',
  html.includes('js/cursor.js') && reader.includes('js/cursor.js'));
// The demonstration panel draws the real guide. A second red dot roaming the
// same box would be arguing against the claim the page is making, so the
// pointer gives that panel back to the browser — in CSS and in the shape it
// picks, because either one alone leaves half a cursor behind.
check('the pointer cedes the demonstration panel',
  /body\.has-pointer \.glide__page[\s\S]{0,80}cursor:\s*auto/.test(css)
  && /\[data-shape="cede"\] \.pointer__dot/.test(css));

// ── the footer ──────────────────────────────────────────────────────────
// Same component on both pages, and its job is the other product: whichever
// page you are on, the footer offers the one you are not.
for (const [label, src, here, there] of [
  ['the product page', html, '/wordglide', '/'],
  ['the reader', reader, '/', '/wordglide'],
]) {
  const { document: d } = parseHTML(src);
  const foot = d.querySelector('footer.sitefoot');
  check(`${label} carries the footer`, foot !== null);
  check(`${label} footer offers the other product`,
    foot?.querySelector(`a.sitefoot__cross[href="${there}"]`) !== null);
  check(`${label} footer does not link back to itself`,
    foot?.querySelector(`a.sitefoot__cross[href="${here}"]`) === null);
  check(`${label} footer names both sources`,
    foot?.querySelectorAll('a[href^="https://github.com/6D-pixel/"]').length === 2,
    String(foot?.querySelectorAll('a[href^="https://github.com/6D-pixel/"]').length));
  check(`${label} footer carries the dot at the anchor`,
    foot?.querySelector('.sitefoot__dot') !== null
    && foot?.classList.contains('rule-lit-before') === true);
}
check('the footer dot sits on --anchor, not a number of its own',
  /\.sitefoot__dot \{[^}]*left:\s*var\(--anchor\)/.test(css));
// One stylesheet dresses three pages; a bare element selector in §12 would
// reach into the reader's own text view.
check('section 12 styles no bare element selector',
  !/\n(?:code|p|h2|h3|ul|li|table|a)\s*[,{]/.test(section12));

for (const t of timers) clearTimeout(t);
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);

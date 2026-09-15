// The WordGlide page: boot + invariants. Loads the real wordglide.html into a
// linkedom DOM, imports js/wordglide.js unchanged, and drives the controls.
//
// Two things here are worth more than the usual "the button is wired" check:
//
//   1. The demo must never write into the prose. That is the product claim the
//      whole page makes — the extension lights the words already on the page
//      instead of re-rendering them — so a demo that mutated its own paragraph
//      would be arguing against the thing it is demonstrating.
//   2. The theme control shares 'rsvp:prefs' with the reader. It has to change
//      one field, not replace the object, or a trip to this page silently
//      resets the speed you left the reader on.
import { parseHTML } from 'linkedom';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = fs.readFileSync(path.join(root, 'public/wordglide.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'public/style.css'), 'utf8');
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

// The prose exactly as it is written in the markup, before anything runs.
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
const rejoined = gw.map((w) => w.textContent).join(' ');
check('the words rejoin to the paragraphs they came from',
  rejoined === proseBefore.join(' '),
  rejoined.slice(0, 60));
check('no word is empty or carries its own whitespace',
  gw.every((w) => w.textContent && w.textContent === w.textContent.trim()));

// ── the demo does not touch the page it is demonstrating ────────────────
click('glidePlay');
gw[9].dispatchEvent(new dom.window.Event('click', { bubbles: true }));
check('clicking a word moves the guide to it',
  $('glideStatus').textContent === `word 10 / ${gw.length}`, $('glideStatus').textContent);

for (const el of [$('guideCursor'), $('guideBox')]) {
  check('the guide is drawn outside the prose', !el.closest('.glide__prose'));
}

const proseAfter = flat([...dom.document.querySelectorAll('.glide__prose')]);
check('driving the guide leaves the prose identical',
  proseAfter.join(' | ') === proseBefore.join(' | '));
check('no word carries a class or style the demo added',
  gw.every((w) => w.getAttribute('class') === 'gw' && !w.getAttribute('style')));

// ── modes ───────────────────────────────────────────────────────────────
const pickMode = (value) => {
  const input = dom.document.querySelector(`input[name="glideMode"][value="${value}"]`);
  input.checked = true;
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
};

check('cursor mode shows the cursor and nothing else',
  $('guideCursor').hidden === false && $('guideBox').hidden === true);
pickMode('highlight');
check('highlight mode swaps to the box',
  $('guideCursor').hidden === true && $('guideBox').hidden === false);
check('highlight mode labels the box', $('guideBox').dataset.mode === 'highlight');
pickMode('outline');
check('outline mode relabels the same box', $('guideBox').dataset.mode === 'outline');
pickMode('cursor');
check('cursor mode comes back', $('guideCursor').hidden === false);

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

// ── the page is a page, not an app shell ────────────────────────────────
check('the prose is real markup, readable with scripting off',
  proseBefore.length > 0 && proseBefore.every((p) => p.split(' ').length > 5));
check('canonical uses the clean path',
  (dom.document.querySelector('link[rel=canonical]')?.getAttribute('href') || '')
    .endsWith('/wordglide'));
check('the reader is linked back from the page',
  dom.document.querySelectorAll('a[href="/"]').length > 0);

const sitemap = fs.readFileSync(path.join(root, 'public/sitemap.xml'), 'utf8');
check('the page is in the sitemap', sitemap.includes('/wordglide'));

const index = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
check('the reader links to it, or nobody will ever find it',
  index.includes('href="/wordglide"'));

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
  const block = re.exec(css)?.[0] || '';
  check(`--glide is defined under ${label}`, /--glide:\s*#/i.test(block));
}

// The reader's direction survives only while --signal means "the anchor, and
// nothing else". WordGlide's page therefore brings its own colour.
const section12 = css.slice(css.indexOf('/* 12. WORDGLIDE PAGE'));
check('the wordglide page never borrows the reader anchor colour',
  section12.length > 0 && !/var\(--signal\)/.test(section12));
check('the guide is pointer-transparent, like the extension overlay',
  /\.glide__layer \{[^}]*pointer-events:\s*none/.test(section12));

for (const t of timers) clearTimeout(t);
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);

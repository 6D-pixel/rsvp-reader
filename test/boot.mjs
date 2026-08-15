// Boot + state-machine test. Loads the real index.html into a linkedom DOM,
// shims the handful of browser APIs app.js needs, imports app.js unchanged and
// drives it through every state. No network, no browser.
//
// This exists because a typo in a handler is invisible to `node --check` and
// only shows up as a dead button in production.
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

const timers = new Set();
Object.assign(dom.window, {
  innerWidth: 390,
  innerHeight: 844,
  localStorage,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  getComputedStyle: () => ({ fontSize: '32px', getPropertyValue: () => '' }),
  requestAnimationFrame: (fn) => { const t = setTimeout(() => fn(performance.now()), 16); timers.add(t); return t; },
  cancelAnimationFrame: (t) => { clearTimeout(t); timers.delete(t); },
  history: { replaceState() {} },
  performance,
});

for (const key of [
  'window', 'document', 'Node', 'Event', 'CustomEvent', 'HTMLElement', 'DocumentFragment',
]) if (dom[key]) globalThis[key] = dom[key];
globalThis.localStorage = localStorage;
globalThis.matchMedia = dom.window.matchMedia;
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame;
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame;
globalThis.history = dom.window.history;
globalThis.location = { origin: 'https://example.test', search: '', href: 'https://example.test/' };
globalThis.fetch = async () => { throw new Error('the boot test must not hit the network'); };

// linkedom elements have no layout; app.js already falls back on 0 widths.
//
// focus() and scrollIntoView() are modelled rather than stubbed away, because
// the interaction BETWEEN them is a real source of bugs: a browser scrolls a
// focused element into view unless preventScroll is passed, so a focus() after
// a scrollIntoView() silently wins. Stubbing focus as a no-op hides that
// entirely. `lastScrolledTo` records whichever call scrolled last.
let lastScrolledTo = null;
const whatScrolled = () => lastScrolledTo;
dom.Element.prototype.scrollIntoView = function () { lastScrolledTo = this; };
dom.Element.prototype.focus = function (opts) {
  if (!opts || !opts.preventScroll) lastScrolledTo = this;
};
dom.window.addEventListener = dom.window.addEventListener || (() => {});

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

const $ = (id) => dom.document.getElementById(id);
const state = () => dom.document.body.dataset.state;
const click = (id) => $(id).dispatchEvent(new dom.window.Event('click', { bubbles: true }));

function key(k, target) {
  const ev = new dom.window.Event('keydown', { bubbles: true, cancelable: true });
  ev.key = k;
  ev.preventDefault = () => {};
  ev.stopPropagation = () => {};
  (target || dom.document.body).dispatchEvent(ev);
}

// ── boot ────────────────────────────────────────────────────────────────
await import(pathToFileURL(path.join(root, 'public/app.js')).href);
check('boots without throwing', true);
check('starts idle', state() === 'idle', state());
check('bookmarklet href built', /encodeURIComponent/.test($('bookmarklet').getAttribute('href') || ''));

// ── load pasted prose ───────────────────────────────────────────────────
const prose = [
  'The anchor is the load-bearing fix.',
  'Peek converts the fatal failure mode into a two second recovery, which is the point.',
  'Nothing else in this category has it; that is the whole differentiator.',
].join('\n');
$('sourceInput').value = prose;
$('sourceForm').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));

check('plays after load', state() === 'reading', state());
check('title rendered', ($('docTitle').textContent || '').length > 0);
check('progress segments built', $('progressTrack').children.length > 0);
check('flash painted', ($('flash').textContent || '').trim().length > 0);
check('keyhint shown on first run', $('keyHint').hidden === false);

// ── pause / peek round trip ─────────────────────────────────────────────
key(' ');
check('space pauses', state() === 'paused', state());
key('ArrowDown');
check('down arrow peeks', state() === 'peek', state());
check('peek shows the paragraph', ($('peekProse').textContent || '').length > 0);
check('peek highlights the current words', $('peekProse').querySelector('.peek-current') !== null);
key('ArrowDown');
check('down arrow resumes from peek', state() === 'reading', state());

// ── chrome auto-hide must re-arm after a keypress (finding 5) ───────────
const hasChrome = () => dom.document.body.classList.contains('chrome-on');
key('ArrowUp');
check('keypress reveals chrome', hasChrome());
await new Promise((r) => setTimeout(r, 1500));
check('chrome fades again after a keypress', !hasChrome());

// ── seeking ─────────────────────────────────────────────────────────────
key(' ');
for (let i = 0; i < 40; i++) key('ArrowRight');
const atEnd = $('sectionLabel').textContent;
for (let i = 0; i < 40; i++) key('ArrowLeft');
check('seeking both ways keeps a valid position',
  state() === 'paused' && ($('timeLeft').textContent || '').length > 0, atEnd);

// keyboard activation of the rail must NOT jump to word 0 (finding 4)
key('ArrowRight', $('progress'));
key('ArrowRight', $('progress'));
const beforeEnter = $('progress').getAttribute('aria-valuenow');
$('progress').dispatchEvent(Object.assign(new dom.window.Event('click', { bubbles: true }), { detail: 0, clientX: 0 }));
check('keyboard click on the rail does not seek to zero',
  $('progress').getAttribute('aria-valuenow') === beforeEnter, `${beforeEnter} -> ${$('progress').getAttribute('aria-valuenow')}`);

// ── read as text + follow-along highlight ───────────────────────────────
click('readAsTextBtn');
check('text view opens', $('textView').hidden === false);
check('text view renders blocks', $('textViewBody').children.length > 0);

const spans = () => [...$('textViewBody').querySelectorAll('.tw')];
const lit = () => $('textViewBody').querySelectorAll('.tw--on');

check('text is split into followable spans', spans().length > 0, `${spans().length} spans`);
check('opens paused', $('textPlayGlyph').textContent === '▶');
check('exactly one span highlighted on open', lit().length === 1);

// The highlight must land where the flash reader had got to, not at the top.
const firstLit = spans().indexOf(lit()[0]);
check('highlight starts at the reader position, not the top', firstLit > 0, `span #${firstLit}`);

// …and the view must actually be scrolled there. This regressed once: the
// scroll ran, then focus() on the close button (which sits at the top of the
// scroll container) pulled the view straight back up.
check('opening scrolls to the highlighted words',
  whatScrolled() === lit()[0],
  whatScrolled() === $('textViewClose')
    ? 'scrolled to the close button instead — focus() undid it'
    : (whatScrolled() ? 'scrolled to ' + whatScrolled().tagName : 'nothing scrolled'));

// Pressing play advances the highlight on the WPM clock.
click('textPlayBtn');
check('play flips the control to pause', $('textPlayGlyph').textContent === '❚❚');
await new Promise((r) => setTimeout(r, 900));
const after = spans().indexOf(lit()[0]);
check('highlight advances while playing', after > firstLit, `${firstLit} -> ${after}`);
check('still exactly one span highlighted', lit().length === 1);

click('textPlayBtn');
const paused = spans().indexOf(lit()[0]);
await new Promise((r) => setTimeout(r, 500));
check('pause stops the highlight', spans().indexOf(lit()[0]) === paused, `held at ${paused}`);

// The highlight is a single sliding element, not a class hopping between
// spans — one marker exists and it is never duplicated per render.
check('a single sliding marker is rendered',
  $('textViewBody').querySelectorAll('.tw-marker').length === 1,
  `${$('textViewBody').querySelectorAll('.tw-marker').length} markers`);

// Theme must be reachable from the views you actually read in, not just home.
// It is one persistent control now, so the assertion is that the SAME button
// still works while the text view is open — it used to be unreachable here.
const themeNow = () => dom.document.documentElement.dataset.theme;
const beforeText = themeNow();
click('themeToggle');
check('theme can be changed from the text view', themeNow() !== beforeText,
  `${beforeText || '(system)'} -> ${themeNow()}`);
check('the theme control is outside the chrome that fades while reading',
  !$('themeToggle').closest('.chrome') && !$('themeToggle').closest('.topbar'));

click('textViewClose');
check('text view closes', $('textView').hidden === true);

const beforeReader = themeNow();
click('themeToggle');
check('theme can be changed while reading', themeNow() !== beforeReader,
  `${beforeReader} -> ${themeNow()}`);

// ── finish → read again (finding 1) ─────────────────────────────────────
key('End', $('progress'));
key(' ');
await new Promise((r) => setTimeout(r, 4000));
check('reaches the finished state', state() === 'finished', state());
check('finished shows elapsed', ($('finElapsed').textContent || '') !== '0:00', $('finElapsed').textContent);
check('finished shows a recap', $('finRecap').children.length > 0);
check('read-again names its speed', /Read again at \d+ wpm/.test($('readAgainBtn').textContent || ''));

click('readAgainBtn');
check('"Read again" actually restarts', state() === 'reading', state());
check('"Read again" is back at the top', $('progress').getAttribute('aria-valuenow') === '0');

// ── back to idle ────────────────────────────────────────────────────────
key('Escape');
check('escape returns to idle', state() === 'idle', state());
check('demo does not run for a returning reader',
  dom.document.body.classList.contains('first-run') === false);

for (const t of timers) clearTimeout(t);
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);

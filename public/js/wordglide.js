/* =========================================================================
   WordGlide page — the theme control, and the live demonstration.

   The demonstration is the reader's hero turned inside out. There, the column
   is fixed and the document is pulled through it; here the document is fixed
   and a guide is pulled through that. Both run at a real words-per-minute
   clock with the real punctuation weights, because a demo that fakes its
   timing is a demo that lies about the product.

   The timings below are not invented for the web page. They are the
   extension's own numbers, read out of wordglide/src/core.ts:
     base            60000 / wpm
     clause  , ; :   x1.25
     sentence . ! ?  x1.5   (abbreviations excluded)
     paragraph end   x1.8
     travel          min(130ms, duration * 0.3), and 0 across a line break
     line settle     120ms held before the guide moves on the new line
   If those ever drift apart, this file is the copy that is wrong.

   Invariant, and the whole point of the page: the guide is drawn in
   #glideLayer and never touches the prose. No word is wrapped, restyled or
   replaced while the demo runs — exactly what the extension does to an
   article. If this file ever writes to a .gw element, the demo is no longer
   demonstrating the product.
   ========================================================================= */

const $ = (id) => document.getElementById(id);

/* ── theme — the one preference this page shares with the reader ────────── */

/* app.js owns 'rsvp:prefs' and stores wpm, chunk and theme in it. Read,
   change the single field, write back: dropping the object and writing a
   fresh one would silently reset the speed the reader was left on. */
const PREFS_KEY = 'rsvp:prefs';

function readPrefs() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(PREFS_KEY) || '');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function prefersDark() {
  return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme || '';
  const dark = theme ? theme === 'dark' : prefersDark();
  const toggle = $('themeToggle');
  if (toggle) toggle.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
}

function wireTheme() {
  const toggle = $('themeToggle');
  applyTheme(readPrefs().theme);
  if (!toggle) return;
  toggle.addEventListener('click', () => {
    const prefs = readPrefs();
    const dark = prefs.theme ? prefs.theme === 'dark' : prefersDark();
    prefs.theme = dark ? 'light' : 'dark';
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* quota, private mode, disabled storage — never fatal */
    }
    applyTheme(prefs.theme);
  });
}

/* ── the guide ──────────────────────────────────────────────────────────── */

const WPM_MIN = 60, WPM_MAX = 1000, WPM_STEP = 25, WPM_DEFAULT = 250;
const SETTLE_MS = 120;          // held at a new line before the guide moves on
const CURSOR_PX = 24;           // the extension's default hand size

/* The extension's default cursor, verbatim from src/guide.ts — same path,
   same viewBox, same #fffdf5 fill and 2px stroke. */
const HAND = '<svg viewBox="0 0 32 32" fill="#fffdf5" stroke="currentColor" stroke-width="2"'
  + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M11 17V5a3 3 0 0 1 6 0v8a2.5 2.5 0 0 1 5 0v2a2.5 2.5 0 0 1 5 0v2a2 2 0 0 1 4 0v5c0'
  + ' 4-3 8-7 8h-8c-2.5 0-4-1-5.5-3L4 20a2.7 2.7 0 0 1 4-3.5l3 3.5Z" transform="translate(-1 0)'
  + ' scale(.97)"/></svg>';

/* Where the fingertip sits inside the 32-unit box, as a fraction of the
   rendered size. guide.ts: anchorX .394, anchorY (1.94 - thickness * .485)/32
   — at the default 2px stroke that is 0.97/32. The tip therefore lands on the
   sweep position, one pixel under the text, at any cursor size. */
const HAND_ANCHOR_X = 0.394;
const HAND_ANCHOR_Y = (1.94 - 2 * 0.485) / 32;

const ABBREV = /^(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|eg|ie|e|g|i)$/i;

const demo = {
  words: [],
  geo: [],
  para: [],
  idx: 0,
  wpm: WPM_DEFAULT,
  mode: 'cursor',
  playing: false,
  raf: 0,
  wordStart: 0,   // performance.now() at which the current word's clock began
  reduced: false,
  started: false, // the one automatic start; never auto-resumes after that
};

/* Trailing punctuation drives the pause, so it has to be read off the token
   the same way the extension reads it: the run of non-letters at the end. */
function weightFor(i) {
  const text = demo.words[i].textContent || '';
  const match = /[^\p{L}\p{N}]+$/u.exec(text);
  const punct = match ? match[0] : '';
  const bare = punct ? text.slice(0, -punct.length) : text;
  let weight = 1;
  if (/[,;:]/.test(punct)) weight = 1.25;
  if (/[!?]/.test(punct)
      || (/\./.test(punct) && !ABBREV.test(bare) && !/^\d+(?:\.\d+)*$/.test(bare))) weight = 1.5;
  if (demo.para[i] !== demo.para[i + 1] && i + 1 < demo.words.length) weight = 1.8;
  return weight;
}

const durationFor = (i) => (60000 / demo.wpm) * weightFor(i);

/* A line break is a change in the top edge big enough not to be a stray
   descender or a differently-sized glyph: half a line is the safe threshold. */
function sameLine(a, b) {
  const ga = demo.geo[a], gb = demo.geo[b];
  if (!ga || !gb) return true;
  return Math.abs(ga.y - gb.y) < Math.max(ga.h, gb.h) * 0.5;
}

const settleFor = (i) => (i > 0 && !sameLine(i - 1, i) ? SETTLE_MS : 0);

/* How long the highlight/outline box takes to move ONTO word i. guide.ts
   decides this from the line it is leaving and the line it is arriving at —
   not from where it goes next — and zeroes it across a line break, because a
   diagonal sweep back to the left margin draws a line straight through every
   word in between. */
function travelFor(i) {
  if (demo.reduced) return 0;
  if (i > 0 && !sameLine(i - 1, i)) return 0;
  return Math.min(130, durationFor(i) * 0.3);
}

function measure() {
  const layer = $('glideLayer');
  if (!layer || typeof layer.getBoundingClientRect !== 'function') return;
  const base = layer.getBoundingClientRect();
  demo.geo = demo.words.map((w) => {
    const r = w.getBoundingClientRect();
    return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
  });
}

/* Draw only. Never called with a side effect on the prose. */
function draw(progress) {
  const cursor = $('guideCursor');
  const box = $('guideBox');
  const g = demo.geo[demo.idx];
  if (!cursor || !box) return;

  // Which guide is on, and which it is, are state — set them before the
  // geometry check, so a page that has not been laid out yet still reports
  // the mode it is in rather than the one it was in.
  cursor.hidden = demo.mode !== 'cursor';
  box.hidden = demo.mode === 'cursor';
  if (demo.mode !== 'cursor') box.dataset.mode = demo.mode;
  if (!g || (!g.w && !g.h)) return;   // no layout yet, or a DOM without one

  if (demo.mode === 'cursor') {
    const next = demo.geo[demo.idx + 1];
    // guide.ts: sweep to the next word's leading edge when it is on this line
    // and to the right; otherwise run out to this word's trailing edge.
    const to = (next && sameLine(demo.idx, demo.idx + 1) && next.x >= g.x + g.w)
      ? next.x
      : g.x + g.w;
    const x = g.x + (to - g.x) * (demo.reduced ? 0 : progress);
    const edge = g.y + g.h + 1;
    cursor.style.width = `${CURSOR_PX}px`;
    cursor.style.height = `${CURSOR_PX}px`;
    cursor.style.transform = `translate3d(${x - CURSOR_PX * HAND_ANCHOR_X}px, `
      + `${edge - CURSOR_PX * HAND_ANCHOR_Y}px, 0)`;
    return;
  }

  // guide.ts sizes every fragment the same way, in both modes: 2px of slack
  // each side and 1px above, so a highlight clears the descenders.
  box.style.width = `${g.w + 4}px`;
  box.style.height = `${g.h + 2}px`;
  box.style.transform = `translate3d(${g.x - 2}px, ${g.y - 1}px, 0)`;
}

function setBoxTransition(i) {
  const box = $('guideBox');
  if (!box) return;
  const ms = travelFor(i);
  box.style.transitionDuration = ms ? `${ms}ms` : '0ms';
}

function renderStatus() {
  const status = $('glideStatus');
  if (status) status.textContent = `word ${demo.idx + 1} / ${demo.words.length}`;
}

function frame(now) {
  demo.raf = 0;
  if (!demo.playing) return;

  const total = settleFor(demo.idx) + durationFor(demo.idx);
  const elapsed = now - demo.wordStart;

  if (elapsed >= total) {
    const next = demo.idx + 1 >= demo.words.length ? 0 : demo.idx + 1;
    // A stall extends the schedule; it never skips a word and never replays
    // the backlog at frame rate. Re-base on the deadline we just passed while
    // we are near it, and on now once we are more than a word behind — which
    // is a throttled tab, not a reading pace anybody asked for.
    demo.wordStart = (elapsed - total > total || next === 0) ? now : demo.wordStart + total;
    goTo(next, { keepClock: true });
  } else {
    const settle = settleFor(demo.idx);
    const progress = elapsed <= settle ? 0
      : Math.min(1, (elapsed - settle) / durationFor(demo.idx));
    draw(progress);
  }

  if (demo.playing) demo.raf = requestAnimationFrame(frame);
}

function goTo(i, opts = {}) {
  demo.idx = Math.max(0, Math.min(demo.words.length - 1, i));
  if (!opts.keepClock) demo.wordStart = performance.now();
  setBoxTransition(demo.idx);
  draw(0);
  renderStatus();
}

function setPlaying(on) {
  demo.playing = !!on && demo.words.length > 0;
  const root = $('glide');
  const glyph = $('glidePlayGlyph');
  const btn = $('glidePlay');
  if (root) root.dataset.playing = String(demo.playing);
  if (glyph) glyph.textContent = demo.playing ? '❚❚' : '▶';
  if (btn) btn.setAttribute('aria-label', demo.playing ? 'Pause the demonstration' : 'Play the demonstration');

  if (demo.playing) {
    demo.wordStart = performance.now();
    if (!demo.raf && typeof requestAnimationFrame === 'function') {
      demo.raf = requestAnimationFrame(frame);
    }
  } else if (demo.raf) {
    cancelAnimationFrame(demo.raf);
    demo.raf = 0;
  }
}

function setMode(mode) {
  demo.mode = mode;
  setBoxTransition(demo.idx);
  draw(0);
}

function setWpm(next) {
  demo.wpm = Math.max(WPM_MIN, Math.min(WPM_MAX, next));
  const value = $('glideWpmValue');
  if (value) {
    value.textContent = `${demo.wpm} `;
    const unit = document.createElement('span');
    unit.className = 'stepper__unit';
    unit.textContent = 'wpm';
    value.append(unit);
  }
  const down = $('glideWpmDown'), up = $('glideWpmUp');
  if (down) down.disabled = demo.wpm <= WPM_MIN;
  if (up) up.disabled = demo.wpm >= WPM_MAX;
  setBoxTransition(demo.idx);
}

function wireDemo() {
  const page = $('glidePage');
  const root = $('glide');
  if (!page || !root) return;

  demo.words = Array.from(page.querySelectorAll('.gw'));
  if (!demo.words.length) return;

  const paras = Array.from(page.querySelectorAll('.glide__prose'));
  demo.para = demo.words.map((w) => paras.findIndex((p) => p.contains(w)));

  demo.reduced = !!(window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const cursor = $('guideCursor');
  if (cursor) cursor.innerHTML = HAND;   // ours, not article text — never user data

  setWpm(WPM_DEFAULT);
  measure();
  goTo(0);

  $('glidePlay')?.addEventListener('click', () => setPlaying(!demo.playing));

  root.querySelectorAll('input[name="glideMode"]').forEach((input) => {
    input.addEventListener('change', () => { if (input.checked) setMode(input.value); });
  });

  $('glideWpmDown')?.addEventListener('click', () => setWpm(demo.wpm - WPM_STEP));
  $('glideWpmUp')?.addEventListener('click', () => setWpm(demo.wpm + WPM_STEP));

  // Click a word to read from there — the extension's "set start word", which
  // is the interaction that only exists because the page is still the page.
  page.addEventListener('click', (e) => {
    const word = e.target.closest?.('.gw');
    if (word) {
      goTo(demo.words.indexOf(word));
      setPlaying(true);
    } else {
      setPlaying(!demo.playing);
    }
  });

  // Scoped to the demo, so space still scrolls the document everywhere else.
  page.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      setPlaying(!demo.playing);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setPlaying(false);
      goTo(demo.idx + 1 >= demo.words.length ? 0 : demo.idx + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setPlaying(false);
      goTo(demo.idx - 1 < 0 ? demo.words.length - 1 : demo.idx - 1);
    }
  });

  // Geometry is cached, so anything that can reflow the prose invalidates it.
  const reflow = () => { measure(); draw(0); };
  window.addEventListener('resize', reflow);
  if (typeof ResizeObserver === 'function') new ResizeObserver(reflow).observe(page);
  document.fonts?.ready.then(reflow).catch(() => {});

  // Playing to an empty room is the one thing the extension refuses to do.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) setPlaying(false);
  });
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver((entries) => {
      for (const entry of entries) {
        // Out of view pauses; coming back does not resume. A guide that
        // restarts itself behind your back is the behaviour the extension
        // deliberately refuses, and the demo should not contradict it.
        if (!entry.isIntersecting) setPlaying(false);
        else if (!demo.reduced && !demo.started) { demo.started = true; setPlaying(true); }
      }
    }, { threshold: 0.4 }).observe(page);
  } else if (!demo.reduced) {
    setPlaying(true);
  }
}

wireTheme();
wireDemo();

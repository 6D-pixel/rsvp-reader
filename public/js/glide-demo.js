/* =========================================================================
   The WordGlide demonstration, mounted on any element that holds a paragraph
   of .gw word spans and a #glideLayer overlay. Used twice: small, on the home
   page beside the reader's gate, and full size on /wordglide.

   Its timings and geometry are not invented for the web. They are the
   extension's own numbers, read out of wordglide/src/core.ts and src/guide.ts:

     base            60000 / wpm        (default 250, range 60-1000)
     clause  , ; :   x1.25
     sentence . ! ?  x1.5   (abbreviations excluded)
     paragraph end   x1.8
     cursor          linear sweep across the whole word, leading edge to the
                     next word's leading edge, driven off the reading clock
     box travel      min(130ms, duration * 0.3), 0 across a line break
     line settle     120ms held before the guide moves on the new line
     hand anchor     x .394, y (1.94 - stroke * .485) / 32, tip 1px under text

   If those ever drift apart, this file is the copy that is wrong.

   The invariant the whole page rests on: the guide is drawn in the overlay
   and NEVER touches the prose. No word is wrapped, restyled or replaced while
   this runs — exactly what the extension does to an article. If this file
   ever writes to a .gw element, it has stopped demonstrating the product.
   ========================================================================= */

export const WPM_MIN = 60;
export const WPM_MAX = 1000;
export const WPM_STEP = 25;
export const WPM_DEFAULT = 250;

const SETTLE_MS = 120;

/* The extension's default cursor, verbatim from src/guide.ts — same path,
   same viewBox, same #fffdf5 fill and 2px stroke. */
const HAND = '<svg viewBox="0 0 32 32" fill="#fffdf5" stroke="currentColor" stroke-width="2"'
  + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M11 17V5a3 3 0 0 1 6 0v8a2.5 2.5 0 0 1 5 0v2a2.5 2.5 0 0 1 5 0v2a2 2 0 0 1 4 0v5c0'
  + ' 4-3 8-7 8h-8c-2.5 0-4-1-5.5-3L4 20a2.7 2.7 0 0 1 4-3.5l3 3.5Z" transform="translate(-1 0)'
  + ' scale(.97)"/></svg>';

const HAND_ANCHOR_X = 0.394;
const HAND_ANCHOR_Y = (1.94 - 2 * 0.485) / 32;

const ABBREV = /^(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|eg|ie|e|g|i)$/i;

export function mountGlide(page, options = {}) {
  const layer = page.querySelector('.glide__layer');
  const cursor = page.querySelector('.guide-cursor');
  const box = page.querySelector('.guide-box');
  const words = Array.from(page.querySelectorAll('.gw'));
  if (!layer || !cursor || !box || !words.length) return null;

  const paras = Array.from(page.querySelectorAll('.glide__prose'));
  const para = words.map((w) => paras.findIndex((p) => p.contains(w)));
  const cursorPx = options.cursorSize || 24;
  const reduced = !!(window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  cursor.innerHTML = HAND;   // ours, not page content — never user data

  let geo = [];
  let idx = 0;
  let wpm = options.wpm || WPM_DEFAULT;
  let mode = options.mode || 'cursor';
  let playing = false;
  let raf = 0;
  let wordStart = 0;
  let started = false;

  /* Trailing punctuation drives the pause, so it is read off the token the
     same way the extension reads it: the run of non-letters at the end. */
  function weightFor(i) {
    const text = words[i].textContent || '';
    const match = /[^\p{L}\p{N}]+$/u.exec(text);
    const punct = match ? match[0] : '';
    const bare = punct ? text.slice(0, -punct.length) : text;
    let weight = 1;
    if (/[,;:]/.test(punct)) weight = 1.25;
    if (/[!?]/.test(punct)
        || (/\./.test(punct) && !ABBREV.test(bare) && !/^\d+(?:\.\d+)*$/.test(bare))) weight = 1.5;
    if (para[i] !== para[i + 1] && i + 1 < words.length) weight = 1.8;
    return weight;
  }

  const durationFor = (i) => (60000 / wpm) * weightFor(i);

  /* A line break is a change in the top edge big enough not to be a stray
     descender or a differently-sized glyph: half a line is the threshold. */
  function sameLine(a, b) {
    const ga = geo[a], gb = geo[b];
    if (!ga || !gb) return true;
    return Math.abs(ga.y - gb.y) < Math.max(ga.h, gb.h) * 0.5;
  }

  const settleFor = (i) => (i > 0 && !sameLine(i - 1, i) ? SETTLE_MS : 0);

  /* How long the box takes to move ONTO word i. guide.ts decides this from
     the line it is leaving and the line it is arriving at — not where it goes
     next — and zeroes it across a line break, because a diagonal sweep back to
     the left margin draws a line through every word in between. */
  function travelFor(i) {
    if (reduced) return 0;
    if (i > 0 && !sameLine(i - 1, i)) return 0;
    return Math.min(130, durationFor(i) * 0.3);
  }

  function measure() {
    if (typeof layer.getBoundingClientRect !== 'function') return;
    const base = layer.getBoundingClientRect();
    geo = words.map((w) => {
      const r = w.getBoundingClientRect();
      return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
    });
  }

  /* Draw only. Never called with a side effect on the prose. */
  function draw(progress) {
    const g = geo[idx];
    cursor.hidden = mode !== 'cursor';
    box.hidden = mode === 'cursor';
    if (mode !== 'cursor') box.dataset.mode = mode;
    if (!g || (!g.w && !g.h)) return;   // no layout yet, or a DOM without one

    if (mode === 'cursor') {
      const next = geo[idx + 1];
      // guide.ts: sweep to the next word's leading edge when it is on this
      // line and to the right; otherwise run out to this word's trailing edge.
      const to = (next && sameLine(idx, idx + 1) && next.x >= g.x + g.w) ? next.x : g.x + g.w;
      const x = g.x + (to - g.x) * (reduced ? 0 : progress);
      const edge = g.y + g.h + 1;
      cursor.style.width = `${cursorPx}px`;
      cursor.style.height = `${cursorPx}px`;
      cursor.style.transform = `translate3d(${x - cursorPx * HAND_ANCHOR_X}px, `
        + `${edge - cursorPx * HAND_ANCHOR_Y}px, 0)`;
      return;
    }

    // guide.ts sizes every fragment the same way in both modes: 2px of slack
    // each side and 1px above, so a highlight clears the descenders.
    box.style.width = `${g.w + 4}px`;
    box.style.height = `${g.h + 2}px`;
    box.style.transform = `translate3d(${g.x - 2}px, ${g.y - 1}px, 0)`;
  }

  function frame(now) {
    raf = 0;
    if (!playing) return;

    const total = settleFor(idx) + durationFor(idx);
    const elapsed = now - wordStart;

    if (elapsed >= total) {
      const next = idx + 1 >= words.length ? 0 : idx + 1;
      // A stall extends the schedule; it never skips a word and never replays
      // the backlog at frame rate. Re-base on the deadline just passed while
      // we are near it, and on now once we are more than a word behind —
      // which is a throttled tab, not a reading pace anybody asked for.
      wordStart = (elapsed - total > total || next === 0) ? now : wordStart + total;
      goTo(next, true);
    } else {
      const settle = settleFor(idx);
      const progress = elapsed <= settle ? 0
        : Math.min(1, (elapsed - settle) / durationFor(idx));
      draw(progress);
    }

    if (playing) raf = requestAnimationFrame(frame);
  }

  function goTo(i, keepClock) {
    idx = Math.max(0, Math.min(words.length - 1, i));
    if (!keepClock) wordStart = performance.now();
    box.style.transitionDuration = travelFor(idx) ? `${travelFor(idx)}ms` : '0ms';
    draw(0);
    options.onWord?.(idx, words.length);
  }

  function setPlaying(on) {
    playing = !!on;
    if (playing) {
      wordStart = performance.now();
      if (!raf && typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(frame);
    } else if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    options.onPlaying?.(playing);
  }

  const reflow = () => { measure(); draw(0); };

  measure();
  goTo(0);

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
        // restarts itself behind your back is what the extension deliberately
        // refuses, and the demo should not contradict it.
        if (!entry.isIntersecting) setPlaying(false);
        else if (!reduced && !started) { started = true; setPlaying(true); }
      }
    }, { threshold: 0.35 }).observe(page);
  } else if (!reduced) {
    setPlaying(true);
  }

  return {
    words,
    reduced,
    get playing() { return playing; },
    get wpm() { return wpm; },
    get index() { return idx; },
    toggle: () => setPlaying(!playing),
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    step(delta) {
      setPlaying(false);
      const next = idx + delta;
      goTo(next < 0 ? words.length - 1 : next >= words.length ? 0 : next);
    },
    goTo: (i) => goTo(i),
    setMode(next) { mode = next; draw(0); },
    setWpm(next) {
      wpm = Math.max(WPM_MIN, Math.min(WPM_MAX, next));
      box.style.transitionDuration = travelFor(idx) ? `${travelFor(idx)}ms` : '0ms';
      return wpm;
    },
    wordAt: (el) => words.indexOf(el),
  };
}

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
     dot anchor      x .5 (centre), y 0 (top edge), hung 1px under the text
     trail           a dot dropped every frame the sweep runs right along one
                     line; 12/32 of the cursor size, 30% opacity, 180ms fade,
                     16 alive at most, cleared on a line return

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

/* The dot, verbatim from cursorIcon('dot') in src/guide.ts: one circle filling
   the 32-unit viewBox, filled with currentColor and carrying no stroke. The
   hand is the extension's default; the dot is the one that shows the motion,
   because it is the only shape that leaves a trail. */
const DOT = '<svg viewBox="0 0 32 32" aria-hidden="true">'
  + '<circle cx="16" cy="16" r="16" fill="currentColor"/></svg>';

/* guide.ts anchors the dot by its horizontal centre and its TOP edge, so it
   hangs one pixel under the word instead of sitting on the baseline. */
const DOT_ANCHOR_X = 0.5;
const DOT_ANCHOR_Y = 0;

/* guide.ts: dot diameter * 12 / 32, at most 16 alive, each fading for 180ms.
   The gates on dropping one are the same three — same line within 4px, moving
   right, under 80px in a step — so a line return and a click somewhere else
   leave nothing smeared across the paragraph. */
const TRAIL_SCALE = 12 / 32;
const TRAIL_MAX = 16;
const TRAIL_STEP = 80;

const ABBREV = /^(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|eg|ie|e|g|i)$/i;

export function mountGlide(page, options = {}) {
  const layer = page.querySelector('.glide__layer');
  const cursor = page.querySelector('.guide-cursor');
  const box = page.querySelector('.guide-box');
  const trail = page.querySelector('.guide-trail');
  const words = Array.from(page.querySelectorAll('.gw'));
  if (!layer || !cursor || !box || !words.length) return null;

  const paras = Array.from(page.querySelectorAll('.glide__prose'));
  const para = words.map((w) => paras.findIndex((p) => p.contains(w)));
  const cursorPx = options.cursorSize || 24;
  const reduced = !!(window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  cursor.innerHTML = DOT;   // ours, not page content — never user data

  let geo = [];
  let idx = 0;
  let wpm = options.wpm || WPM_DEFAULT;
  let mode = options.mode || 'cursor';
  let playing = false;
  let raf = 0;
  let wordStart = 0;
  let started = false;
  let lastDot = null;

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

  function clearTrail() {
    if (trail) while (trail.firstChild) trail.removeChild(trail.firstChild);
    lastDot = null;
  }

  /* The trail is what the dot is for. guide.ts drops one at the position the
     dot is LEAVING, every frame it sweeps, and lets each fade out over 180ms —
     which is what turns a 250 wpm sweep into one motion instead of a marker
     jumping word to word. Colour comes from CSS rather than being written in
     here, so the dot and its trail follow the theme together; everything else
     is guide.ts's arithmetic. */
  function dropTrail(x, edge, animate) {
    if (!trail || reduced) return;
    const y = edge + cursorPx / 2;
    const near = lastDot && Math.abs(y - lastDot.y) < 4;
    if (animate && near && x > lastDot.x && x - lastDot.x < TRAIL_STEP) {
      const d = cursorPx * TRAIL_SCALE;
      const dot = document.createElement('i');
      dot.className = 'trail-dot';
      dot.style.width = `${d}px`;
      dot.style.height = `${d}px`;
      dot.style.transform = `translate3d(${lastDot.x - d / 2}px, ${y - d / 2}px, 0)`;
      trail.append(dot);
      dot.addEventListener('animationend', () => dot.remove(), { once: true });
      while (trail.childElementCount > TRAIL_MAX) trail.firstElementChild.remove();
    } else if (!animate || (lastDot && !near)) {
      clearTrail();
    }
    lastDot = { x, y };
  }

  /* Draw only. Never called with a side effect on the prose. */
  function draw(progress, animate = true) {
    const g = geo[idx];
    cursor.hidden = mode !== 'cursor';
    box.hidden = mode === 'cursor';
    if (mode !== 'cursor') { box.dataset.mode = mode; clearTrail(); }
    if (!g || (!g.w && !g.h)) return;   // no layout yet, or a DOM without one

    if (mode === 'cursor') {
      const next = geo[idx + 1];
      // guide.ts: sweep to the next word's leading edge when it is on this
      // line and to the right; otherwise run out to this word's trailing edge.
      const to = (next && sameLine(idx, idx + 1) && next.x >= g.x + g.w) ? next.x : g.x + g.w;
      const x = g.x + (to - g.x) * (reduced ? 0 : progress);
      const edge = g.y + g.h + 1;
      dropTrail(x, edge, animate);
      cursor.style.width = `${cursorPx}px`;
      cursor.style.height = `${cursorPx}px`;
      cursor.style.transform = `translate3d(${x - cursorPx * DOT_ANCHOR_X}px, `
        + `${edge - cursorPx * DOT_ANCHOR_Y}px, 0)`;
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
    draw(0, keepClock === true);
    options.onWord?.(idx, words.length);
  }

  function setPlaying(on) {
    playing = !!on;
    if (playing) {
      wordStart = performance.now();
      if (!raf && typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(frame);
    } else {
      // guide.ts freezes the same way: the trail is motion, and a paused guide
      // is not moving. Leaving it up would draw a tail behind a still dot.
      clearTrail();
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
    }
    options.onPlaying?.(playing);
  }

  const reflow = () => { measure(); draw(0, false); };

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
    setMode(next) { mode = next; clearTrail(); draw(0, false); },
    setWpm(next) {
      wpm = Math.max(WPM_MIN, Math.min(WPM_MAX, next));
      box.style.transitionDuration = travelFor(idx) ? `${travelFor(idx)}ms` : '0ms';
      return wpm;
    },
    wordAt: (el) => words.indexOf(el),
  };
}

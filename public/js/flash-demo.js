/* =========================================================================
   The RSVP Reader demonstration for the home page: the gate, running the
   product on itself at the real anchor.

   It reuses the reader's own pivot chooser from tokenize.js rather than
   approximating it, so the letter held in the column here is the same letter
   the reader would hold — if the anchor is wrong you see it on the front page
   before you type anything.

   Nothing on .flash/.pivot/.pre/.post may ever transition or animate. Chunk N
   is replaced by chunk N+1 in a single paint; an anchor that eases between
   frames is not an anchor. That is DESIGN.md §6 and it holds here too.
   ========================================================================= */

import { pivotFor } from './tokenize.js';

/* .pre and .post are absolutely positioned against the pivot glyph, so the
   glyph's box is a function of --anchor and the font metrics alone and cannot
   move when the words around it change length. */
function pivotParts(flashEl) {
  const pivot = flashEl.querySelector('.pivot');
  if (!pivot) return null;
  let pre = pivot.querySelector('.pre');
  let post = pivot.querySelector('.post');
  if (!pre) { pre = document.createElement('span'); pre.className = 'pre'; pivot.appendChild(pre); }
  if (!post) { post = document.createElement('span'); post.className = 'post'; pivot.appendChild(post); }
  let glyph = null;
  for (const node of pivot.childNodes) if (node.nodeType === 3) { glyph = node; break; }
  if (!glyph) { glyph = document.createTextNode(''); pivot.insertBefore(glyph, pivot.firstChild); }
  return { pre, post, glyph };
}

export function mountFlash(stage, options = {}) {
  const flash = stage.querySelector('.flash');
  const parts = flash && pivotParts(flash);
  if (!parts) return null;

  const words = (options.text || '').split(/\s+/).filter(Boolean);
  const chunk = options.chunk || 2;
  const wpm = options.wpm || 350;
  const reduced = !!(window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  let at = 0;
  let timer = 0;
  let playing = false;
  let started = false;

  function paint(text) {
    const { pre, pivot, post } = pivotFor(text);
    parts.pre.textContent = pre;
    parts.glyph.nodeValue = pivot;
    parts.post.textContent = post;
  }

  function step() {
    const text = words.slice(at, at + chunk).join(' ');
    paint(text || words.slice(0, chunk).join(' '));
    at += chunk;
    const looped = at >= words.length;
    if (looped) at = 0;
    // A longer beat at the end of the passage, the way the reader holds a
    // paragraph end — otherwise the loop reads as a stutter.
    timer = setTimeout(step, (60000 / wpm) * chunk * (looped ? 4 : 1));
  }

  function setPlaying(on) {
    playing = !!on;
    clearTimeout(timer);
    timer = 0;
    if (playing) step();
    options.onPlaying?.(playing);
  }

  paint(words.slice(0, chunk).join(' '));   // at rest, showing a real frame

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) setPlaying(false);
  });
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) setPlaying(false);
        else if (!reduced && !started) { started = true; setPlaying(true); }
      }
    }, { threshold: 0.35 }).observe(stage);
  } else if (!reduced) {
    setPlaying(true);
  }

  return {
    reduced,
    get playing() { return playing; },
    toggle: () => setPlaying(!playing),
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
  };
}

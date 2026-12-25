/* The front page: an article as a pile of words.

   Unread words are heaped on the right (--ahead). Each takes its turn at the
   reading point in the middle, then drops on the heap to the left (--past). The
   sizes of the two heaps are the progress. When the right side is empty the
   floor opens and it starts again.

   It runs at the speed on the slider. The three smaller renderings further
   down the page follow the same clock. Under reduced motion it is one settled
   picture, part way through; it stops when off screen, hidden or paused. */

import { Heap } from './heap.js';
import { Line } from './line.js';
import { buildChunks, pivotFor } from './tokenize.js';

const DEMO = 'Every article is a pile of words. This one is waiting on the right. Each word takes its '
  + 'turn in the middle, holds still long enough to be read, and drops on the pile to the left. '
  + 'When the right side is empty, you have finished.';
const MAX_WORDS = 70;
const FLIGHT = 260;                // ms from the heap to the reading point
const STILL_AT = 0.45;             // how far through the still picture is

/** The palette as it stands on `on`: the felt has its own, the page another. */
export function readColours(on = document.documentElement) {
  const cs = getComputedStyle(on);
  const v = (n) => cs.getPropertyValue(n).trim();
  return { ink: v('--ink'), past: v('--past'), ahead: v('--ahead'), aheadText: v('--ahead-text'), signal: v('--signal'), block: v('--block') };
}

const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

export function mountField({ still, wpm, paintFlash }) {
  const $ = (id) => document.getElementById(id);
  const field = $('field'), prose = $('wayText');
  const heap = new Heap($('fieldHeap'), { still, post: true, onDraw: overlay });
  const small = new Line($('wayStream'), { still });
  const sight = { field: true, ways: false };

  let text = DEMO, chunks = [], blocks = [], spans = [];
  let at = -1, timer = 0, paused = false, open = true, stir = 0;
  let flying = [];                 // blocks on their way to the middle
  let placed = [], big = 80;       // where each current word sits, and its size

  const midY = () => (heap.h - heap.postHeight) * 0.46;
  // Words arrive at and leave from under the line, never across it.
  const underY = () => midY() + big * 0.42 + heap.size;

  /* ── the words at the reading point ────────────────────────────────── */

  function place(c) {
    const ctx = heap.ctx;
    if (!ctx) return;
    const pivot = pivotFor(c.text);
    ctx.font = `600 ${big}px "Flex", sans-serif`;
    const wide = (s) => ctx.measureText(s).width;
    const left = heap.w / 2 - (wide(pivot.pre) + wide(pivot.pre + pivot.pivot)) / 2;
    let done = '';
    placed = c.words.map((word) => {
      const x = left + wide(done);
      done += word + ' ';
      return { word, x, w: wide(word) };
    });
    placed.lit = { x: left + wide(pivot.pre), w: wide(pivot.pre + pivot.pivot) - wide(pivot.pre) };
  }

  function overlay(now) {
    const { ctx, dpr, colours } = heap;
    flying = flying.filter((f) => {
      const t = Math.min(1, (now - f.t0) / f.ms);
      if (t < 0) { heap.block(f.word, f.x, f.y, f.a, colours.ahead); return true; }
      const e = ease(t);
      heap.block(f.word, f.x + (f.toX - f.x) * e, f.y + (underY() - f.y) * e,
        f.a * (1 - e), colours.ahead, t > 0.8 ? (1 - t) * 5 : 1);
      return t < 1;
    });
    if (placed.length) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = `600 ${big}px "Flex", sans-serif`;
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      const y = Math.round(midY() + big * 0.35);
      const write = (colour) => { ctx.fillStyle = colour; placed.forEach((p) => ctx.fillText(p.word, p.x, y)); };
      const { x, w } = placed.lit;
      const part = (from, wide, colour) => {
        ctx.save();
        ctx.beginPath(); ctx.rect(from, 0, wide, heap.h); ctx.clip();
        write(colour);
        ctx.restore();
      };
      part(0, x, colours.ink); part(x, w, colours.signal); part(x + w, heap.w, colours.ink);
    }
    return flying.length > 0;
  }

  /* ── one article, start to finish ──────────────────────────────────── */

  function fill() {
    const words = text.split(/\s+/).filter(Boolean).slice(0, MAX_WORDS);
    chunks = buildChunks([{ type: 'p', text: words.join(' ') }], 2, 14).chunks.filter((c) => c.words.length);
    small.setWords(words);
    prose.textContent = '';
    spans = chunks.map((c) => {
      const s = document.createElement('span');
      s.textContent = c.text;
      prose.append(s, ' ');
      return s;
    });
    pour(words);
  }

  function pour(words = small.words) {
    if (!heap.ctx) return;
    heap.clear();
    flying = []; placed = []; at = -1;
    heap.fit(words, (heap.w / 2) * heap.h, heap.w < 700 ? 0.2 : 0.27, 11, 30);
    const half = heap.w / 2;
    const reach = still ? Math.floor(chunks.length * STILL_AT) : 0;
    const readTo = reach && chunks[reach] ? chunks[reach].startWord : 0;
    // Dropped from above in rows, each a little higher than the last.
    blocks = words.map((word, i) => {
      if (reach && i >= readTo && i < chunks[reach].endWord) return null;
      const read = i < readTo;
      const span = half - heap.measure(word) - 16;
      const x = (read ? 0 : half) + 8 + heap.measure(word) / 2 + Math.random() * Math.max(1, span);
      return heap.drop(word, x, -40 - i * heap.size * 0.9, { read, angle: (Math.random() - 0.5) * 0.9, va: (Math.random() - 0.5) * 4 });
    });
    if (still) {
      show(reach);
      heap.settle(6);
    }
  }

  function show(i) {
    // the last words fall from where they were being read
    if (!still) placed.forEach((p) => {
      const x = p.x + p.w / 2, y = underY(), vy = -40 * Math.random();
      const to = heap.w * (0.05 + Math.random() * 0.38);
      heap.drop(p.word, x, y, { read: true, vy, vx: heap.aim(x, y, vy, to), va: -1 - Math.random() * 3 });
    });
    placed = [];
    at = i;
    const c = chunks[i];
    if (!c) return;
    place(c);
    paintFlash(c.text);
    small.moveTo(c.startWord, c.endWord, pivotFor(c.text).pre.length, Math.min(180, beat(c) * 0.5));
    spans.forEach((s, k) => { s.className = k === i ? 'is-on' : k < i ? 'is-past' : ''; });
    heap.wake();
    if (still) heap.draw();
  }

  /* Take the next words out of the heap in time to arrive as they are due. */
  function call(i, inMs) {
    const c = chunks[i];
    if (!c || still) return;
    const ms = Math.min(FLIGHT, inMs);
    for (let k = c.startWord; k < c.endWord; k++) {
      const b = blocks[k];
      if (!b) continue;
      heap.lift(b);
      blocks[k] = null;
      const t0 = performance.now() + inMs - ms;
      flying.push({ word: b.word, x: b.x, y: Math.max(-40, b.y), a: Math.atan2(b.s, b.c), t0, ms, toX: heap.w / 2 + (k - (c.startWord + c.endWord - 1) / 2) * heap.size * 4 });
    }
    heap.wake();
  }

  const beat = (c) => (60000 / wpm()) * c.words.length * (c.endsSentence ? 2 : c.endsClause ? 1.4 : 1);
  const running = () => open && !still && !paused && !document.hidden && (sight.field || sight.ways);

  function next() {
    const i = at + 1;
    if (i < chunks.length) {
      show(i);
      const ms = beat(chunks[i]);
      call(i + 1, ms);
      timer = setTimeout(next, ms);
    } else if (at < chunks.length) {
      show(chunks.length);
      timer = setTimeout(() => {
        heap.release();
        timer = setTimeout(() => { pour(); schedule(1100); }, 700);
      }, 1800);
    }
  }

  function schedule(wait = 0) {
    clearTimeout(timer);
    heap.sleep(!(open && sight.field && !document.hidden && !paused));
    if (!running()) return;
    if (at >= chunks.length) { pour(); wait = 1100; }
    // stopped between two groups: the ones already in the air land first
    if (at < 0) call(0, wait || 600);
    timer = setTimeout(next, wait || (at < 0 ? 600 : 250));
  }

  /* ── what app.js calls ─────────────────────────────────────────────── */

  function resize() {
    const changed = heap.resize();
    big = Math.round(Math.max(40, Math.min(108, heap.w * 0.082)));
    small.resize(field.clientWidth < 700 ? 30 : 34);
    if (!changed) return;
    if (still) pour(); else if (at < 0) { pour(); schedule(1100); } else if (chunks[at]) { place(chunks[at]); heap.draw(); }
  }

  function recolour() {
    heap.recolour(readColours(field)); small.recolour(readColours());
  }

  let typing = 0;
  /** Heap up what has been pasted, or go back to the demonstration. */
  function setText(value) {
    const want = value.trim() || DEMO;
    if (want === text) return;
    text = want;
    clearTimeout(typing);
    typing = setTimeout(() => { clearTimeout(timer); fill(); schedule(1100); }, 250);
  }

  const pauseBtn = $('fieldPause');
  pauseBtn.hidden = still;
  pauseBtn.addEventListener('click', () => {
    paused = !paused;
    $('fieldPauseGlyph').textContent = paused ? '▶' : '❚❚';
    pauseBtn.setAttribute('aria-label', paused ? 'Play the falling words' : 'Pause the falling words');
    schedule();
  });
  // Picking a word up while it is paused is asking for the physics back.
  heap.onHand = () => { if (paused && open) heap.sleep(false); };

  if (typeof IntersectionObserver === 'function') {
    const io = new IntersectionObserver((es) => {
      const was = running();
      es.forEach((e) => { sight[e.target === field ? 'field' : 'ways'] = e.isIntersecting; });
      if (was && running()) heap.sleep(!sight.field); else schedule();
    });
    io.observe(field); io.observe($('ways'));
  }
  document.addEventListener('visibilitychange', () => schedule());

  recolour();
  heap.resize();
  resize();
  fill();
  schedule(1100);
  if (document.fonts && document.fonts.load) {
    // Every block was measured in the fallback face; measure them again.
    document.fonts.load('600 40px Flex').then(() => {
      small.refont();
      if (at < 1) { pour(); schedule(1100); }
    }).catch(() => {});
  }

  return {
    setText, resize, recolour,
    setOpen(v) {
      if (v === open) return;
      open = v;
      if (v) { resize(); pour(); schedule(1100); } else schedule();
    },
    /** While a link is being fetched the heap will not settle. */
    rush(on) {
      clearInterval(stir);
      if (on && !still) stir = setInterval(() => heap.jolt(heap.w * (0.6 + Math.random() * 0.35), heap.h, 1100), 450);
    },
  };
}

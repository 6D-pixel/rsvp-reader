/* =========================================================================
   The pointer, on the reader's front page.

   Both products on this site are the same idea wearing different clothes:
   something small and moving that your eye can follow, so your eye stops
   searching. WordGlide does it with a dot that runs under the words and
   leaves a fading trail; the reader does it by holding one letter still. The
   front page says so with the cursor instead of with another paragraph.

   The dot is the extension's — src/guide.ts's dot cursor, and its trail,
   with the same arithmetic underneath: drop a mark at the point you are
   leaving, let it fade, keep a fixed number alive. Two numbers differ and
   both are deliberate, noted where they are set.

   What it refuses to do:

     · run without a fine pointer. A touch screen has no cursor to replace.
     · run under prefers-reduced-motion. There is no reduced version of this;
       it is motion, so it is simply off, and the native arrow is back.
     · outlive the idle page. Load a document and the native cursor returns:
       from that point the page is an instrument, a decorated pointer is in
       the way, and §6 already hides the cursor over the stage while words
       are flashing. That rule has to keep winning.
     · take the caret off a text field. Losing the I-beam over the one input
       on the page would cost something real and buy nothing.
     · share a box with the real guide. Inside /wordglide's demonstration panel
       the pointer hands the cursor straight back to the browser: that panel
       already has a red dot sweeping it, and "the guide is the only thing
       moving" is the claim the entire page makes. A second identical dot
       roaming the same box would be arguing against it.
   ========================================================================= */

const FINE = window.matchMedia?.('(hover: hover) and (pointer: fine)');
const STILL = window.matchMedia?.('(prefers-reduced-motion: reduce)');

/* guide.ts fades a trail dot over 180ms and drops one per frame. A mouse
   covers far more ground per frame than a 250 wpm sweep does, so the trail is
   metered by distance rather than by frame — one mark every TRAIL_GAP pixels,
   which makes a fast flick draw a long trail and a slow drift draw almost
   none — and held a little longer (260ms, in the stylesheet with the rest of
   the fade) so the slow drift still shows something. */
const TRAIL_GAP = 9;
const TRAIL_MAX = 18;

/* The idle page and the moment after you press Read. Every other state is the
   reader proper. */
const LIVE = new Set(['idle', 'loading']);

const HOT = 'a, button, summary, label, [role="link"], [role="button"], .btn';
const TEXT = 'input, textarea, [contenteditable="true"]';
const CEDE = '.glide__page, .field, input[type="range"]';

export function mountPointer(doc = document) {
  if (!FINE?.matches || STILL?.matches) return null;

  const layer = doc.createElement('div');
  layer.className = 'pointer';
  layer.setAttribute('aria-hidden', 'true');
  const trail = doc.createElement('div');
  trail.className = 'pointer__trail';
  const dot = doc.createElement('div');
  dot.className = 'pointer__dot';
  layer.append(trail, dot);
  layer.dataset.shape = 'dot';
  doc.body.append(layer);

  let x = 0, y = 0;
  let markX = 0, markY = 0;
  let raf = 0;

  const place = (el, px, py) => {
    // translate(-50%, -50%) after the positional translate, so the mark stays
    // centred on the pointer whatever size the shape has grown to.
    el.style.transform = `translate3d(${px}px, ${py}px, 0) translate(-50%, -50%)`;
  };

  function paint() {
    raf = 0;
    place(dot, x, y);
  }

  function drop() {
    if (layer.dataset.shape !== 'dot') { markX = x; markY = y; return; }
    const dx = x - markX, dy = y - markY;
    if (dx * dx + dy * dy < TRAIL_GAP * TRAIL_GAP) return;
    const mark = doc.createElement('i');
    mark.className = 'pointer__drop';
    place(mark, markX, markY);
    trail.append(mark);
    mark.addEventListener('animationend', () => mark.remove(), { once: true });
    while (trail.childElementCount > TRAIL_MAX) trail.firstElementChild.remove();
    markX = x; markY = y;
  }

  function clear() {
    while (trail.firstChild) trail.removeChild(trail.firstChild);
    markX = x; markY = y;
  }

  doc.addEventListener('pointermove', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    x = e.clientX; y = e.clientY;
    if (!layer.dataset.seen) { layer.dataset.seen = 'true'; markX = x; markY = y; }
    drop();
    if (!raf) raf = requestAnimationFrame(paint);
  }, { passive: true });

  /* pointerover fires on whatever the pointer has just entered — including
     the body, on the way back off a button — so one listener covers both
     directions and there is no "out" to get wrong. */
  doc.addEventListener('pointerover', (e) => {
    const t = e.target;
    // CEDE first: a word in the demo is inside a panel we have given up, and
    // the links in its controls must not pull the ring back out of it.
    const next = t?.closest?.(CEDE) ? 'cede'
      : t?.closest?.(TEXT) ? 'text'
      : t?.closest?.(HOT) ? 'ring'
      : 'dot';
    if (next === layer.dataset.shape) return;
    layer.dataset.shape = next;
    if (next !== 'dot') clear();
  });

  doc.addEventListener('pointerdown', () => { layer.dataset.press = 'true'; });
  doc.addEventListener('pointerup', () => { delete layer.dataset.press; });

  const leave = () => { delete layer.dataset.seen; clear(); };
  doc.documentElement.addEventListener('pointerleave', leave);
  window.addEventListener('blur', leave);

  /* The reader's own state is the switch. Watching the attribute rather than
     being called by app.js keeps this file out of the reading path entirely:
     if it never loads, nothing about the reader changes. */
  function sync() {
    const live = LIVE.has(doc.body.dataset.state || 'idle');
    doc.body.classList.toggle('has-pointer', live);
    layer.hidden = !live;
    if (!live) { delete layer.dataset.seen; clear(); }
  }
  new MutationObserver(sync).observe(doc.body, {
    attributes: true, attributeFilter: ['data-state'],
  });
  sync();

  return { layer, trail, dot };
}

mountPointer();

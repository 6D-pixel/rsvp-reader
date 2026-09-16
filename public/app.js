/* =========================================================================
   RSVP Reader v2 — application logic.

   Native ES modules, no bundler and no build step. index.html loads
   public/js/main.js, which imports this file, which imports the DOM-free
   chunker from public/js/tokenize.js. Vercel serves all three as static files.

   Sections:
     0  utilities              5  render (stage/anchor/chrome/progress)
     1  storage                6  engine (rAF scheduler)
     2  api client             7  state machine
     3+4 blocks + chunker      8  peek / text view / finished / library
         (js/tokenize.js)      9  input (keyboard, pointer, touch) + boot

   Invariants held throughout:
     - --anchor lives in CSS only; JS reads it, never writes a second copy.
     - No transition/animation/will-change is ever set on .flash/.pivot/.pre/
       .post/.rail. Chunk N -> N+1 is one paint.
     - Article text is untrusted: it only ever reaches the DOM through
       textContent / createTextNode. innerHTML is never given article data.
   ========================================================================= */

/* Blocks, tokenizer and clause-aware chunker (PLAN §1.7, §1.8). Pure
   functions, no DOM, so test/tokenize.mjs can assert the invariants offline. */
import {
  CHUNK_MIN, CHUNK_MAX,
  normaliseBlocks, isHeading, isCard,
  buildChunks, longestWordLen, pivotFor,
} from './js/tokenize.js';

/* ── 0. utilities ─────────────────────────────────────────────────────── */

const $ = (id) => document.getElementById(id);

const clamp = (n, lo, hi) => (n < lo ? lo : n > hi ? hi : n);

const WPM_MIN = 100, WPM_MAX = 1000, WPM_STEP = 25;
const DEFAULT_WPM = 350, DEFAULT_CHUNK = 2;

const PARA_BLANK_MS = 250;
const HEADING_MS = 900;
const CARD_MS = 1200;
const MICRO_BREAK_MS = 700;
const MICRO_BREAK_AFTER_MS = 90000;
const REWIND_PAUSE_MS = 3000;
const REWIND_LONG_PAUSE_MS = 60000;

const reducedMotion =
  window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function fmtClock(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function fmtMinsLeft(ms) {
  if (!isFinite(ms) || ms <= 0) return 'done';
  const m = Math.round(ms / 60000);
  return m < 1 ? '<1 min left' : `~${m} min left`;
}

/* Cheap, stable, non-cryptographic hash — used only to key pasted text. */
function hashText(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return 'h' + (h >>> 0).toString(36);
}

function canonicalUrl(raw) {
  try {
    const u = new URL(raw);
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function looksLikeUrl(value) {
  const v = value.trim();
  if (/\s/.test(v)) return false;
  if (/^https?:\/\//i.test(v)) return true;
  // bare domain: example.com/path
  return /^[\w-]+(\.[\w-]+)+(\/|$)/.test(v);
}

function normaliseUrl(value) {
  const v = value.trim();
  return /^https?:\/\//i.test(v) ? v : 'https://' + v;
}

/* ── 1. storage (guarded — private browsing throws on access) ─────────── */

const PREFS_KEY = 'rsvp:prefs';
const LIB_KEY = 'rsvp:lib';
const SEEN_KEY = 'rsvp:seen';

function readJSON(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* quota, private mode, disabled storage — never fatal */
  }
}

const prefs = Object.assign(
  { wpm: DEFAULT_WPM, chunk: DEFAULT_CHUNK, theme: '' },
  readJSON(PREFS_KEY, {})
);
prefs.wpm = clamp(Math.round(prefs.wpm / WPM_STEP) * WPM_STEP, WPM_MIN, WPM_MAX);
prefs.chunk = clamp(Math.round(prefs.chunk), CHUNK_MIN, CHUNK_MAX);

const savePrefs = () => writeJSON(PREFS_KEY, prefs);

function readLibrary() {
  const lib = readJSON(LIB_KEY, {});
  return lib && typeof lib === 'object' ? lib : {};
}

function libraryRows() {
  const lib = readLibrary();
  return Object.keys(lib)
    .map((id) => Object.assign({ id }, lib[id]))
    .filter((r) => r && typeof r.word === 'number')
    .sort((a, b) => (b.at || 0) - (a.at || 0));
}

function savePosition(rec) {
  if (!rec || !rec.id) return;
  const lib = readLibrary();
  lib[rec.id] = {
    word: rec.word,
    title: rec.title || '',
    sectionTitle: rec.sectionTitle || '',
    words: rec.words || 0,
    url: rec.url || '',
    at: Date.now(),
    doneAt: rec.doneAt || null,
  };
  // LRU trim to 40 (v1's rule, kept).
  const ids = Object.keys(lib).sort((a, b) => (lib[b].at || 0) - (lib[a].at || 0));
  ids.slice(40).forEach((id) => delete lib[id]);
  writeJSON(LIB_KEY, lib);
}

function forgetPosition(id) {
  const lib = readLibrary();
  delete lib[id];
  writeJSON(LIB_KEY, lib);
}

function getPosition(id) {
  const lib = readLibrary();
  return lib[id] || null;
}

/* ── 2. api client ────────────────────────────────────────────────────── */

async function extract(url, signal) {
  let res;
  try {
    res = await fetch('/api/extract?url=' + encodeURIComponent(url), { signal });
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    throw new Error('Could not reach the extractor. Check your connection, or paste the text instead.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* fall through to generic message */
  }
  if (!res.ok) {
    // The server's error copy is deliberate and good — surface it verbatim.
    throw new Error((data && data.error) || 'Could not read that page. Paste the text instead.');
  }
  return data;
}

/* ── 3+4. blocks, tokenize, chunker → public/js/tokenize.js ───────────── */

/* ── 5. render ────────────────────────────────────────────────────────── */

/* Only what JS actually drives. #topbar, #demoStage, #railTop/#railBottom and
   #chrome are styled and positioned entirely from CSS — binding them here
   would imply they are toggled from script, and they are not. */
const el = {};
[
  'themeToggle',
  'idleView', 'demoFlash',
  'sourceForm', 'sourceInput', 'loadBtn', 'loadBtnLabel', 'cancelBtn', 'errorMsg',
  'idleReadout',
  'libraryList', 'libraryEmpty', 'libraryRowTpl', 'bookmarklet',
  'readerView', 'stage', 'gate', 'flash', 'paraDot',
  'staticHeading', 'card', 'cardLabel', 'cardNote',
  'docTitle', 'docMeta', 'readAsTextBtn', 'libraryBtn', 'sentenceLine',
  'restartBtn', 'newBtn', 'backBtn', 'playBtn', 'playGlyph', 'fwdBtn',
  'wpmDown', 'wpmValue', 'wpmUp', 'chunkDown', 'chunkValue', 'chunkUp',
  'keyHint', 'sectionLabel', 'timeLeft',
  'progress', 'progressTrack', 'segmentTpl',
  'peek', 'peekProse', 'textView', 'textViewTitle', 'textViewBody', 'textViewClose',
  'textPlayBtn', 'textPlayGlyph', 'textFollowLabel', 'textPos',
  'textWpmDown', 'textWpmValue', 'textWpmUp',
  'finishedView', 'finTitle', 'finElapsed', 'finWpm', 'finWords', 'finRecap',
  'finSkippedPanel', 'finSkipped', 'readAgainBtn', 'finLibraryBtn',
  'srStatus',
].forEach((id) => { el[id] = $(id); });

/* The pivot glyph must be a text node inside .pivot, with .pre/.post as its
   children (both absolutely positioned, so the glyph's box never moves). */
function pivotParts(flashEl) {
  const pivot = flashEl.querySelector('.pivot');
  let pre = pivot.querySelector('.pre');
  let post = pivot.querySelector('.post');
  if (!pre) { pre = document.createElement('span'); pre.className = 'pre'; pivot.appendChild(pre); }
  if (!post) { post = document.createElement('span'); post.className = 'post'; pivot.appendChild(post); }
  let glyph = null;
  for (const node of pivot.childNodes) {
    if (node.nodeType === 3) { glyph = node; break; }
  }
  if (!glyph) { glyph = document.createTextNode(''); pivot.insertBefore(glyph, pivot.firstChild); }
  return { pivot, pre, post, glyph };
}

const flashParts = el.flash ? pivotParts(el.flash) : null;

function paintFlash(parts, text) {
  const { pre, pivot, post } = pivotFor(text);
  parts.pre.textContent = pre;
  parts.glyph.nodeValue = pivot;
  parts.post.textContent = post;
}

function showOnly(which) {
  el.flash.hidden = which !== 'flash';
  el.paraDot.hidden = which !== 'dot';
  el.staticHeading.hidden = which !== 'heading';
  el.card.hidden = which !== 'card';
}

function renderChunk(i) {
  const c = doc.chunks[i];
  if (!c) return;
  if (c.type === 'heading') {
    el.staticHeading.textContent = c.text;
    showOnly('heading');
  } else if (c.type === 'card') {
    el.cardLabel.textContent = c.label;
    el.cardNote.textContent = 'Press ↓ to read it';
    showOnly('card');
  } else if (c.type === 'break') {
    showOnly('dot');
  } else {
    el.flash.classList.toggle('flash--quote', c.blockType === 'quote');
    paintFlash(flashParts, (c.listLead ? '· ' : '') + c.text);
    showOnly('flash');
  }
  renderPosition(i);
}

function currentSentenceText(i) {
  const c = doc.chunks[i];
  if (!c) return '';
  const out = [];
  for (let k = 0; k < doc.chunks.length; k++) {
    const x = doc.chunks[k];
    if (x.sent === c.sent && x.words.length) out.push(x.text);
  }
  return out.join(' ');
}

function renderPosition(i) {
  const c = doc.chunks[i];
  if (!c) return;
  const section = doc.sections[c.section] || doc.sections[0];
  el.sectionLabel.textContent = section
    ? `§${(c.section + 1)} of ${doc.sections.length} · ${section.title}`
    : '';
  el.timeLeft.textContent = fmtMinsLeft(remainingMs(i));
  el.sentenceLine.textContent = currentSentenceText(i);
  renderProgress(i);
}

let segEls = [];
function buildProgress() {
  el.progressTrack.textContent = '';
  segEls = doc.sections.map((s) => {
    const node = el.segmentTpl.content.firstElementChild.cloneNode(true);
    const w = Math.max(1, s.endWord - s.startWord);
    node.style.setProperty('--seg-w', String(w));
    el.progressTrack.appendChild(node);
    return node;
  });
}

function renderProgress(i) {
  const c = doc.chunks[i];
  if (!c || !segEls.length) return;
  doc.sections.forEach((s, k) => {
    const node = segEls[k];
    if (!node) return;
    const span = Math.max(1, s.endWord - s.startWord);
    let pct = 0;
    if (c.startWord >= s.endWord) pct = 100;
    else if (c.startWord > s.startWord) pct = ((c.startWord - s.startWord) / span) * 100;
    node.querySelector('.seg__fill').style.setProperty('--seg-fill', pct.toFixed(1) + '%');
    if (k === c.section) node.setAttribute('data-current', '');
    else node.removeAttribute('data-current');
  });
  const pct = doc.words ? Math.round((c.startWord / doc.words) * 100) : 0;
  el.progress.setAttribute('aria-valuenow', String(pct));
  el.progress.setAttribute('aria-valuetext', `${pct} percent`);
}

function renderControls() {
  el.wpmValue.textContent = '';
  el.wpmValue.append(document.createTextNode(prefs.wpm + ' '));
  const u1 = document.createElement('span');
  u1.className = 'stepper__unit';
  u1.textContent = 'wpm';
  el.wpmValue.appendChild(u1);

  el.chunkValue.textContent = '';
  el.chunkValue.append(document.createTextNode(prefs.chunk + ' '));
  const u2 = document.createElement('span');
  u2.className = 'stepper__unit';
  u2.textContent = prefs.chunk === 1 ? 'word' : 'words';
  el.chunkValue.appendChild(u2);

  // The same two settings, on the idle screen, where they decide how the next
  // document opens. They persist between sessions and were otherwise invisible
  // until you were already reading at a speed you did not choose today.
  if (el.idleReadout) {
    el.idleReadout.textContent =
      `${prefs.wpm} wpm · ${prefs.chunk} ${prefs.chunk === 1 ? 'word' : 'words'} per flash`;
  }

  el.wpmDown.disabled = prefs.wpm <= WPM_MIN;
  el.wpmUp.disabled = prefs.wpm >= WPM_MAX;
  el.chunkDown.disabled = prefs.chunk <= CHUNK_MIN;
  el.chunkUp.disabled = prefs.chunk >= CHUNK_MAX;
}

/* ── 6. engine (rAF against performance.now — fixes C2/C4) ────────────── */

const doc = {
  id: null, title: '', byline: '', siteName: '', url: '',
  blocks: [], chunks: [], sections: [], words: 0,
  durations: [], suffix: [],
};

const rs = {
  state: 'idle',
  index: 0,
  raf: 0,
  deadline: 0,
  playStart: 0,
  elapsed: 0,
  pausedAt: 0,
  lastBreath: 0,
  skipped: [],
  charBudget: 40,
};

function windDown(i) {
  const c = doc.chunks[i];
  if (!c) return 1;
  const s = doc.sections[c.section];
  if (!s) return 1;
  const span = s.endWord - s.startWord;
  if (span <= 0) return 1;
  const into = (c.startWord - s.startWord) / span;
  return into >= 0.9 ? 0.9 : 1;
}

function durationOf(i) {
  const c = doc.chunks[i];
  if (!c) return 0;
  if (c.type === 'heading') return HEADING_MS;
  if (c.type === 'card') return CARD_MS;
  if (c.type === 'break') return reducedMotion ? PARA_BLANK_MS * 2 : PARA_BLANK_MS;

  const base = (60000 / prefs.wpm) * c.words.length;
  const len = longestWordLen(c.words);
  const long = len > 8 ? 1 + Math.min((len - 8) * 0.04, 0.4) : 1;
  const punct = c.endsSentence ? 2.0 : c.endsClause ? 1.4 : 1.0;
  return (base * long * punct) / windDown(i);
}

function recomputeDurations() {
  const n = doc.chunks.length;
  doc.durations = new Array(n);
  doc.suffix = new Array(n + 1);
  for (let i = 0; i < n; i++) doc.durations[i] = durationOf(i);
  doc.suffix[n] = 0;
  for (let i = n - 1; i >= 0; i--) doc.suffix[i] = doc.suffix[i + 1] + doc.durations[i];
}

/* C5: the estimate uses real chunk durations, not words/wpm. */
function remainingMs(i) {
  if (!doc.suffix.length) return 0;
  return doc.suffix[clamp(i, 0, doc.chunks.length)] || 0;
}

function engineStop() {
  if (rs.raf) cancelAnimationFrame(rs.raf);
  rs.raf = 0;
}

function engineStart() {
  engineStop();
  rs.deadline = performance.now() + durationOf(rs.index);
  rs.playStart = performance.now();
  rs.lastBreath = performance.now();
  rs.raf = requestAnimationFrame(loop);
}

function loop(now) {
  if (rs.state !== 'reading') { rs.raf = 0; return; }
  if (now >= rs.deadline) {
    // A long stall (throttled tab, sleep) must not fast-forward the document.
    if (now - rs.deadline > 2000) rs.deadline = now;

    const next = rs.index + 1;
    if (next >= doc.chunks.length) {
      rs.elapsed += now - rs.playStart;
      finish();
      return;
    }
    rs.index = next;
    renderChunk(rs.index);

    let d = durationOf(rs.index);
    // Micro-break (§3.6): silent extra breath at a paragraph boundary.
    if (doc.chunks[rs.index].type === 'break' && now - rs.lastBreath > MICRO_BREAK_AFTER_MS) {
      d += MICRO_BREAK_MS;
      rs.lastBreath = now;
    }
    rs.deadline = rs.deadline + d;
    if (rs.deadline < now) rs.deadline = now + d;
    autosave();
  }
  rs.raf = requestAnimationFrame(loop);
}

/* Any mutation cancels and reschedules (C4). */
function reschedule() {
  recomputeDurations();
  if (rs.state === 'reading') {
    engineStop();
    rs.deadline = performance.now() + durationOf(rs.index);
    rs.raf = requestAnimationFrame(loop);
  }
  renderPosition(rs.index);
}

/* ── 7. state machine ─────────────────────────────────────────────────── */

function announce(msg) { el.srStatus.textContent = msg; }

function setState(next) {
  rs.state = next;
  document.body.dataset.state = next;
  el.idleView.hidden = !(next === 'idle' || next === 'loading');
  el.readerView.hidden = !(next === 'reading' || next === 'paused' || next === 'peek');
  el.finishedView.hidden = next !== 'finished';
  el.peek.hidden = next !== 'peek';
  el.playGlyph.textContent = next === 'reading' ? '❚❚' : '▶';
  el.playBtn.setAttribute('aria-label', next === 'reading' ? 'Pause' : 'Play');
  if (next === 'reading') showChrome(false);
  else document.body.classList.add('chrome-on');
}

/* .chrome-on suppresses the CSS fade-out rule; removing it lets the rule match
   again, and the 1.5s delay + 400ms fade live entirely in style.css. The timer
   below only decides WHEN to hand control back to CSS — it must always be
   re-armed while reading, or the chrome never fades again (`sticky` used to
   skip re-arming, which pinned it on after the first keypress). */
const CHROME_HOLD_MS = 200;
const CHROME_HOLD_STICKY_MS = 1200;
/* Touching a control is a statement that you are using the panel, not passing
   over it. 200ms is right for a stray pointer move and hopeless for adjusting
   speed: the steppers were unreachable while reading because the chrome went
   before you could aim, and they never re-armed it. */
const CHROME_HOLD_ACTIVE_MS = 4500;

let chromeTimer = 0;
function showChrome(hold) {
  document.body.classList.add('chrome-on');
  clearTimeout(chromeTimer);
  if (rs.state !== 'reading') return;
  chromeTimer = setTimeout(() => {
    if (rs.state === 'reading') document.body.classList.remove('chrome-on');
  }, hold === 'active' ? CHROME_HOLD_ACTIVE_MS
     : hold ? CHROME_HOLD_STICKY_MS
     : CHROME_HOLD_MS);
}

function play() {
  if (!doc.chunks.length) return;
  // Rewind-on-resume (§3.2) — never a silent restart (C1).
  if (rs.pausedAt) {
    const gap = Date.now() - rs.pausedAt;
    if (gap > REWIND_LONG_PAUSE_MS) rs.index = sentenceStart(rs.index);
    else if (gap > REWIND_PAUSE_MS) rs.index = rewindWords(rs.index, 5);
    rs.pausedAt = 0;
  }
  setState('reading');
  renderChunk(rs.index);
  engineStart();
  announce('Playing.');
}

function pause() {
  if (rs.state !== 'reading') return;
  rs.elapsed += performance.now() - rs.playStart;
  engineStop();
  rs.pausedAt = Date.now();
  setState('paused');
  renderChunk(rs.index);
  autosave(true);
  announce('Paused.');
}

function toggle() {
  if (rs.state === 'reading') pause();
  else if (rs.state === 'paused' || rs.state === 'peek') { closePeek(); play(); }
}

function finish() {
  engineStop();
  rs.pausedAt = 0;
  setState('finished');
  renderFinished();
  savePosition({
    id: doc.id, word: 0, title: doc.title, sectionTitle: '',
    words: doc.words, url: doc.url, doneAt: Date.now(),
  });
  announce('Finished.');
}

/* The only way out of `finished` other than the library. `play()` deliberately
   no longer refuses to run from `finished` — without this the finished screen
   was a one-way trap and "Read again" did nothing. */
function restartRead() {
  if (!doc.chunks.length) return;
  rs.elapsed = 0;
  rs.pausedAt = 0;
  rs.lastBreath = performance.now();
  seekToChunk(0);
  play();
}

/* ── seeking ──────────────────────────────────────────────────────────── */

function chunkAtWord(word) {
  let lo = 0, hi = doc.chunks.length - 1, ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (doc.chunks[mid].startWord <= word) { ans = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  return ans;
}

function rewindWords(i, n) {
  const c = doc.chunks[i];
  if (!c) return i;
  return chunkAtWord(Math.max(0, c.startWord - n));
}

function sentenceStart(i) {
  const s = doc.chunks[i] && doc.chunks[i].sent;
  let k = i;
  while (k > 0 && doc.chunks[k - 1].sent === s) k--;
  return k;
}

function paraStart(i) {
  const p = doc.chunks[i] && doc.chunks[i].para;
  let k = i;
  while (k > 0 && doc.chunks[k - 1].para === p) k--;
  return k;
}

function seekBy(unit, dir) {
  if (!doc.chunks.length) return;
  const startFn = unit === 'para' ? paraStart : sentenceStart;
  let target;
  if (dir < 0) {
    const s = startFn(rs.index);
    target = rs.index > s ? s : (s > 0 ? startFn(s - 1) : 0);
  } else {
    const key = unit === 'para' ? 'para' : 'sent';
    const cur = doc.chunks[rs.index][key];
    let k = rs.index;
    while (k < doc.chunks.length - 1 && doc.chunks[k][key] === cur) k++;
    target = k;
  }
  seekToChunk(target);
}

function seekToChunk(i) {
  rs.index = clamp(i, 0, doc.chunks.length - 1);
  renderChunk(rs.index);
  if (rs.state === 'reading') {
    engineStop();
    rs.deadline = performance.now() + durationOf(rs.index);
    rs.raf = requestAnimationFrame(loop);
  }
  autosave(true);
}

function seekToFraction(f) {
  if (!doc.words) return;
  seekToChunk(chunkAtWord(Math.round(clamp(f, 0, 1) * (doc.words - 1))));
}

/* ── 8. peek / text view / finished / library ─────────────────────────── */

function openPeek() {
  if (!doc.chunks.length || rs.state === 'idle' || rs.state === 'finished') return;
  if (rs.state === 'reading') {
    rs.elapsed += performance.now() - rs.playStart;
    engineStop();
    rs.pausedAt = Date.now();
  }
  const c = doc.chunks[rs.index];
  const block = doc.blocks[c.blockIndex] || { text: '' };
  el.peekProse.textContent = '';

  // A code block is the one thing peek must NOT reflow — its line breaks and
  // indentation are the content. Everything else is prose.
  const verbatim = c.type === 'card' || isCard(block.type);
  el.peekProse.classList.toggle('peek__prose--verbatim', verbatim);
  if (verbatim) {
    el.peekProse.textContent = block.text;
  } else {
    const words = block.text.split(/\s+/).filter(Boolean);
    words.forEach((w, k) => {
      if (k >= c.b0 && k < c.b1) {
        const span = document.createElement('span');
        span.className = 'peek-current';
        span.textContent = w;
        el.peekProse.appendChild(span);
      } else {
        el.peekProse.appendChild(document.createTextNode(w));
      }
      el.peekProse.appendChild(document.createTextNode(' '));
    });
  }
  setState('peek');
  el.peek.focus({ preventScroll: true });
  announce('Paragraph shown.');
}

function closePeek() {
  if (rs.state !== 'peek') return;
  const hadFocus = el.peek.contains(document.activeElement);
  setState('paused');
  renderChunk(rs.index);
  // #peek is now hidden; leaving focus inside it drops the user back at the
  // top of the document on their next Tab.
  if (hadFocus) el.stage.focus({ preventScroll: true });
}

/* ── text view + follow-along highlight ───────────────────────────────── */

/* Chunk index -> its <span> in the text view, so highlighting is a class
   swap on two nodes rather than a re-render. Rebuilt on every open, because
   words-per-flash may have changed since last time. */
const textSpans = new Map();

const tv = {
  playing: false,
  timer: null,
  index: 0,
  markerTop: null,   // last line the marker was on, to decide slide vs jump
};

let textMarker = null;

function renderTextView() {
  el.textViewTitle.textContent = doc.title || 'The document';
  el.textViewBody.textContent = '';
  textSpans.clear();
  tv.markerTop = null;

  textMarker = document.createElement('div');
  textMarker.className = 'tw-marker';
  el.textViewBody.appendChild(textMarker);

  // Chunks grouped by the block they came from, so each block can be rebuilt
  // as a run of spans without re-tokenising anything.
  const byBlock = new Map();
  doc.chunks.forEach((c, i) => {
    if (c.blockIndex < 0 || !c.words || !c.words.length) return;
    if (!byBlock.has(c.blockIndex)) byBlock.set(c.blockIndex, []);
    byBlock.get(c.blockIndex).push(i);
  });

  doc.blocks.forEach((b, blockIndex) => {
    let node;
    if (isHeading(b.type)) node = document.createElement(b.type === 'h1' ? 'h2' : b.type);
    else if (b.type === 'quote') node = document.createElement('blockquote');
    else if (isCard(b.type)) node = document.createElement('pre');
    else if (b.type === 'li') node = document.createElement('li');
    else node = document.createElement('p');

    const ids = byBlock.get(blockIndex);
    if (!ids || isCard(b.type)) {
      // Cards keep their original whitespace; blocks with no chunks (nothing
      // to follow) render as plain prose.
      node.textContent = b.text;
    } else {
      ids.forEach((i, n) => {
        if (n) node.appendChild(document.createTextNode(' '));
        const span = document.createElement('span');
        span.className = 'tw';
        // Article text is untrusted — textContent only, never innerHTML.
        span.textContent = doc.chunks[i].words.join(' ');
        node.appendChild(span);
        textSpans.set(i, span);
      });
    }

    if (b.type === 'li') {
      const ul = document.createElement('ul');
      ul.appendChild(node);
      el.textViewBody.appendChild(ul);
    } else {
      el.textViewBody.appendChild(node);
    }
  });
}

/* The sliding highlight.
 *
 * Moving a class between two spans means one highlight disappears and another
 * appears somewhere else — which reads as a flicker, not as progress. Instead a
 * single marker element is transformed to each word's box, so the highlight
 * travels the way a finger does when someone tracks a line.
 *
 * Sliding across a line break would send it diagonally over the paragraph, so
 * a change of line jumps instead. The slide is deliberately shorter than the
 * word's own display time: it should arrive on the word and rest there, not
 * still be creeping toward it when the next one is due.
 */
function moveMarker(span, slideMs) {
  if (!textMarker || !span) return;

  /* An inline span that WRAPS across a line reports offsetLeft/offsetWidth for
     the union of its line fragments. Measured in Chrome: a two-word chunk
     broken over a line came back 504px wide with the marker landing 441px away
     from the text — a wide bar sitting in the wrong place. That is the bug this
     highlight kept showing. getClientRects returns one rect per fragment, so
     take the first and measure against the body's own box; both rects are
     viewport-relative and read in the same frame, so the difference is correct
     at any scroll offset. */
  const host = el.textViewBody;
  // linkedom has no layout engine; there is nothing to position in the tests.
  if (typeof span.getClientRects !== 'function'
      || typeof host.getBoundingClientRect !== 'function') return;
  const rects = span.getClientRects();
  if (!rects.length) return;

  const r = rects[0];
  const base = host.getBoundingClientRect();
  const left = Math.round(r.left - base.left);
  const top = Math.round(r.top - base.top);
  const width = Math.round(r.width);

  // A chunk split over two lines has no single box to slide along, so it jumps,
  // the same as any other change of line.
  const sameLine = rects.length === 1
    && tv.markerTop !== null
    && Math.abs(top - tv.markerTop) < 4;
  const ms = sameLine ? Math.max(0, slideMs) : 0;
  // ease-out, not linear: it should settle onto the word rather than coast in.
  textMarker.style.transition = ms
    ? `transform ${ms}ms cubic-bezier(.22,.7,.24,1), width ${ms}ms cubic-bezier(.22,.7,.24,1)`
    : 'none';
  textMarker.style.transform = `translate(${left}px, ${top}px)`;
  textMarker.style.width = `${width}px`;
  // The fragment's own height, not the span's — a wrapped span is twice as tall.
  textMarker.style.height = `${Math.round(r.height)}px`;
  textMarker.classList.add('tw-marker--on');
  tv.markerTop = top;
}

function paintTextHighlight(i, { scroll = true, slideMs = 0 } = {}) {
  const prev = textSpans.get(tv.index);
  if (prev) prev.classList.remove('tw--on');
  tv.index = i;
  const span = textSpans.get(i);
  if (!span) return;
  span.classList.add('tw--on');
  moveMarker(span, slideMs);

  el.textPos.textContent =
    `${Math.min(doc.chunks[i]?.startWord ?? 0, doc.words).toLocaleString()} / ${doc.words.toLocaleString()}`;

  if (!scroll) return;
  // Only scroll when the highlight has left the comfortable middle band —
  // scrolling on every step makes the page twitch under the reader's eye.
  const r = typeof span.getBoundingClientRect === 'function'
    ? span.getBoundingClientRect()
    : null;
  if (!r) return;
  const top = window.innerHeight * 0.25;
  const bottom = window.innerHeight * 0.7;
  if (r.top < top || r.bottom > bottom) {
    scrollSpanIntoView(span, reducedMotion ? 'auto' : 'smooth');
  }
}

/* linkedom (used by test/boot.mjs) implements neither of the layout APIs, and
   neither is load-bearing — skipping them costs the tests nothing. */
function scrollSpanIntoView(span, behavior) {
  if (typeof span.scrollIntoView === 'function') {
    span.scrollIntoView({ block: 'center', behavior });
  }
}

/** Next chunk that actually has a span — skips breaks, headings and cards. */
function nextFollowable(from) {
  for (let i = from; i < doc.chunks.length; i++) if (textSpans.has(i)) return i;
  return -1;
}

function textTick() {
  const d = durationOf(tv.index);
  tv.timer = setTimeout(() => {
    const next = nextFollowable(tv.index + 1);
    if (next === -1) {
      stopTextFollow();
      return;
    }
    /* Land fast, then rest. At 55% of the word's own time the marker was still
       in transit when the word changed again — measured lagging 70-100px behind
       the lit word on nearly every step, which is what read as skipping. A
       short eased move is still visibly motion, but it is ON the word for most
       of the time you are looking at it. */
    const slide = reducedMotion ? 0 : Math.min(durationOf(next) * 0.3, 130);
    paintTextHighlight(next, { slideMs: slide });
    textTick();
  }, Math.max(60, d));
}

function renderTextControls() {
  if (el.textWpmValue) {
    el.textWpmValue.textContent = '';
    el.textWpmValue.append(String(prefs.wpm));
    const u = document.createElement('span');
    u.className = 'stepper__unit';
    u.textContent = ' wpm';
    el.textWpmValue.appendChild(u);
  }
  if (tv.playing && el.textFollowLabel) {
    el.textFollowLabel.textContent = `Following at ${prefs.wpm} wpm`;
  }
}

/* Speed is changed while reading, not before it — so it lives on the bar too,
   and the running timer is re-armed from the new rate rather than waiting out
   the old one. */
function nudgeTextWpm(delta) {
  prefs.wpm = clamp(prefs.wpm + delta * WPM_STEP, WPM_MIN, WPM_MAX);
  savePrefs();
  recomputeDurations();
  renderControls();
  renderTextControls();
  if (tv.playing) {
    clearTimeout(tv.timer);
    textTick();
  }
  paintTextHighlight(tv.index, { scroll: false });
}

/* Start from wherever you actually are in the page. Reading rarely resumes at
   the top, and hunting for your place with a transport is worse than pointing
   at it. */
function startFromSpan(span) {
  let found = -1;
  textSpans.forEach((node, i) => { if (node === span) found = i; });
  if (found === -1) return;
  const wasPlaying = tv.playing;
  stopTextFollow();
  tv.markerTop = null;              // treat as a jump, never a slide across the page
  paintTextHighlight(found, { scroll: false });
  if (wasPlaying) startTextFollow();
}

function startTextFollow() {
  if (!textSpans.size) return;
  if (!textSpans.has(tv.index)) {
    const first = nextFollowable(tv.index);
    if (first === -1) return;
    paintTextHighlight(first);
  }
  tv.playing = true;
  el.textPlayGlyph.textContent = '❚❚';
  el.textPlayBtn.setAttribute('aria-label', 'Pause following along');
  el.textFollowLabel.textContent = `Following at ${prefs.wpm} wpm`;
  renderTextControls();
  textTick();
}

function stopTextFollow() {
  tv.playing = false;
  clearTimeout(tv.timer);
  tv.timer = null;
  el.textPlayGlyph.textContent = '▶';
  el.textPlayBtn.setAttribute('aria-label', 'Start following along');
  el.textFollowLabel.textContent = 'Follow along';
}

function toggleTextFollow() {
  tv.playing ? stopTextFollow() : startTextFollow();
}

function openTextView() {
  renderTextView();
  if (rs.state === 'reading') pause();
  document.body.classList.add('text-mode');
  el.textView.hidden = false;
  // inert, not aria-hidden: the stage is a focusable <button>, and
  // aria-hidden on a focusable element is a broken contract of its own.
  el.readerView.inert = true;

  // Opens paused, at wherever the flash reader had got to.
  stopTextFollow();
  renderTextControls();
  tv.index = -1;
  const start = nextFollowable(rs.index) !== -1 ? nextFollowable(rs.index) : nextFollowable(0);
  if (start !== -1) {
    paintTextHighlight(start, { scroll: false });
    scrollSpanIntoView(textSpans.get(start), 'auto');
  }

  // preventScroll is load-bearing, not defensive: #textViewClose sits at the top
  // of the scroll container, and a plain focus() scrolls its target into view —
  // which silently undoes the scroll-to-highlight two lines above.
  el.textViewClose.focus({ preventScroll: true });
}

function closeTextView() {
  stopTextFollow();
  // Hand the position back, so the flash reader carries on from wherever the
  // highlight reached rather than from where it was left.
  if (textSpans.has(tv.index)) seekToChunk(tv.index);
  document.body.classList.remove('text-mode');
  el.textView.hidden = true;
  el.readerView.inert = false;
}

function renderFinished() {
  el.finTitle.textContent = doc.title || 'Finished';
  el.finElapsed.textContent = fmtClock(rs.elapsed);
  const mins = rs.elapsed / 60000;
  el.finWpm.textContent = mins > 0.01 ? String(Math.round(doc.words / mins)) : '—';
  el.finWords.textContent = doc.words.toLocaleString();

  el.finRecap.textContent = '';
  doc.sections.forEach((s) => {
    if (!s.firstSentence) return;
    const wrap = document.createElement('div');
    wrap.className = 'recap__section';
    const h = document.createElement('p');
    h.className = 'recap__heading';
    h.textContent = s.title;
    const line = document.createElement('p');
    line.className = 'recap__line';
    line.textContent = s.firstSentence;
    wrap.append(h, line);
    el.finRecap.appendChild(wrap);
  });

  const skipped = rs.skipped.slice(0, 12);
  el.finSkippedPanel.hidden = skipped.length === 0;
  el.finSkipped.textContent = skipped.join(' · ');

  el.readAgainBtn.textContent = `Read again at ${clamp(prefs.wpm + 50, WPM_MIN, WPM_MAX)} wpm`;
}

function renderLibrary() {
  const rows = libraryRows().filter((r) => !r.doneAt && r.word > 0);
  el.libraryList.textContent = '';
  el.libraryEmpty.hidden = rows.length > 0;
  rows.forEach((r) => {
    const node = el.libraryRowTpl.content.firstElementChild.cloneNode(true);
    node.querySelector('.lib-title').textContent = r.title || r.url || 'Untitled';
    const pct = r.words ? Math.round((r.word / r.words) * 100) : 0;
    const left = r.words ? Math.round(((r.words - r.word) / prefs.wpm)) : 0;
    node.querySelector('.lib-meta').textContent =
      `${r.sectionTitle ? '§' + r.sectionTitle + ' · ' : ''}${pct}% · ~${Math.max(1, left)} min left`;
    node.querySelector('.lib-open').addEventListener('click', () => openFromLibrary(r));
    node.querySelector('.lib-forget').addEventListener('click', () => {
      forgetPosition(r.id);
      renderLibrary();
    });
    el.libraryList.appendChild(node);
  });
}

function openFromLibrary(row) {
  if (row.url) {
    el.sourceInput.value = row.url;
    loadFromInput(row.word);
  } else {
    setError('That one was pasted text — paste it again to carry on.');
  }
}

/* ── loading a document ───────────────────────────────────────────────── */

let inflight = null;

/* #errorMsg is role="alert", so writing to it announces on its own — routing
   the same string through #srStatus as well makes readers say it twice. */
function setError(msg) {
  el.errorMsg.textContent = msg || '';
}

function setLoading(on) {
  el.loadBtn.setAttribute('aria-busy', on ? 'true' : 'false');
  el.loadBtnLabel.textContent = on ? 'Loading…' : 'Read';
  el.cancelBtn.hidden = !on;
  setState(on ? 'loading' : rs.state === 'loading' ? 'idle' : rs.state);
}

function measureBudget() {
  const stageW = el.gate.clientWidth || window.innerWidth;
  const fs = parseFloat(getComputedStyle(el.gate).fontSize) || 32;
  rs.charBudget = Math.max(8, Math.floor((stageW * 0.92) / (fs * 0.52)));
  return rs.charBudget;
}

function buildDocument(payload, startWord) {
  const firstRun = !hasReadBefore();

  doc.title = payload.title || '';
  doc.byline = payload.byline || '';
  doc.siteName = payload.siteName || '';
  doc.url = payload.url || '';
  doc.id = payload.docId;
  doc.blocks = normaliseBlocks(payload);

  // The reader has to be on screen BEFORE the width is measured: #gate is
  // display:none until now, so clientWidth would be 0 and the char budget
  // would fall back to the full window rather than the 64rem gate.
  setState('paused');
  measureBudget();
  const built = buildChunks(doc.blocks, prefs.chunk, rs.charBudget);
  doc.chunks = built.chunks;
  doc.sections = built.sections;
  doc.words = built.words;
  recomputeDurations();

  rs.skipped = doc.chunks.filter((c) => c.type === 'card').map((c) => c.label);
  rs.elapsed = 0;
  rs.pausedAt = 0;
  rs.peekReturn = -1;

  el.docTitle.textContent = doc.title || doc.url || 'Pasted text';
  const bits = [];
  if (doc.byline) bits.push(doc.byline);
  if (doc.siteName) bits.push(doc.siteName);
  bits.push(doc.words.toLocaleString() + ' words');
  el.docMeta.textContent = bits.join(' · ');

  buildProgress();

  const saved = startWord != null ? startWord : (getPosition(doc.id) || {}).word || 0;
  rs.index = chunkAtWord(clamp(saved, 0, Math.max(0, doc.words - 1)));

  document.body.classList.remove('first-run');
  try { window.localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ }
  stopDemo();

  renderChunk(rs.index);
  renderControls();
  // Read the flag from BEFORE we wrote it, or it is always "seen".
  el.keyHint.hidden = !firstRun;
  announce(`Loaded${doc.title ? ', ' + doc.title : ''}. ${doc.words.toLocaleString()} words.`);
}

function hasReadBefore() {
  try { return window.localStorage.getItem(SEEN_KEY) === '1'; } catch { return false; }
}

async function loadFromInput(startWord) {
  const value = el.sourceInput.value.trim();
  setError('');
  if (!value) { el.sourceInput.focus(); return; }

  if (!looksLikeUrl(value)) {
    // Prose. No network, no docId collision with URL loads.
    buildDocument({
      title: value.split(/\s+/).slice(0, 8).join(' ') + '…',
      text: value,
      docId: hashText(value),
      url: '',
    }, startWord);
    play();
    return;
  }

  const url = normaliseUrl(value);
  const controller = new AbortController();
  inflight = controller;
  setLoading(true);
  try {
    const data = await extract(url, controller.signal);
    data.docId = canonicalUrl(data.url || url) || hashText(url);
    setLoading(false);
    buildDocument(data, startWord);
    const params = new URLSearchParams();
    params.set('url', data.url || url);
    history.replaceState(null, '', '?' + params.toString());
    play();
  } catch (err) {
    setLoading(false);
    if (err && err.name === 'AbortError') return;
    setState('idle');
    // The server's copy already ends with the fallback in most cases; don't
    // say "paste the text instead" twice in one sentence.
    const said = /paste the text instead/i.test(err.message);
    setError(said ? err.message : err.message + ' — or paste the text instead.');
    el.sourceInput.focus();
  } finally {
    inflight = null;
  }
}

/* ── persistence, throttled ───────────────────────────────────────────── */

let lastSave = 0;
let lastUrlSync = 0;

function autosave(force) {
  if (!doc.id || !doc.chunks.length) return;
  const now = Date.now();
  if (!force && now - lastSave < 5000) return;
  lastSave = now;
  const c = doc.chunks[rs.index];
  const section = doc.sections[c.section];
  savePosition({
    id: doc.id,
    word: c.startWord,
    title: doc.title,
    sectionTitle: section ? section.title : '',
    words: doc.words,
    url: doc.url,
  });
  if (doc.url && now - lastUrlSync > 5000) {
    lastUrlSync = now;
    const params = new URLSearchParams();
    params.set('url', doc.url);
    params.set('w', String(c.startWord));
    try { history.replaceState(null, '', '?' + params.toString()); } catch { /* ignore */ }
  }
}

/* ── settings changes (keep your place) ───────────────────────────────── */

function setWpm(next) {
  prefs.wpm = clamp(Math.round(next / WPM_STEP) * WPM_STEP, WPM_MIN, WPM_MAX);
  savePrefs();
  renderControls();
  reschedule();
}

function setChunkSize(next) {
  const size = clamp(next, CHUNK_MIN, CHUNK_MAX);
  if (size === prefs.chunk) return;
  prefs.chunk = size;
  savePrefs();
  renderControls();
  rechunk();
}

function rechunk() {
  if (!doc.chunks.length) return;
  const word = doc.chunks[rs.index].startWord;
  const wasReading = rs.state === 'reading';
  // Bank the segment played so far. rs.playStart is reset below, so without
  // this every rechunk — including every window resize — silently erased the
  // time since the last pause and inflated the effective-wpm figure.
  if (wasReading) rs.elapsed += performance.now() - rs.playStart;
  engineStop(); // C4: never let a stale timer land on a new index
  measureBudget();
  const built = buildChunks(doc.blocks, prefs.chunk, rs.charBudget);
  doc.chunks = built.chunks;
  doc.sections = built.sections;
  doc.words = built.words;
  recomputeDurations();
  buildProgress();
  rs.index = chunkAtWord(word);
  renderChunk(rs.index);
  if (wasReading) {
    rs.deadline = performance.now() + durationOf(rs.index);
    rs.playStart = performance.now();
    rs.raf = requestAnimationFrame(loop);
  }
}

/* ── theme ────────────────────────────────────────────────────────────── */

function applyTheme() {
  document.documentElement.dataset.theme = prefs.theme || '';
  const dark = prefs.theme
    ? prefs.theme === 'dark'
    : window.matchMedia('(prefers-color-scheme: dark)').matches;
  el.themeToggle.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
}

/* ── the idle demo (§3.7) ─────────────────────────────────────────────── */

const DEMO = 'One column held still while the whole article moves past it.'
  .split(/\s+/);
let demoParts = null;
let demoTimer = 0;
let demoAt = 0;

function startDemo() {
  // The gate is on screen either way; what is optional is whether it moves.
  // Reduced motion holds the sample frame that ships in the markup — which is
  // what DESIGN.md §6 specifies and what this never actually honoured.
  if (!el.demoFlash || hasReadBefore() || reducedMotion) return;
  demoParts = demoParts || pivotParts(el.demoFlash);
  const step = () => {
    const pair = DEMO.slice(demoAt, demoAt + 2).join(' ');
    paintFlash(demoParts, pair || DEMO.slice(0, 2).join(' '));
    demoAt += 2;
    if (demoAt >= DEMO.length) demoAt = 0;
    demoTimer = setTimeout(step, (60000 / 350) * 2 * (demoAt === 0 ? 4 : 1));
  };
  step();
}

function stopDemo() {
  clearTimeout(demoTimer);
  demoTimer = 0;
}

/* ── 9. input + boot ──────────────────────────────────────────────────── */

function goIdle() {
  if (rs.state === 'reading') pause();
  // Never autosave out of `finished`: finish() already wrote the done marker,
  // and saving here would resurrect the article in the library at ~100%.
  else if (rs.state !== 'finished') autosave(true);
  engineStop();
  closeTextView();
  setState('idle');
  renderLibrary();
}

function wire() {
  // One control, one place. It lives outside .topbar and .chrome so no state
  // can take it away mid-read.
  el.themeToggle.addEventListener('click', () => {
    const dark = prefs.theme
      ? prefs.theme === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;
    prefs.theme = dark ? 'light' : 'dark';
    savePrefs();
    applyTheme();
  });

  el.sourceForm.addEventListener('submit', (e) => {
    e.preventDefault();
    loadFromInput();
  });
  el.sourceInput.addEventListener('focus', stopDemo, { once: true });
  el.sourceInput.addEventListener('input', () => {
    el.sourceInput.style.height = 'auto';
    el.sourceInput.style.height = Math.min(el.sourceInput.scrollHeight, window.innerHeight * 0.4) + 'px';
  });
  el.sourceInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && looksLikeUrl(el.sourceInput.value)) {
      e.preventDefault();
      loadFromInput();
    }
  });
  el.cancelBtn.addEventListener('click', () => {
    if (inflight) inflight.abort();
    setLoading(false);
    setState('idle');
  });

  // stage: tap = play/pause, long-press = peek, horizontal swipe = ±1 sentence
  let pressTimer = 0, pressed = false, longPressed = false, sx = 0, sy = 0;
  el.stage.addEventListener('pointerdown', (e) => {
    pressed = true; longPressed = false; sx = e.clientX; sy = e.clientY;
    pressTimer = setTimeout(() => { longPressed = true; openPeek(); }, 400);
  });
  el.stage.addEventListener('pointerup', (e) => {
    clearTimeout(pressTimer);
    if (!pressed) return;
    pressed = false;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (longPressed) { closePeek(); play(); return; }
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) { seekBy('sent', dx < 0 ? 1 : -1); return; }
    toggle();
  });
  el.stage.addEventListener('pointercancel', () => { clearTimeout(pressTimer); pressed = false; });

  el.playBtn.addEventListener('click', toggle);
  el.backBtn.addEventListener('click', () => seekBy('sent', -1));
  el.fwdBtn.addEventListener('click', () => seekBy('sent', 1));
  // Restart keeps whatever state you were in; seekToChunk reschedules if playing.
  el.restartBtn.addEventListener('click', () => {
    rs.elapsed = 0;
    rs.pausedAt = 0;
    rs.lastBreath = performance.now();
    if (rs.state === 'reading') rs.playStart = performance.now();
    seekToChunk(0);
  });
  el.newBtn.addEventListener('click', goIdle);
  el.libraryBtn.addEventListener('click', goIdle);
  el.readAsTextBtn.addEventListener('click', openTextView);
  el.textViewClose.addEventListener('click', () => { closeTextView(); el.stage.focus(); });
  el.textPlayBtn.addEventListener('click', toggleTextFollow);
  el.textWpmDown.addEventListener('click', () => nudgeTextWpm(-1));
  el.textWpmUp.addEventListener('click', () => nudgeTextWpm(1));

  // Delegated, because the spans are rebuilt on every open.
  el.textViewBody.addEventListener('click', (e) => {
    const span = e.target.closest && e.target.closest('.tw');
    if (span) startFromSpan(span);
  });

  el.wpmDown.addEventListener('click', () => setWpm(prefs.wpm - WPM_STEP));
  el.wpmUp.addEventListener('click', () => setWpm(prefs.wpm + WPM_STEP));

  /* Any use of the panel holds it open, so speed can be adjusted in several
     steps without racing the fade. Delegated, so it covers every control the
     panel gains later rather than the ones it happens to have today. */
  const chromeEl = document.getElementById('chrome');
  if (chromeEl) {
    ['pointerdown', 'click', 'keydown'].forEach((type) =>
      chromeEl.addEventListener(type, () => showChrome('active')));
  }
  el.chunkDown.addEventListener('click', () => setChunkSize(prefs.chunk - 1));
  el.chunkUp.addEventListener('click', () => setChunkSize(prefs.chunk + 1));

  el.readAgainBtn.addEventListener('click', () => {
    setWpm(prefs.wpm + 50);
    restartRead();
  });
  el.finLibraryBtn.addEventListener('click', goIdle);

  // progress: click-to-seek AND the keyboard contract its role="slider" owes (A1)
  el.progress.addEventListener('click', (e) => {
    // A keyboard-activated <button> fires click with detail 0 and clientX 0,
    // which would read as "seek to the very start". Only a real pointer seeks.
    if (!e.detail) return;
    const r = el.progress.getBoundingClientRect();
    if (!r.width) return;
    seekToFraction((e.clientX - r.left) / r.width);
  });
  el.progress.addEventListener('keydown', (e) => {
    const c = doc.chunks[rs.index];
    if (!c) return;
    let handled = true;
    if (e.key === 'ArrowLeft') seekBy('sent', -1);
    else if (e.key === 'ArrowRight') seekBy('sent', 1);
    else if (e.key === 'Home') seekToChunk(0);
    else if (e.key === 'End') seekToChunk(doc.chunks.length - 1);
    else if (e.key === 'PageUp') seekToFraction((c.startWord - doc.words * 0.05) / doc.words);
    else if (e.key === 'PageDown') seekToFraction((c.startWord + doc.words * 0.05) / doc.words);
    // Swallow the keys that would otherwise synthesise a click on this button.
    else if (e.key === ' ' || e.key === 'Spacebar' || e.key === 'Enter') toggle();
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  });

  el.peek.addEventListener('click', () => { closePeek(); play(); });

  document.addEventListener('keydown', onKey);
  ['pointermove', 'touchstart'].forEach((ev) =>
    document.addEventListener(ev, () => { if (rs.state === 'reading') showChrome(); }, { passive: true })
  );

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { pause(); autosave(true); }
  });
  window.addEventListener('pagehide', () => autosave(true));

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (doc.chunks.length) rechunk(); }, 200);
  });
}

const PROGRESS_KEYS = new Set([
  'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', ' ', 'Spacebar', 'Enter',
]);

function onKey(e) {
  const t = e.target;
  const typing = t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT');
  if (typing) return;

  if (rs.state === 'reading') showChrome(true);

  // The rail owns these; its own handler ran first and stopped propagation.
  if (t === el.progress && PROGRESS_KEYS.has(e.key)) return;

  // In text mode the only transport is follow-along; the flash engine is paused.
  if (!el.textView.hidden && e.key !== 'Escape' && e.key !== 'Tab') {
    if (e.key === ' ') { e.preventDefault(); toggleTextFollow(); }
    return;
  }

  if (e.key === 'Escape') {
    if (!el.textView.hidden) { closeTextView(); return; }
    if (rs.state === 'peek') { closePeek(); return; }
    if (rs.state !== 'idle' && rs.state !== 'loading') { e.preventDefault(); goIdle(); }
    return;
  }
  if (rs.state === 'idle' || rs.state === 'loading' || rs.state === 'finished') return;

  switch (e.key) {
    case ' ':
    case 'Spacebar':
      e.preventDefault();
      toggle();
      break;
    case 'ArrowDown':
      e.preventDefault();
      if (e.shiftKey) setWpm(prefs.wpm - WPM_STEP);
      else if (rs.state === 'peek') { closePeek(); play(); }
      else openPeek();
      break;
    case 'ArrowUp':
      e.preventDefault();
      setWpm(prefs.wpm + WPM_STEP);
      break;
    case 'ArrowLeft':
      e.preventDefault();
      seekBy(e.shiftKey ? 'para' : 'sent', -1);
      break;
    case 'ArrowRight':
      e.preventDefault();
      seekBy(e.shiftKey ? 'para' : 'sent', 1);
      break;
    case '[':
      setChunkSize(prefs.chunk - 1);
      break;
    case ']':
      setChunkSize(prefs.chunk + 1);
      break;
    default:
      break;
  }
}

function boot() {
  applyTheme();
  renderControls();
  renderLibrary();
  wire();

  el.bookmarklet.setAttribute(
    'href',
    "javascript:void(location.href='" + location.origin +
      "/read?url='+encodeURIComponent(location.href))"
  );

  if (hasReadBefore()) document.body.classList.remove('first-run');
  else startDemo();

  const params = new URLSearchParams(location.search);
  const url = params.get('url');
  const w = parseInt(params.get('w') || '', 10);
  if (url) {
    el.sourceInput.value = url;
    loadFromInput(Number.isFinite(w) ? w : undefined);
  } else {
    setState('idle');
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

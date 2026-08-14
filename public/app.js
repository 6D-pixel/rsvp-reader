'use strict';

const $ = (id) => document.getElementById(id);

const el = {
  sourcePanel: $('sourcePanel'), urlForm: $('urlForm'), urlInput: $('urlInput'),
  loadBtn: $('loadBtn'), pasteWrap: $('pasteWrap'), pasteInput: $('pasteInput'),
  pasteBtn: $('pasteBtn'), status: $('status'), reader: $('reader'), meta: $('meta'),
  stage: $('stage'), flash: $('flash'), progress: $('progress'), progressFill: $('progressFill'),
  counter: $('counter'), remaining: $('remaining'), playBtn: $('playBtn'), backBtn: $('backBtn'),
  fwdBtn: $('fwdBtn'), restartBtn: $('restartBtn'), newBtn: $('newBtn'), wpm: $('wpm'),
  wpmVal: $('wpmVal'), chunk: $('chunk'), chunkVal: $('chunkVal'), orp: $('orp'),
  pausePunct: $('pausePunct'), themeToggle: $('themeToggle'),
};

const PREFS_KEY = 'rsvp:prefs';
const POS_KEY = 'rsvp:pos';

const state = {
  words: [],      // every word in the article, in order
  chunks: [],     // current grouping of those words
  index: 0,       // which chunk is showing
  playing: false,
  timer: null,
  docId: null,    // identifies the article, so position can be restored
  title: '',
};

/* Preferences ------------------------------------------------------------- */

function loadPrefs() {
  let p = {};
  try { p = JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { /* first run */ }
  if (p.wpm) el.wpm.value = p.wpm;
  if (p.chunk) el.chunk.value = p.chunk;
  if (typeof p.orp === 'boolean') el.orp.checked = p.orp;
  if (typeof p.pausePunct === 'boolean') el.pausePunct.checked = p.pausePunct;
  if (p.theme) document.documentElement.dataset.theme = p.theme;
  syncLabels();
}

function savePrefs() {
  const p = {
    wpm: el.wpm.value,
    chunk: el.chunk.value,
    orp: el.orp.checked,
    pausePunct: el.pausePunct.checked,
    theme: document.documentElement.dataset.theme || null,
  };
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* private mode */ }
}

function syncLabels() {
  el.wpmVal.textContent = el.wpm.value;
  el.chunkVal.textContent = el.chunk.value;
}

/* Position memory --------------------------------------------------------- */
// Keyed by a hash of the text, so reloading the same article resumes, and a
// different article does not inherit a stale position.

function hash(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return String(h >>> 0);
}

function savePosition() {
  if (!state.docId) return;
  try {
    const all = JSON.parse(localStorage.getItem(POS_KEY)) || {};
    // Store the word offset, not the chunk index — chunk size can change.
    all[state.docId] = { word: wordOffset(state.index), title: state.title, at: Date.now() };
    const trimmed = Object.entries(all)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, 40);
    localStorage.setItem(POS_KEY, JSON.stringify(Object.fromEntries(trimmed)));
  } catch { /* ignore */ }
}

function readPosition(id) {
  try {
    const all = JSON.parse(localStorage.getItem(POS_KEY)) || {};
    return all[id]?.word ?? 0;
  } catch { return 0; }
}

/* Chunking ---------------------------------------------------------------- */

function buildChunks(words, size) {
  const chunks = [];
  for (let i = 0; i < words.length; i += size) {
    chunks.push(words.slice(i, i + size));
  }
  return chunks;
}

function wordOffset(chunkIndex) {
  return chunkIndex * Number(el.chunk.value);
}

function chunkAtWord(wordIdx) {
  return Math.floor(wordIdx / Number(el.chunk.value));
}

/* Timing ------------------------------------------------------------------ */

function delayFor(chunk) {
  const perWord = 60000 / Number(el.wpm.value);
  let ms = perWord * chunk.length;

  // Long words genuinely take longer to recognise; scale gently.
  const longest = chunk.reduce((n, w) => Math.max(n, w.length), 0);
  if (longest > 8) ms *= 1 + Math.min((longest - 8) * 0.04, 0.4);

  if (el.pausePunct.checked) {
    const tail = chunk[chunk.length - 1] || '';
    if (/[.!?]["')\]]?$/.test(tail)) ms *= 1.9;
    else if (/[,;:—]["')\]]?$/.test(tail)) ms *= 1.35;
  }
  return ms;
}

/* Rendering --------------------------------------------------------------- */

// Optimal recognition point: slightly left of centre, which is where the eye
// lands naturally. With several words showing, anchor on the longest one.
function pivotIndex(word) {
  const n = word.length;
  if (n <= 1) return 0;
  if (n <= 5) return 1;
  if (n <= 9) return 2;
  return 3;
}

function render() {
  const chunk = state.chunks[state.index];
  if (!chunk) return;

  if (!el.orp.checked) {
    el.flash.textContent = chunk.join(' ');
  } else {
    let target = 0;
    for (let i = 1; i < chunk.length; i++) {
      if (chunk[i].length > chunk[target].length) target = i;
    }
    const word = chunk[target];
    const p = pivotIndex(word);
    const before = chunk.slice(0, target).join(' ');
    const after = chunk.slice(target + 1).join(' ');
    el.flash.innerHTML =
      escapeHtml(before ? before + ' ' : '') +
      escapeHtml(word.slice(0, p)) +
      '<span class="pivot">' + escapeHtml(word[p] ?? '') + '</span>' +
      escapeHtml(word.slice(p + 1)) +
      escapeHtml(after ? ' ' + after : '');
  }

  const pct = state.chunks.length > 1 ? (state.index / (state.chunks.length - 1)) * 100 : 0;
  el.progressFill.style.width = pct + '%';
  el.progress.setAttribute('aria-valuenow', Math.round(pct));

  const wordsDone = Math.min(wordOffset(state.index), state.words.length);
  el.counter.textContent = `${wordsDone.toLocaleString()} / ${state.words.length.toLocaleString()} words`;

  const left = state.words.length - wordsDone;
  const mins = left / Number(el.wpm.value);
  el.remaining.textContent = left > 0 ? `~${mins < 1 ? '<1' : Math.round(mins)} min left` : 'done';
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/* Transport --------------------------------------------------------------- */

function tick() {
  const chunk = state.chunks[state.index];
  if (!chunk) return stop();
  render();
  state.timer = setTimeout(() => {
    if (state.index >= state.chunks.length - 1) {
      stop();
      savePosition();
      return;
    }
    state.index++;
    tick();
  }, delayFor(chunk));
}

function play() {
  if (!state.chunks.length) return;
  if (state.index >= state.chunks.length - 1) state.index = 0;
  state.playing = true;
  el.playBtn.textContent = 'Pause';
  el.playBtn.setAttribute('aria-label', 'Pause');
  tick();
}

function stop() {
  state.playing = false;
  clearTimeout(state.timer);
  state.timer = null;
  el.playBtn.textContent = 'Play';
  el.playBtn.setAttribute('aria-label', 'Play');
  savePosition();
}

function toggle() { state.playing ? stop() : play(); }

function step(n) {
  const wasPlaying = state.playing;
  if (wasPlaying) stop();
  state.index = Math.min(Math.max(state.index + n, 0), state.chunks.length - 1);
  render();
  if (wasPlaying) play();
}

function seekToFraction(f) {
  const wasPlaying = state.playing;
  stop();
  state.index = Math.round(f * (state.chunks.length - 1));
  render();
  if (wasPlaying) play();
}

/* Re-chunking keeps your place ------------------------------------------- */

function rechunk() {
  const currentWord = wordOffset(state.index);
  state.chunks = buildChunks(state.words, Number(el.chunk.value));
  state.index = Math.min(chunkAtWord(currentWord), state.chunks.length - 1);
  render();
}

/* Loading ----------------------------------------------------------------- */

function setStatus(msg, isError) {
  el.status.textContent = msg || '';
  el.status.classList.toggle('error', Boolean(isError));
}

function start(text, { title, byline, siteName, url } = {}) {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 5) {
    setStatus('That is too short to read.', true);
    return;
  }

  state.words = words;
  state.title = title || 'Pasted text';
  state.docId = hash(text.slice(0, 4000) + words.length);
  state.chunks = buildChunks(words, Number(el.chunk.value));

  const resumeWord = readPosition(state.docId);
  state.index = resumeWord ? Math.min(chunkAtWord(resumeWord), state.chunks.length - 1) : 0;

  const bits = [state.title, byline, siteName].filter(Boolean);
  el.meta.textContent = bits.join(' · ') + ` · ${words.length.toLocaleString()} words`;
  if (url) el.meta.title = url;

  el.sourcePanel.hidden = true;
  el.reader.hidden = false;
  setStatus('');
  render();
  el.stage.focus();

  if (state.index > 0) {
    setStatus(`Resumed where you stopped. Press ⏮ to start over.`);
  }
}

async function loadUrl(url) {
  setStatus('Fetching…');
  el.loadBtn.disabled = true;
  try {
    const res = await fetch('/api/extract?url=' + encodeURIComponent(url));
    const data = await res.json();
    if (!res.ok) {
      setStatus(data.error || 'Could not load that page.', true);
      return;
    }
    start(data.text, data);
  } catch {
    setStatus('Network error — check the URL and try again.', true);
  } finally {
    el.loadBtn.disabled = false;
  }
}

/* Wiring ------------------------------------------------------------------ */

el.urlForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const url = el.urlInput.value.trim();
  if (url) loadUrl(url);
});

el.pasteBtn.addEventListener('click', () => {
  const text = el.pasteInput.value.trim();
  if (!text) { setStatus('Nothing pasted yet.', true); return; }
  start(text, { title: 'Pasted text' });
});

el.playBtn.addEventListener('click', toggle);
el.backBtn.addEventListener('click', () => step(-1));
el.fwdBtn.addEventListener('click', () => step(1));
el.restartBtn.addEventListener('click', () => { stop(); state.index = 0; render(); });

el.newBtn.addEventListener('click', () => {
  stop();
  el.reader.hidden = true;
  el.sourcePanel.hidden = false;
  setStatus('');
  el.urlInput.focus();
});

el.wpm.addEventListener('input', () => { syncLabels(); savePrefs(); render(); });
el.chunk.addEventListener('input', () => { syncLabels(); savePrefs(); rechunk(); });
el.orp.addEventListener('change', () => { savePrefs(); render(); });
el.pausePunct.addEventListener('change', savePrefs);

el.progress.addEventListener('click', (e) => {
  const rect = el.progress.getBoundingClientRect();
  seekToFraction(Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1));
});

el.themeToggle.addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme === 'dark'
    || (!document.documentElement.dataset.theme
        && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'light' : 'dark';
  savePrefs();
});

document.addEventListener('keydown', (e) => {
  if (el.reader.hidden) return;
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
  if (typing) return;

  switch (e.key) {
    case ' ':      e.preventDefault(); toggle(); break;
    case 'ArrowLeft':  e.preventDefault(); step(-1); break;
    case 'ArrowRight': e.preventDefault(); step(1); break;
    case 'ArrowUp':    e.preventDefault(); el.wpm.stepUp();   el.wpm.dispatchEvent(new Event('input')); break;
    case 'ArrowDown':  e.preventDefault(); el.wpm.stepDown(); el.wpm.dispatchEvent(new Event('input')); break;
    case 'r': case 'R': stop(); state.index = 0; render(); break;
  }
});

window.addEventListener('beforeunload', savePosition);

loadPrefs();

// A ?url= on the address bar loads straight into the reader, so the site can be
// bookmarkleted or linked to.
const shared = new URLSearchParams(location.search).get('url');
if (shared) {
  el.urlInput.value = shared;
  loadUrl(shared);
}

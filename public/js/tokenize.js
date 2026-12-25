/* =========================================================================
   RSVP Reader v2 — blocks, tokenizer and clause-aware chunker (PLAN §1.7, §1.8).

   DOM-free on purpose: test/tokenize.mjs imports this file directly under
   node and asserts the chunker invariants offline. Nothing in here may touch
   window, document or localStorage.
   ========================================================================= */

export const CHUNK_MIN = 1;
export const CHUNK_MAX = 4;

/* ── 3. blocks ────────────────────────────────────────────────────────── */
/* api/extract.js returns a structure-aware `blocks[]` array (headings, list
   items, quotes, code). We still accept a flattened `text` field and rebuild
   structure from it, so an older or degraded response still reads. */

const HEADING_MAX_WORDS = 12;
const HEADING_MAX_CHARS = 90;

function looksLikeHeading(line) {
  if (line.length > HEADING_MAX_CHARS) return false;
  const words = line.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > HEADING_MAX_WORDS) return false;
  if (/[.,;:!?]$/.test(line) && !/^\d+\./.test(line)) return false;
  if (/^[-*·•]/.test(line)) return false;
  return true;
}

function looksLikeList(line) {
  return /^([-*·•]|\d{1,2}[.)])\s+/.test(line);
}

function blocksFromText(text) {
  const out = [];
  const lines = String(text || '')
    .split('\n')
    .map((l) => l.trim());
  for (const line of lines) {
    if (!line) continue;
    if (looksLikeList(line)) {
      out.push({ type: 'li', text: line.replace(/^([-*·•]|\d{1,2}[.)])\s+/, '') });
    } else if (looksLikeHeading(line)) {
      out.push({ type: 'h2', text: line });
    } else {
      out.push({ type: 'p', text: line });
    }
  }
  return out;
}

function normaliseBlocks(payload) {
  if (Array.isArray(payload.blocks) && payload.blocks.length) {
    return payload.blocks
      .map((b) => ({
        type: String(b.type || 'p'),
        text: String(b.text || '').trim(),
        lines: b.lines || (b.type === 'code' ? String(b.text || '').split('\n').length : 0),
      }))
      .filter((b) => b.text);
  }
  return blocksFromText(payload.text);
}

const isHeading = (t) => t === 'h1' || t === 'h2' || t === 'h3';
const isCard = (t) => t === 'code' || t === 'table' || t === 'figure';

/* ── 4. tokenize + chunker (PLAN §1.7, §1.8) ──────────────────────────── */

const FUNCTION_WORDS = new Set(
  'the a an of to in for and or but as at by on with from that is it its this'.split(' ')
);

const ABBREV = /^(mr|mrs|ms|dr|prof|st|vs|etc|e\.g|i\.e|fig|no|inc|ltd|jr|sr|approx|al)\.$/i;

function endsSentence(word) {
  if (!/[.!?]["'’”)\]]*$/.test(word)) return false;
  const bare = word.replace(/["'’”)\]]+$/, '');
  if (ABBREV.test(bare)) return false;
  if (/^[A-Z]\.$/.test(bare)) return false; // initial, e.g. "J. Smith"
  if (/^\d+\.$/.test(bare)) return false; // list numbering that survived
  return true;
}

const endsClause = (word) => /[,;:—–]["'’”)\]]*$/.test(word);

function longestWordLen(words) {
  let n = 0;
  for (const w of words) if (w.length > n) n = w.length;
  return n;
}

/**
 * Build the flat chunk list for a document.
 * Entry types: 'text' | 'heading' | 'card' | 'break'
 * Every entry carries startWord/endWord so position is never derived from
 * index * size (PLAN §1.7 — v1's wordOffset/chunkAtWord are gone).
 */
function buildChunks(blocks, target, charBudget) {
  const chunks = [];
  const sections = [];
  let wordCursor = 0;
  let paraIndex = -1;
  let sentIndex = -1;
  let sectionIndex = -1;

  const openSection = (title) => {
    sections.push({
      title: title || 'Opening',
      startWord: wordCursor,
      endWord: wordCursor,
      firstSentence: '',
      blockIndex: -1,
    });
    sectionIndex = sections.length - 1;
  };
  openSection('Opening');

  blocks.forEach((block, blockIndex) => {
    if (isHeading(block.type)) {
      const words = block.text.split(/\s+/).filter(Boolean);
      openSection(block.text);
      sections[sectionIndex].blockIndex = blockIndex;
      chunks.push({
        type: 'heading',
        text: block.text,
        words,
        startWord: wordCursor,
        endWord: wordCursor + words.length,
        blockIndex,
        b0: 0,
        b1: words.length,
        para: ++paraIndex,
        sent: ++sentIndex,
        section: sectionIndex,
        endsPara: true,
      });
      wordCursor += words.length;
      sections[sectionIndex].endWord = wordCursor;
      return;
    }

    if (isCard(block.type)) {
      const lines = block.lines || block.text.split('\n').length;
      chunks.push({
        type: 'card',
        text: block.text,
        words: [],
        label: `${block.type === 'code' ? 'Code block' : block.type === 'table' ? 'Table' : 'Figure'} · ${lines} line${lines === 1 ? '' : 's'}`,
        startWord: wordCursor,
        endWord: wordCursor,
        blockIndex,
        b0: 0,
        b1: 0,
        para: ++paraIndex,
        sent: ++sentIndex,
        section: sectionIndex,
        endsPara: true,
      });
      sections[sectionIndex].endWord = wordCursor;
      return;
    }

    const words = block.text.split(/\s+/).filter(Boolean);
    if (!words.length) return;
    paraIndex++;
    sentIndex++;

    if (!sections[sectionIndex].firstSentence) {
      sections[sectionIndex].firstSentence = firstSentenceOf(block.text);
    }

    let i = 0;
    let bufStart = 0;
    let buf = [];
    let width = 0;
    let sentenceDone = false;
    const flush = (endsParaFlag) => {
      if (!buf.length) return;
      // One index per sentence, not per paragraph: "back one sentence" and the
      // paused line both read it.
      if (sentenceDone) sentIndex++;
      sentenceDone = endsSentence(buf[buf.length - 1]);
      const text = buf.join(' ');
      chunks.push({
        type: 'text',
        text,
        words: buf.slice(),
        startWord: wordCursor,
        endWord: wordCursor + buf.length,
        blockIndex,
        b0: bufStart,
        b1: bufStart + buf.length,
        para: paraIndex,
        sent: sentIndex,
        section: sectionIndex,
        blockType: block.type,
        listLead: block.type === 'li' && bufStart === 0,
        endsSentence: endsSentence(buf[buf.length - 1]),
        endsClause: endsClause(buf[buf.length - 1]),
        endsPara: !!endsParaFlag,
      });
      wordCursor += buf.length;
      sections[sectionIndex].endWord = wordCursor;
      buf = [];
      width = 0;
    };

    while (i < words.length) {
      const w = words[i];
      const add = buf.length ? w.length + 1 : w.length;

      // Rule 6: hard cap on rendered width, not just word count.
      if (buf.length && width + add > charBudget) {
        flush(false);
        bufStart = i;
        continue;
      }

      buf.push(w);
      width += add;
      if (buf.length === 1) bufStart = i;
      i++;

      const atEnd = i >= words.length;

      // Rule 1: never span a sentence boundary.
      if (endsSentence(w) && !atEnd) {
        flush(false);
        bufStart = i;
        continue;
      }

      if (atEnd) break;

      // Rule 5: never strand a leading function word.
      const trailingFunctionWord =
        FUNCTION_WORDS.has(w.toLowerCase().replace(/[^a-z’']/g, '')) && !endsClause(w);

      if (buf.length >= target) {
        if (trailingFunctionWord && buf.length < CHUNK_MAX && width + words[i].length + 1 <= charBudget) {
          continue; // pull the next word in with it
        }
        flush(false);
        bufStart = i;
        continue;
      }

      // Rule 3: prefer to close at a clause mark once we hold >= 2 words.
      if (endsClause(w) && buf.length >= 2) {
        // Rule 4: don't leave a lone word behind unless a boundary forces it.
        const remaining = words.length - i;
        if (remaining !== 1) {
          flush(false);
          bufStart = i;
        }
      }
    }
    flush(true);

    // Rule 4 (tail): a one-word final chunk merges back when width allows.
    const last = chunks[chunks.length - 1];
    const prev = chunks[chunks.length - 2];
    if (
      last && prev &&
      last.type === 'text' && prev.type === 'text' &&
      last.blockIndex === blockIndex && prev.blockIndex === blockIndex &&
      last.words.length === 1 && prev.words.length < CHUNK_MAX &&
      !prev.endsSentence &&
      prev.text.length + 1 + last.text.length <= charBudget
    ) {
      prev.words = prev.words.concat(last.words);
      prev.text = prev.words.join(' ');
      prev.endWord = last.endWord;
      prev.b1 = last.b1;
      prev.endsSentence = last.endsSentence;
      prev.endsClause = last.endsClause;
      prev.endsPara = last.endsPara;
      chunks.pop();
    }

    // Paragraph breath (PLAN §1.4) — paragraph boundaries only.
    chunks.push({
      type: 'break',
      words: [],
      startWord: wordCursor,
      endWord: wordCursor,
      blockIndex,
      b0: 0,
      b1: 0,
      para: paraIndex,
      sent: sentIndex,
      section: sectionIndex,
      endsPara: true,
    });
  });

  // drop a trailing break
  while (chunks.length && chunks[chunks.length - 1].type === 'break') chunks.pop();

  // Drop empty sections (typically the synthetic "Opening" before the first
  // heading) and REMAP every chunk's section index — chunks hold indices into
  // this array, so filtering without remapping silently mislabels the document.
  const keep = [];
  const map = new Map();
  sections.forEach((s, i) => {
    if (s.endWord > s.startWord) { map.set(i, keep.length); keep.push(s); }
  });
  if (!keep.length) { sections.forEach((s, i) => { map.set(i, keep.length); keep.push(s); }); }
  // a dropped section's chunks (e.g. a heading followed only by a code card)
  // fall to the nearest kept section at or before it, never to the last one
  let fallback = 0;
  const resolved = sections.map((_, i) => {
    if (map.has(i)) fallback = map.get(i);
    return fallback;
  });
  chunks.forEach((c) => { c.section = resolved[c.section] != null ? resolved[c.section] : 0; });

  return { chunks, sections: keep, words: wordCursor };
}

function firstSentenceOf(text) {
  const words = text.split(/\s+/).filter(Boolean);
  const out = [];
  for (const w of words) {
    out.push(w);
    if (endsSentence(w) && out.length > 3) break;
    if (out.length > 45) break;
  }
  return out.join(' ');
}

/* The letter that sits on the anchor: the one nearest the middle of the group,
   leaning left on a tie. It used to be the classic single-word recognition
   point, which for a group of words is early in some middle word, so a group
   hung off to one side of a column that is itself in the centre now. */
function pivotFor(text) {
  if (!text) return { pre: '', pivot: '', post: '' };
  const mid = (text.length - 1) / 2;
  let p = Math.floor(mid);
  for (let d = 0; d <= text.length; d++) {
    const at = [Math.floor(mid) - d, Math.ceil(mid) + d].find((k) => /[\p{L}\p{N}]/u.test(text[k] || ''));
    if (at !== undefined) { p = at; break; }
  }
  while (p < text.length - 1 && /\s/.test(text[p])) p++;
  return { pre: text.slice(0, p), pivot: text.slice(p, p + 1), post: text.slice(p + 1) };
}

export {
  normaliseBlocks,
  blocksFromText,
  isHeading,
  isCard,
  buildChunks,
  firstSentenceOf,
  endsSentence,
  endsClause,
  longestWordLen,
  pivotFor,
};

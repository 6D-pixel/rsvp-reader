// Chunker invariants — run with `node test/tokenize.mjs`. No network, no DOM.
//
// PLAN §1.7 makes "words per flash" a *target*, not a quota: rules 1-6 may
// close a chunk short, and rule 5 may pull one more word in to avoid stranding
// a function word. What must never bend is below.
import {
  CHUNK_MAX, buildChunks, normaliseBlocks, pivotFor, endsSentence,
} from '../public/js/tokenize.js';

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

/* Three fixtures with different shapes: a spec-style document with headings and
   code, an encyclopedia-style flat one, and prose with quotes and lists. */
const fixtures = {
  'bip-style': [
    { type: 'h1', text: 'BIP 341: Taproot: SegWit version 1 spending rules' },
    { type: 'p', text: 'This document specifies a new script system. It is not a soft fork by itself; see the deployment section, which describes activation.' },
    { type: 'h2', text: 'Motivation' },
    { type: 'p', text: 'The primary goal is to improve privacy, e.g. by making the cooperative case indistinguishable. Dr. Back proposed a related idea in 1997.' },
    { type: 'code', text: 'fn verify(sig: &Signature) -> bool {\n    sig.is_valid()\n}', lines: 3 },
    { type: 'li', text: 'A leaf version, encoded in the control block.' },
    { type: 'li', text: 'The internal key, which is 32 bytes.' },
    { type: 'h2', text: 'Rationale' },
    { type: 'p', text: 'Using x-only public keys saves one byte per output, and, more importantly, removes a source of malleability.' },
  ],
  'flat-encyclopedia': [
    { type: 'p', text: 'The Lightning Network is a payment protocol built on top of a blockchain. It is intended to enable fast transactions among participating nodes.' },
    { type: 'p', text: 'Joseph Poon and Thaddeus Dryja published a paper in 2016, describing the protocol; implementations followed.' },
    { type: 'p', text: 'Critics note that routing remains an open problem — especially at scale.' },
  ],
  'prose-with-quote': [
    { type: 'h2', text: 'What we found' },
    { type: 'p', text: 'What we found surprised us a bit.' },
    { type: 'quote', text: 'The hard part was never the borrow checker; it was the certification evidence.' },
    { type: 'p', text: 'That is a strong incentive for decomposition: keep the certified core small, and push everything else out of it.' },
    { type: 'table', text: 'A\tB\n1\t2', lines: 2 },
  ],
};

for (const [name, raw] of Object.entries(fixtures)) {
  const blocks = normaliseBlocks({ blocks: raw });
  const proseWords = blocks
    .filter((b) => b.type !== 'code' && b.type !== 'table')
    .flatMap((b) => b.text.split(/\s+/).filter(Boolean));

  for (const target of [1, 2, 3, 4]) {
    for (const budget of [12, 20, 28, 40, 80]) {
      const { chunks, sections, words } = buildChunks(blocks, target, budget);
      const tag = `${name} target=${target} budget=${budget}`;

      let mono = true, prev = -1;
      for (const c of chunks) { if (c.startWord < prev) mono = false; prev = c.startWord; }
      check(`${tag}: startWord non-decreasing`, mono);

      check(`${tag}: endWord = startWord + |words|`,
        chunks.every((c) => c.endWord === c.startWord + c.words.length));

      check(`${tag}: word sequence rejoins exactly`,
        chunks.filter((c) => c.words.length).flatMap((c) => c.words).join(' ') === proseWords.join(' '));

      check(`${tag}: total word count matches`, words === proseWords.length,
        `${words} vs ${proseWords.length}`);

      const wide = chunks.filter((c) => c.type === 'text' && c.words.length > 1 && c.text.length > budget);
      check(`${tag}: no multi-word chunk over budget`, wide.length === 0,
        wide.length ? JSON.stringify(wide[0].text) : '');

      const fat = chunks.filter((c) => c.type === 'text' && c.words.length > CHUNK_MAX);
      check(`${tag}: no text chunk over CHUNK_MAX`, fat.length === 0,
        fat.length ? JSON.stringify(fat[0].text) : '');

      check(`${tag}: section indices in range`,
        chunks.every((c) => c.section >= 0 && c.section < sections.length));

      // Rule 1: a chunk may end a sentence, but never contain one mid-way.
      const spans = chunks.filter((c) => c.type === 'text' &&
        c.words.slice(0, -1).some((w) => endsSentence(w)));
      check(`${tag}: never spans a sentence boundary`, spans.length === 0,
        spans.length ? JSON.stringify(spans[0].text) : '');

      // Code and tables are cards: shown, never flashed, zero words.
      const cards = chunks.filter((c) => c.type === 'card');
      check(`${tag}: cards carry no words`, cards.every((c) => c.words.length === 0));
    }
  }
}

/* The pivot must be inside the chunk, and pre+pivot+post must reconstruct it —
   the anchor is only meaningful if nothing is lost or duplicated. */
const samples = ['a', 'to', 'the quick', 'The quick brown', 'elephantine', 'of the matter', '· A list item'];
check('pivot: pre+pivot+post === text',
  samples.every((t) => { const p = pivotFor(t); return p.pre + p.pivot + p.post === t; }));
check('pivot: is a single non-space glyph',
  samples.every((t) => { const p = pivotFor(t); return p.pivot.length === 1 && p.pivot !== ' '; }));

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);

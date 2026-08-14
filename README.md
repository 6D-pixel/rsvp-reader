# RSVP Reader

Give it a link and it fetches the article. Give it text and it reads that. Either way the words
come to you one flash at a time, at **one column that never moves**.

Live: <https://rsvp-reader-teal-phi.vercel.app>

Most speed readers make you choose. Paste-only tools chunk properly; URL-capable ones flash a single
word at a time. This does both — and then fixes the thing that actually makes people quit RSVP:
blink once and the thread is gone, with no cheap way back.

---

## What it does

**A fixed anchor.** The optimal-recognition-point letter is held at 38% of the gate width and
**does not move between flashes**. `.pre` and `.post` are absolutely positioned against the pivot
glyph, so the pivot's box is a function of `--anchor` and the font metrics only. Two hairlines mark
the column, at the same `left` as the flash, so they cannot disagree with it.

**Peek — `↓`, or long-press.** Pause and see the current paragraph as ordinary prose with the words
you are on highlighted in the anchor colour. Press again and you carry on from the same word. This
is the reversibility the format normally lacks.

**Structure survives.** The extractor walks Readability's cleaned DOM instead of flattening it, so
headings, list items, quotes and code blocks come through as typed blocks. Headings are displayed
*statically* for 900ms and never flashed. **Code blocks are never flashed at all** — they appear as
a `code block · 14 lines` card you can peek at, and they are listed under "Skipped" at the end.
Sections drive the segmented progress rail and the recap.

**A finished state.** Elapsed time, effective wpm, and an *extractive* recap — the first sentence of
each section, verbatim. No model, no network.

**A library.** Everything you start shows up on the idle screen with the section you reached and how
much is left. Position is per-canonical-URL, restored on reload, and survives a resize.

### Reading behaviour

| | |
|---|---|
| Words per flash | 1–4, default 2. A *target*: the chunker will close short at a sentence end and pull one word extra rather than strand "the" alone. |
| Speed | 100–1000 wpm, in steps of 25 |
| Chunking | Clause-aware. Never spans a sentence, paragraph or heading. Prefers to close at `, ; : —`. Hard cap on rendered **character width**, so 360px never scrolls sideways. |
| Timing | Sentence ends ×2.0, clause marks ×1.4, long words scale up, 0.9× wind-down over the last tenth of a section, a silent extra breath every 90s |
| Between flashes | No blank frame inside a sentence. A 250ms blank and a faint `·` at paragraph boundaries only. |
| Rewind on resume | Back 5 words after a 3s pause, back to the start of the sentence after 60s |
| Chrome | Everything except the flash, the hairlines and the progress rail fades out 1.5s into playback, and returns instantly on any input |

### Keyboard

| Key | |
|---|---|
| `space` | play / pause |
| `↓` | peek (again to resume) |
| `←` `→` | ∓ 1 sentence (`shift` for paragraphs) |
| `↑` / `shift`+`↓` | wpm ± 25 |
| `[` `]` | words per flash − / + |
| `Esc` | back to the library |

`?url=…` loads straight into the reader, and the bookmarklet on the idle screen sends you the page
you are on. Tap anywhere on the stage to play/pause; long-press to peek; swipe for ± a sentence.
`Read as text` renders the whole document as semantic HTML — that is the accessible rendering, not a
fallback. Playback auto-pauses when the tab is hidden.

---

## Layout

    api/extract.js       serverless function: fetch → Readability → typed blocks
    public/index.html    markup for all six states
    public/style.css     tokens, the gate, the anchor, both themes
    public/js/main.js    entry point
    public/app.js        state machine, engine, render, storage
    public/js/tokenize.js  blocks + clause-aware chunker — DOM-free, so it is testable
    test/                tokenize (offline) · boot (offline) · smoke (network)

Zero framework, no build step, no bundler: native ES modules served as static files, plus one
serverless function. Vercel zero-config — `public/` is static, `api/` is functions. **The page makes
no external network requests at runtime** — no CDN, no fonts, no analytics; the only fetch is to our
own `/api/extract`.

## Running it

    npm install
    npm run dev          # vercel dev, http://localhost:3000
    npm test             # all three suites (smoke needs a connection)
    npm run test:offline # tokenize + boot only

- `test/tokenize.mjs` — chunker invariants over three fixture shapes × 4 targets × 5 width budgets:
  word sequence rejoins exactly, `startWord` is monotonic, no chunk exceeds its width budget or
  `CHUNK_MAX`, no chunk spans a sentence boundary.
- `test/boot.mjs` — loads the real `index.html` into a linkedom DOM and drives app.js through every
  state: load, play, pause, peek and back, seek, read-as-text, finish, read again, escape to idle.
- `test/smoke.mjs` — the extractor and every SSRF guard below.

## Security

`api/extract.js` fetches arbitrary user-supplied URLs, so it is an SSRF surface. Three things have
to hold, and `test/smoke.mjs` asserts all three:

1. **The submitted host** must not name a loopback, link-local, private or reserved address — *in
   any form a resolver accepts*. Dotted quad, but also decimal (`2130706433`), octal
   (`0177.0.0.1`), hex (`0x7f000001`), the 1/2/3-part shorthands, and IPv6 including `::1`,
   `fe80::/10`, `fc00::/7` and IPv4-mapped `::ffff:169.254.169.254`. A host that is numeric but not
   a valid address is rejected as invalid rather than waved through.
2. **The resolved address** must not be private either. Every address `dns.lookup` returns is
   checked, which closes the trivially-exploitable DNS-rebinding case.
3. **Every redirect hop** must satisfy 1 and 2 again. Redirects are followed by hand, max 5 —
   `redirect: 'follow'` would let a single `302 → 169.254.169.254` walk straight through a guard
   that only ever looked at the URL you typed.

Non-http(s) schemes are rejected. Responses are capped at 5 MB and time out after 12s. Declared
charsets are honoured when Node can decode them.

**Known, unfixed:** the endpoint is an unauthenticated proxy — anyone can drive outbound fetches
from the deployment's IP. `s-maxage=3600` limits repeat cost but not first-hit abuse. The intended
fix is a per-IP rate limit as a Vercel WAF rule (no code, no dependency, no state store), not
application logic.
